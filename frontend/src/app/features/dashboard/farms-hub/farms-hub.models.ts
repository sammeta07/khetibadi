import type { ChunkAction, FarmActionUsageCount } from '../../../shared/models/chunk.models';
import type { Farm } from '../../../shared/models/farm.models';

export interface FarmDashboardCard extends Farm {
  role: 'OWNER' | 'SUPERVISOR';
  chunksCount: number;
  supervisorsCount: number;
  workersCount: number;
}

export interface FarmCardStats {
  chunksCount: number;
  activeSupervisorCount: number;
  workersCount: number;
  chunks: FarmCardChunk[];
  effectiveActions?: ChunkAction[];
  actionUsageCounts: FarmActionUsageCount[];
}

export interface FarmCardChunk {
  id: string;
  chunkCode: string;
}