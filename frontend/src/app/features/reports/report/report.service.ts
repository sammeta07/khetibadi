import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { Plot } from '../../../shared/models/domain.models';
import { FarmReportResponse, ReportPlotsResponse } from './report.models';

@Injectable({ providedIn: 'root' })
export class ReportService {
  private readonly graphql = inject(GraphqlService);

  async getFarmPlots(farmId: string, onRefresh?: (plots: Plot[]) => void): Promise<Plot[]> {
    const result = await this.graphql.request<ReportPlotsResponse>(
      `query ReportsGetFarmPlots($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) { chunks { id farm_id chunk_code is_active isDisabled } }
      }`,
      { farmId },
      (fresh) => onRefresh?.(this.mapPlots(fresh.getFarmMasterData.chunks)),
    );
    return this.mapPlots(result.getFarmMasterData.chunks);
  }

  async getFarmReport(
    farmId: string,
    fromDate: string,
    toDate: string,
    chunkId: string | null,
    onRefresh?: (report: FarmReportResponse['getFarmReport']) => void,
  ): Promise<FarmReportResponse['getFarmReport']> {
    const result = await this.graphql.request<FarmReportResponse>(
      `query ReportsGetFarmReport($farmId: ID!, $fromDate: String!, $toDate: String!, $chunkId: ID) {
        getFarmReport(farmId: $farmId, fromDate: $fromDate, toDate: $toDate, chunkId: $chunkId) {
          plantations {
            id chunk_id farm_id plant_name plant_category plant_count
            expected_yield_type expected_yield_qty expected_yield_unit planted_date created_by chunk_code
          }
          dailyEntries { id entry_date chunk_code fertilizer_name unit quantity entered_by }
        }
      }`,
      { farmId, fromDate, toDate, chunkId },
      (fresh) => onRefresh?.(fresh.getFarmReport),
    );
    return result.getFarmReport;
  }

  private mapPlots(chunks: ReportPlotsResponse['getFarmMasterData']['chunks']): Plot[] {
    return chunks.map((chunk) => ({
      id: chunk.id,
      farm_id: chunk.farm_id,
      plot_code: chunk.chunk_code,
      is_active: chunk.is_active,
      isDisabled: chunk.isDisabled,
    }));
  }
}
