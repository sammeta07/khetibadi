import { FarmMasterData } from '../../shared/models/domain.models';

export interface FarmMasterResponse {
  getFarmMasterData: FarmMasterData;
}

export interface DailyEntryItem {
  fertilizer_id: string;
  quantity: number;
  unit: string;
}

export interface SaveDailyEntriesInput {
  farmId: string;
  entryDate: string;
  plotIds: string[];
  items: DailyEntryItem[];
  notes: string | null;
}

export interface SaveDailyEntriesResponse {
  saveDailyEntries: boolean;
}
