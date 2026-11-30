import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { NotificationService } from '../notifications/notification.service';

interface GraphqlResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

@Injectable({ providedIn: 'root' })
export class GraphqlService {
  private readonly http = inject(HttpClient);
  private readonly notifications = inject(NotificationService);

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
      const message = response.errors.map((item) => item.message).join('\n');
      this.notifications.error(message);
      throw new Error(message);
    }
    if (!response.data) {
      const message = 'The server returned no data.';
      this.notifications.error(message);
      throw new Error(message);
    }
    if (/^\s*mutation\b/i.test(query)) {
      this.notifications.success(this.successMessage(query));
    }
    return response.data;
  }

  private successMessage(query: string): string {
    const operation = /\bmutation\s*(?:\([^)]*\)\s*)?{\s*([A-Za-z_][A-Za-z0-9_]*)/i.exec(query);
    const messages: Record<string, string> = {
      login: 'Signed in successfully.',
      registerAccount: 'Account created successfully.',
      createFarm: 'Farm created successfully.',
      setupFarmMasters: 'Farm master data saved successfully.',
      inviteFarmMember: 'Invitation sent successfully.',
      saveDailyEntries: 'Daily entry saved successfully.',
      removeFarmMember: 'Worker access updated successfully.',
      setChunkActive: 'Plot status updated successfully.',
      setFertilizerActive: 'Fertilizer status updated successfully.',
    };
    return operation ? (messages[operation[1]] ?? 'Operation completed successfully.') : 'Operation completed successfully.';
  }
}
