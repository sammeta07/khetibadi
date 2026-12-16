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

export interface AppUser {
  id: string;
  name: string;
  mobile: string | null;
  email: string | null;
  ownedFarms: Farm[];
  managedFarms: Farm[];
  workerFarms: Farm[];
  farmMemberships: FarmMembership[];
}

export interface FarmMembership {
  farm: Farm;
  role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
}

export type ChunkActionCode =
  | 'SETUP'
  | 'PLANTATION'
  | 'IRRIGATION'
  | 'FERTILIZER'
  | 'SPRAY'
  | 'PRUNING'
  | 'COVERING'
  | 'HARVESTING'
  | 'PACKING'
  | 'CLEARING';

export interface ChunkAction {
  id: string;
  code: ChunkActionCode;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface FarmActionUsageCount {
  code: ChunkActionCode;
  recordedEntryCount: number;
}

export interface Plot {
  id: string;
  farm_id: string;
  plot_code: string;
  area_size?: number | null;
  is_active: boolean;
  isDisabled: boolean;
  canDisable?: boolean;
  actions?: ChunkAction[];
}

export interface Fertilizer {
  id: string;
  farm_id: string;
  name: string;
  default_unit: string;
  totalQuantity: number;
  usedQuantity: number;
  remainingQuantity: number;
  is_active: boolean;
}

export interface FarmWorker {
  id: string;
  name: string;
  mobile: string;
  is_active: boolean;
}

export interface FarmMasterData {
  farm: Farm;
  plots: Plot[];
  fertilizers: Fertilizer[];
  workers: FarmWorker[];
}

export interface FarmInvitation {
  id: string;
  farm_id: string;
  farm_name: string;
  location: string | null;
  owner_name: string;
  owner_email: string | null;
  owner_mobile: string | null;
  invited_by_name: string;
  invitee_email: string | null;
  invitee_mobile: string | null;
  invitee_name: string | null;
  assigned_chunks: Array<{
    id: string;
    chunk_code: string;
    area_size: number | null;
  }>;
  role: 'SUPERVISOR' | 'WORKER';
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  created_at: string;
  responded_at: string | null;
  token: string | null;
}

export interface ReportRow {
  id: string;
  entry_date: string;
  chunk_code: string;
  fertilizer_name: string | null;
  unit: string;
  quantity?: number | null;
  entered_by: string;
}
