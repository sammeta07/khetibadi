import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../core/graphql/graphql.service';
import { FarmMasterData } from '../../shared/models/domain.models';
import {
  FarmMasterResponse,
  SaveDailyEntriesInput,
  SaveDailyEntriesResponse,
} from './daily-entry.models';
import { GodownStock } from '../farm-workspace/godown/godown.service';

@Injectable({ providedIn: 'root' })
export class DailyEntryService {
  private readonly graphql = inject(GraphqlService);

  async getFarmMasterData(
    farmId: string,
    onRefresh?: (data: FarmMasterData) => void,
  ): Promise<FarmMasterData> {
    const result = await this.graphql.request<FarmMasterResponse>(
      `query GetFarmMasterData($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          farm { id owner_id farm_name location }
          chunks { id farm_id chunk_code is_active isDisabled }
          fertilizers { id farm_id name default_unit totalQuantity usedQuantity remainingQuantity is_active }
          members { user_id name email role is_active }
        }
      }`,
      { farmId },
      (fresh) => onRefresh?.(this.mapMasterData(fresh.getFarmMasterData)),
    );
    return this.mapMasterData(result.getFarmMasterData);
  }

  private mapMasterData(masterData: FarmMasterResponse['getFarmMasterData']): FarmMasterData {
    return {
      farm: masterData.farm,
      plots: masterData.chunks.map((chunk) => ({
        id: chunk.id,
        farm_id: chunk.farm_id,
        plot_code: chunk.chunk_code,
        is_active: chunk.is_active,
        isDisabled: chunk.isDisabled,
      })),
      fertilizers: masterData.fertilizers,
      workers: masterData.members
        .filter((member) => member.role !== 'OWNER')
        .map((member) => ({
          id: member.user_id,
          name: member.name,
          mobile: member.email ?? '',
          is_active: member.is_active,
        })),
    };
  }

  async saveDailyEntries(input: SaveDailyEntriesInput): Promise<boolean> {
    const result = await this.graphql.request<SaveDailyEntriesResponse>(
      `mutation SaveDailyFertilizerEntries(
        $farmId: ID!,
        $entryDate: String!,
        $chunkIds: [ID!]!,
        $items: [EntryItemInput!]!
      ) {
        saveDailyFertilizerEntries(
          farmId: $farmId,
          entryDate: $entryDate,
          chunkIds: $chunkIds,
          items: $items
        )
      }`,
      input,
    );
    return result.saveDailyFertilizerEntries;
  }

  async getGodownStockSummary(farmId: string): Promise<GodownStock[]> {
    const result = await this.graphql.request<{ godownStockSummary: GodownStock[] }>(`
      query GetEntryGodownStockSummary($farmId: ID!) {
        godownStockSummary(farmId: $farmId) {
          itemId name category variety unit isReturnable issuedQuantity
          purchasedQty usedQty availableQty avgUnitCost stockValue
        }
      }
    `, { farmId });
    return result.godownStockSummary ?? [];
  }
}
