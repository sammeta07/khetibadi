import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { Plot } from '../../../shared/models/chunk.models';
import {
  ChunkCycle,
  ChunkCycleInsights,
  FarmCycleSummary,
  FarmCycleSummaryResponse,
  FarmCurrentCycleInsights,
  FarmGlobalInsightsResponse,
  FarmReportResponse,
  ReportPlotsResponse,
} from './report.models';

@Injectable({ providedIn: 'root' })
export class ReportService {
  private readonly graphql = inject(GraphqlService);

  async getFarmStartYear(farmId: string): Promise<number> {
    const result = await this.graphql.request<{ farmStartYear: number }>(`
      query ReportsGetFarmStartYear($farmId: ID!) {
        farmStartYear(farmId: $farmId)
      }
    `, { farmId });
    return result.farmStartYear;
  }

  async getFarmPlots(farmId: string, onRefresh?: (plots: Plot[]) => void): Promise<Plot[]> {
    const result = await this.graphql.request<ReportPlotsResponse>(
      `query ReportsGetFarmPlots($farmId: ID!) {
        getFarmChunks(farmId: $farmId) { id farm_id chunk_code }
      }`,
      { farmId },
      (fresh) => onRefresh?.(this.mapPlots(fresh.getFarmChunks ?? [])),
    );
    return this.mapPlots(result.getFarmChunks ?? []);
  }

  async getFarmReport(
    farmId: string,
    fromDate: string | null,
    toDate: string | null,
    chunkId: string | null,
    onRefresh?: (report: FarmReportResponse['getFarmReport']) => void,
  ): Promise<FarmReportResponse['getFarmReport']> {
    const result = await this.graphql.request<FarmReportResponse>(
      `query ReportsGetFarmReport($farmId: ID!, $fromDate: String, $toDate: String, $chunkId: ID) {
        getFarmReport(farmId: $farmId, fromDate: $fromDate, toDate: $toDate, chunkId: $chunkId) {
          plantations {
            id chunk_id farm_id plant_name plant_category plant_count
            expected_yield_type expected_yield_qty expected_yield_unit planted_date created_by chunk_code
          }
          dailyEntries { id entry_date chunk_code fertilizer_name unit quantity entered_by }
        }
      }`,
      { farmId, fromDate, toDate, chunkId },
      (fresh) => onRefresh?.({
        plantations: fresh.getFarmReport?.plantations ?? [],
        dailyEntries: fresh.getFarmReport?.dailyEntries ?? [],
      }),
    );
    return {
      plantations: result.getFarmReport?.plantations ?? [],
      dailyEntries: result.getFarmReport?.dailyEntries ?? [],
    };
  }

  async getFarmCurrentCycleInsights(
    farmId: string,
    onRefresh?: (insights: FarmCurrentCycleInsights, stockValue: number) => void,
  ): Promise<{ insights: FarmCurrentCycleInsights; stockValue: number }> {
    const result = await this.graphql.request<FarmGlobalInsightsResponse>(`
      query ReportsGetFarmCurrentCycleInsights($farmId: ID!) {
        getFarmCurrentCycleInsights(farmId: $farmId) {
          totalInputCost inputEntryCount dispatchBoxes dispatchValue
          chunks {
            chunkId chunkCode cycleStartDate totalInputCost inputEntryCount
            dispatchBoxes dispatchValue
          }
        }
        godownStockValue(farmId: $farmId)
      }
    `, { farmId }, (fresh) => {
      onRefresh?.(fresh.getFarmCurrentCycleInsights, fresh.godownStockValue ?? 0);
    });
    return {
      insights: result.getFarmCurrentCycleInsights,
      stockValue: result.godownStockValue ?? 0,
    };
  }

  async getFarmCycleSummary(
    farmId: string,
    fromDate: string | null,
    toDate: string | null,
    onRefresh?: (summary: FarmCycleSummary, stockValue: number) => void,
  ): Promise<{ insights: FarmCycleSummary; stockValue: number }> {
    const result = await this.graphql.request<FarmCycleSummaryResponse>(`
      query ReportsGetFarmCycleSummary($farmId: ID!, $fromDate: String, $toDate: String) {
        getFarmCycleSummary(farmId: $farmId, fromDate: $fromDate, toDate: $toDate) {
          totalInputCost inputEntryCount dispatchBoxes dispatchValue farmStartYear
          inputCategories { category totalCost }
          chunks { chunkId chunkCode totalInputCost dispatchBoxes dispatchValue }
        }
        godownStockValue(farmId: $farmId)
      }
    `, { farmId, fromDate, toDate }, (fresh) => {
      onRefresh?.(fresh.getFarmCycleSummary, fresh.godownStockValue ?? 0);
    });
    return {
      insights: result.getFarmCycleSummary,
      stockValue: result.godownStockValue ?? 0,
    };
  }

  async getChunkCycles(farmId: string, chunkId: string): Promise<ChunkCycle[]> {
    const result = await this.graphql.request<{ getChunkCycles: ChunkCycle[] }>(`
      query ReportsGetChunkCycles($farmId: ID!, $chunkId: ID!) {
        getChunkCycles(farmId: $farmId, chunkId: $chunkId) {
          id chunkId cycleNumber startDate endDate isOngoing
        }
      }
    `, { farmId, chunkId });
    return result.getChunkCycles ?? [];
  }

  async getChunkCycleInsights(
    farmId: string,
    chunkId: string,
    fromDate: string,
    toDate: string,
    onRefresh?: (insights: ChunkCycleInsights) => void,
  ): Promise<ChunkCycleInsights> {
    const result = await this.graphql.request<{ getChunkCycleInsights: ChunkCycleInsights }>(`
      query ReportsGetChunkCycleInsights(
        $farmId: ID!, $chunkId: ID!, $fromDate: String!, $toDate: String!
      ) {
        getChunkCycleInsights(
          farmId: $farmId, chunkId: $chunkId, fromDate: $fromDate, toDate: $toDate
        ) {
          totalInputCost inputEntryCount dispatchBoxes dispatchValue
          inputItems { itemId itemName category quantity unit totalCost }
        }
      }
    `, { farmId, chunkId, fromDate, toDate }, (fresh) => {
      onRefresh?.(fresh.getChunkCycleInsights);
    });
    return result.getChunkCycleInsights;
  }

  private mapPlots(chunks: ReportPlotsResponse['getFarmChunks']): Plot[] {
    return chunks.map((chunk) => ({
      id: chunk.id,
      farm_id: chunk.farm_id,
      plot_code: chunk.chunk_code,
    }));
  }
}