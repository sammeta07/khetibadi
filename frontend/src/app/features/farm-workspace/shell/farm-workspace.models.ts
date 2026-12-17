import type { ChunkPlantation } from './farm-workspace.service';

export type WorkspaceRole = 'OWNER' | 'SUPERVISOR' | 'WORKER';
export type ExpectedYieldType = ChunkPlantation['expected_yield_type'];
