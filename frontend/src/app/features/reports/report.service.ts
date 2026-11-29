import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../core/graphql/graphql.service';
import { Plot, ReportRow } from '../../shared/models/domain.models';
import { FarmReportResponse, ReportPlotsResponse } from './report.models';

@Injectable({ providedIn: 'root' })
export class ReportService {
  private readonly graphql = inject(GraphqlService);

  async getFarmPlots(farmId: string): Promise<Plot[]> {
    const result = await this.graphql.request<ReportPlotsResponse>(
      `query($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) { plots { id farm_id plot_code is_active } }
      }`,
      { farmId },
    );
    return result.getFarmMasterData.plots;
  }

  async getFarmReport(
    farmId: string,
    fromDate: string,
    toDate: string,
    plotId: string | null,
  ): Promise<ReportRow[]> {
    const result = await this.graphql.request<FarmReportResponse>(
      `query($farmId: ID!, $fromDate: String!, $toDate: String!, $plotId: ID) {
        getFarmReport(farmId: $farmId, fromDate: $fromDate, toDate: $toDate, plotId: $plotId) {
          id entry_date plot_code fertilizer_name quantity unit notes entered_by
        }
      }`,
      { farmId, fromDate, toDate, plotId },
    );
    return result.getFarmReport;
  }
}
