import { Plot } from '../../shared/models/chunk.models';
import { Fertilizer } from '../../shared/models/fertilizer.models';
import { Farm } from '../../shared/models/farm.models';

export interface FarmMasterResponse {
  getFarmMasterData: {
    farm: Farm;
    chunks: Array<Omit<Plot, 'plot_code'> & { chunk_code: string }>;
    fertilizers: Fertilizer[];
    members: Array<{
      user_id: string;
      name: string;
      email: string | null;
      role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
      is_active: boolean;
    }>;
  };
}

export interface DailyEntryItem {
  fertilizerId?: string;
  godownItemId?: string;
  unit: string;
  quantity: number;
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
