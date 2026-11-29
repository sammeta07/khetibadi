import { Plot, ReportRow } from '../../shared/models/domain.models';

export interface ReportPlotsResponse {
  getFarmMasterData: {
    plots: Plot[];
  };
}

export interface FarmReportResponse {
  getFarmReport: ReportRow[];
}
