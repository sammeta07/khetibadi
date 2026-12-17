import type { Fertilizer } from './fertilizer.models';
import type { Plot } from './chunk.models';
import type { FarmWorkerSummary } from './worker.models';

export interface Farm {
  id: string;
  owner_id?: string;
  farm_name: string;
  location: string | null;
  total_area?: number | null;
}

export interface FarmOption extends Farm {
  role: 'Owner' | 'Supervisor' | 'Worker';
}

export interface FarmMasterData {
  farm: Farm;
  plots: Plot[];
  fertilizers: Fertilizer[];
  workers: FarmWorkerSummary[];
}
