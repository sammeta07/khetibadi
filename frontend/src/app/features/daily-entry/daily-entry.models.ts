import {
  Farm,
  FarmMasterData,
  Fertilizer,
  Plot,
} from '../../shared/models/domain.models';

export interface FarmMasterResponse {
  getFarmMasterData: {
    farm: Farm;
    chunks: Array<Omit<Plot, 'plot_code'> & { chunk_code: string }>;
    fertilizers: Fertilizer[];
    members: Array<{
      user_id: string;
      name: string;
      email: string | null;
      role: 'OWNER' | 'LEADER' | 'WORKER';
      is_active: boolean;
    }>;
  };
}

export interface DailyEntryItem {
  fertilizerId: string;
  quantity: number;
  unit: string;
}

export interface SaveDailyEntriesInput {
  farmId: string;
  entryDate: string;
  chunkIds: string[];
  items: DailyEntryItem[];
}

export interface SaveDailyEntriesResponse {
  saveDailyFertilizerEntries: boolean;
}
