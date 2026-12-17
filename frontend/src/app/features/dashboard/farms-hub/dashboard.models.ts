import type { ChunkAction, FarmActionUsageCount } from '../../../shared/models/domain.models';

export interface FarmCardStats {
  chunksCount: number;
  activeSupervisorCount: number;
  workersCount: number;
  godownStockValue: number;
  chunks: FarmCardChunk[];
  effectiveActions?: ChunkAction[];
  actionUsageCounts: FarmActionUsageCount[];
}

export interface FarmCardChunk {
  id: string;
  chunkCode: string;
  is_active: boolean;
  isDisabled: boolean;
  canDisable: boolean;
}