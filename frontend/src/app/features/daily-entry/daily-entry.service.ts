import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../core/graphql/graphql.service';
import { FarmMasterData } from '../../shared/models/domain.models';
import {
  FarmMasterResponse,
  SaveDailyEntriesInput,
  SaveDailyEntriesResponse,
} from './daily-entry.models';

@Injectable({ providedIn: 'root' })
export class DailyEntryService {
  private readonly graphql = inject(GraphqlService);

  async getFarmMasterData(farmId: string): Promise<FarmMasterData> {
    const result = await this.graphql.request<FarmMasterResponse>(
      `query($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          farm { id owner_id farm_name location }
          plots { id farm_id plot_code is_active }
          fertilizers { id farm_id name default_unit is_active }
          workers { id name mobile is_active }
        }
      }`,
      { farmId },
    );
    return result.getFarmMasterData;
  }

  async saveDailyEntries(input: SaveDailyEntriesInput): Promise<boolean> {
    const result = await this.graphql.request<SaveDailyEntriesResponse>(
      `mutation(
        $farmId: ID!,
        $entryDate: String!,
        $plotIds: [ID!]!,
        $items: [EntryItemInput!]!,
        $notes: String
      ) {
        saveDailyEntries(
          farmId: $farmId,
          entryDate: $entryDate,
          plotIds: $plotIds,
          items: $items,
          notes: $notes
        )
      }`,
      input,
    );
    return result.saveDailyEntries;
  }
}
