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
