import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, TimeoutError, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthStateService } from '../auth/auth-state.service';
import { NotificationService } from '../notifications/notification.service';
import { SILENT_API_ERRORS } from '../interceptors/api-error.interceptor';

interface GraphqlResponse<T> {
  data?: T;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
}

interface CacheEntry {
  data: unknown;
  cachedAt: number;
}

@Injectable({ providedIn: 'root' })
export class GraphqlService {
  private readonly http = inject(HttpClient);
  private readonly authState = inject(AuthStateService);
  private readonly notifications = inject(NotificationService);
  private readonly queryCache = new Map<string, CacheEntry>();
  private readonly inFlightQueries = new Map<string, Promise<unknown>>();
  private cacheGeneration = 0;
  private readonly maxCachedQueries = 100;

  get endpoint(): string {
    return localStorage.getItem('khetibadi-api-url') || environment.graphqlUrl;
  }

  saveEndpoint(endpoint: string): void {
    localStorage.setItem('khetibadi-api-url', endpoint.trim().replace(/\/+$/, ''));
  }

  /** Call this on sign-out to free user-specific cached responses from memory. */
  clearCache(): void {
    this.invalidateCache();
  }

  async request<T>(
    query: string,
    variables: object = {},
    onRefresh?: (data: T) => void,
    staleTimeMs = 0,
  ): Promise<T> {
    if (this.isMutation(query)) {
      const result = await this.send<T>(query, variables);
      this.invalidateCache();
      return result;
    }

    const key = this.cacheKey(query, variables);
    const cachedEntry = this.queryCache.get(key);
    if (cachedEntry !== undefined) {
      // Refresh LRU order on cache hit
      this.queryCache.delete(key);
      this.queryCache.set(key, cachedEntry);

      const cachedData = cachedEntry.data as T;
      const isFresh = staleTimeMs > 0 && Date.now() - cachedEntry.cachedAt < staleTimeMs;
      if (!isFresh) {
        const generation = this.cacheGeneration;
        void this.fetchQuery<T>(key, query, variables, true).then((freshData) => {
          if (generation !== this.cacheGeneration || this.areEqual(cachedData, freshData)) {
            return;
          }
          try {
            onRefresh?.(freshData);
          } catch (error) {
            console.error('Could not apply refreshed GraphQL data.', error);
          }
        }).catch((error: unknown) => {
          console.warn('Could not refresh cached GraphQL data.', error);
        });
      }
      return cachedData;
    }

    return this.fetchQuery<T>(key, query, variables, false);
  }

  private fetchQuery<T>(
    key: string,
    query: string,
    variables: object,
    background: boolean,
  ): Promise<T> {
    const generation = this.cacheGeneration;
    const flightKey = `${generation}:${key}`;
    const existing = this.inFlightQueries.get(flightKey);
    if (existing) {
      return existing as Promise<T>;
    }

    const request = this.send<T>(query, variables, background).then((data) => {
      if (generation === this.cacheGeneration) {
        this.queryCache.delete(key);
        this.queryCache.set(key, { data, cachedAt: Date.now() });
        if (this.queryCache.size > this.maxCachedQueries) {
          const oldestKey = this.queryCache.keys().next().value;
          if (oldestKey !== undefined) {
            this.queryCache.delete(oldestKey);
          }
        }
      }
      return data;
    }).finally(() => {
      if (this.inFlightQueries.get(flightKey) === request) {
        this.inFlightQueries.delete(flightKey);
      }
    });
    this.inFlightQueries.set(flightKey, request);
    return request;
  }

  private async send<T>(query: string, variables: object, background = false): Promise<T> {
    const requestToken = this.authState.accessToken;
    const operationName = this.getOperationName(query);
    const url = operationName
      ? `/graphql?op=${encodeURIComponent(operationName)}`
      : '/graphql';
    let response: GraphqlResponse<T>;
    try {
      response = await firstValueFrom(
        this.http.post<GraphqlResponse<T>>(
          url,
          { operationName, query, variables },
          { context: new HttpContext().set(SILENT_API_ERRORS, background) },
        ).pipe(timeout(15_000)),
      );
    } catch (error) {
      if (error instanceof TimeoutError) {
        throw new Error('The API did not respond within 15 seconds.');
      }
      throw error;
    }
    if (response.errors?.length) {
      const message = response.errors.map((item) => item.message).join('\n');
      const isUnauthenticated = response.errors.some((item) =>
        item.extensions?.code === 'UNAUTHENTICATED' ||
        item.message === 'Sign in before using this operation.',
      );
      if (!background && (
        !isUnauthenticated ||
        (this.authState.user() && requestToken && this.authState.accessToken === requestToken)
      )) {
        this.notifications.error(message);
      }
      throw new Error(message);
    }
    if (!response.data) {
      const message = 'The server returned no data.';
      if (!background) {
        this.notifications.error(message);
      }
      throw new Error(message);
    }
    return response.data;
  }

  private cacheKey(query: string, variables: object): string {
    return this.stableSerialize([
      this.endpoint,
      this.authState.user()?.id ?? 'anonymous',
      query.replace(/\s+/g, ' ').trim(),
      variables,
    ]);
  }

  private stableSerialize(value: unknown): string {
    if (Array.isArray(value)) {
      return `[${value.map((item) => this.stableSerialize(item)).join(',')}]`;
    }
    if (value !== null && typeof value === 'object') {
      const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
      return `{${entries
        .map(([key, item]) => `${JSON.stringify(key)}:${this.stableSerialize(item)}`)
        .join(',')}}`;
    }
    return JSON.stringify(value) ?? 'null';
  }

  private areEqual(left: unknown, right: unknown): boolean {
    return this.stableSerialize(left) === this.stableSerialize(right);
  }

  private stripLeadingComments(query: string): string {
    return query.replace(/^\s*(#[^\n]*(?:\n|$)\s*)*/, '');
  }

  private isMutation(query: string): boolean {
    return /^mutation\b/i.test(this.stripLeadingComments(query));
  }

  private getOperationName(query: string): string | undefined {
    return /^(?:query|mutation|subscription)\s+([_A-Za-z][_0-9A-Za-z]*)\b/i.exec(
      this.stripLeadingComments(query),
    )?.[1];
  }

  private invalidateCache(): void {
    this.cacheGeneration += 1;
    this.queryCache.clear();
  }
}