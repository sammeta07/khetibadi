import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../core/graphql/graphql.service';
import { ChunkAction } from '../../shared/models/chunk.models';

@Injectable({ providedIn: 'root' })
export class ChunkActionsService {
  private readonly graphql = inject(GraphqlService);

  async getActive(): Promise<ChunkAction[]> {
    const result = await this.graphql.request<{ getChunkActions: ChunkAction[] }>(`
      query ChunkActionsGetActive {
        getChunkActions {
          id code label sortOrder isActive
        }
      }
    `);
    return result.getChunkActions ?? [];
  }
}