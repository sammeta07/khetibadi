export interface ReportRow {
  id: string;
  entry_date: string;
  chunk_code: string;
  fertilizer_name: string | null;
  unit: string;
  quantity?: number | null;
  entered_by: string;
}
