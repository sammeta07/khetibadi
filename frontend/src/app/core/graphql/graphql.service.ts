import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

interface GraphqlResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

@Injectable({ providedIn: 'root' })
export class GraphqlService {
  private readonly http = inject(HttpClient);

  get endpoint(): string {
    return localStorage.getItem('khetibadi-api-url') || environment.graphqlApiUrl;
  }

  saveEndpoint(endpoint: string): void {
    localStorage.setItem('khetibadi-api-url', endpoint.trim().replace(/\/+$/, ''));
  }

  async request<T>(query: string, variables: object = {}): Promise<T> {
    const response = await firstValueFrom(
      this.http.post<GraphqlResponse<T>>('/graphql', { query, variables }),
    );
    if (response.errors?.length) {
      throw new Error(response.errors.map((item) => item.message).join('\n'));
    }
    if (!response.data) {
      throw new Error('The server returned no data.');
    }
    return response.data;
  }
}
