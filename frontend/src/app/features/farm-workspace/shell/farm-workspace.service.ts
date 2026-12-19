import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import {
  ChunkAction,
  ChunkActionCode,
  FarmActionUsageCount,
  Plot,
} from '../../../shared/models/chunk.models';
import { Fertilizer } from '../../../shared/models/fertilizer.models';
import { Farm } from '../../../shared/models/farm.models';

export interface ChunkPlantation {
  id: string;
  chunk_id: string;
  farm_id: string;
  plant_name: string;
  output_name: string;
  plant_category: 'TREE' | 'PLANT' | 'CROP' | 'HERB' | null;
  plant_count: number;
  expected_yield_type: 'FRUIT' | 'GRAIN' | 'FLOWER' | 'VEGETABLE' | 'TIMBER' | 'OTHER';
  expected_yield_qty: number;
  expected_yield_unit: string;
  planted_date: string | null;
  created_by: string;
  material_item_id?: string | null;
  material_quantity?: number | null;
  material_cost?: number | null;
}

export interface HarvestPlantationSummary {
  plantationId: string;
  outputName: string;
  outputType: ChunkPlantation['expected_yield_type'];
  expectedQuantity: number;
  unit: string;
}

export interface WorkspaceMasterData {
  farm: Farm;
  chunks: Plot[];
  fertilizers: Fertilizer[];
  effectiveActions: ChunkAction[];
  actionUsageCounts: FarmActionUsageCount[];
  members: Array<{
    user_id: string;
    name: string;
    role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
    is_active: boolean;
  }>;
}

export interface WorkspaceInsightsContext {
  farm: Farm;
  chunks: Plot[];
  members: WorkspaceMasterData['members'];
}

interface FarmMasterDataResponse {
  getFarmMasterData?: {
    farm: Farm;
    chunks?: Array<Omit<Plot, 'plot_code'> & { chunk_code: string }> | null;
    fertilizers?: Fertilizer[] | null;
    effectiveActions?: ChunkAction[] | null;
    actionUsageCounts?: FarmActionUsageCount[] | null;
    members?: WorkspaceMasterData['members'] | null;
  } | null;
}

interface FarmInsightsContextResponse {
  getFarmInsightsContext?: {
    farm: Farm;
    chunks?: Array<Omit<Plot, 'plot_code'> & { chunk_code: string }> | null;
    members?: WorkspaceMasterData['members'] | null;
  } | null;
}

export interface PlantationInput {
  chunkId: string;
  plantName: string;
  outputName: string;
  plantCategory: 'TREE' | 'PLANT' | 'CROP' | 'HERB' | null;
  plantCount: number;
  expectedYieldType: 'FRUIT' | 'GRAIN' | 'FLOWER' | 'VEGETABLE' | 'TIMBER' | 'OTHER';
  expectedYieldQty: number;
  expectedYieldUnit: string;
  plantedDate: string | null;
  materialItemId?: string | null;
  materialQuantity?: number | null;
}

export interface ChunkActionEntry {
  id: string;
  farmId: string;
  chunkId: string;
  chunkCode: string;
  actionCode: ChunkActionCode;
  actionLabel: string;
  entryDate: string;
  itemId: string | null;
  itemName: string | null;
  quantity: number | null;
  unit: string | null;
  waterQuantity: number | null;
  waterUnit: string | null;
  durationMinutes: number | null;
  plantationId: string | null;
  cropName: string | null;
  gradeName: string | null;
  totalBoxes: number | null;
  weightKg: number | null;
  harvestBatchId: string | null;
  materialCost: number;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface SaveChunkActionEntryInput {
  farmId: string;
  chunkId: string;
  actionCode: Exclude<ChunkActionCode, 'PLANTATION' | 'REPORTS' | 'INSIGHTS'>;
  entryDate: string;
  items?: Array<{ itemId: string; quantity: number }>;
  itemId?: string | null;
  quantity?: number | null;
  waterQuantity?: number | null;
  waterUnit?: string | null;
  durationMinutes?: number | null;
  plantationId?: string | null;
  unit?: string | null;
  cropName?: string | null;
  gradeName?: string | null;
  totalBoxes?: number | null;
  weightKg?: number | null;
  notes?: string | null;
}

export function parseChunkCodeInput(raw: string): string[] {
  const input = raw.trim().toUpperCase();
  if (!input) {
    throw new Error('Enter one or more chunk codes.');
  }
  const range = /^([A-Z]+)(\d+)\s+TO\s+([A-Z]+)(\d+)$/.exec(input);
  let codes: string[];
  if (range) {
    if (range[1] !== range[3]) {
      throw new Error('Chunk range prefixes must match, such as C1 to C10.');
    }
    const start = Number(range[2]);
    const end = Number(range[4]);
    if (end < start || end - start >= 200) {
      throw new Error('Use an ascending chunk range of no more than 200 chunks.');
    }
    const width = Math.max(range[2].length, range[4].length);
    codes = Array.from({ length: end - start + 1 }, (_, index) =>
      `${range[1]}${String(start + index).padStart(width, '0')}`,
    );
  } else {
    codes = [...new Set(input.split(',').map((code) => code.trim()).filter(Boolean))];
    if (codes.some((code) => !/^[A-Z]+\d+$/.test(code))) {
      throw new Error('Use chunk codes like C1, C2 or a range like C1 to C10.');
    }
  }
  if (codes.length > 200) {
    throw new Error('Add no more than 200 chunks at a time.');
  }
  return codes;
}

@Injectable({ providedIn: 'root' })
export class FarmWorkspaceService {
  private readonly graphql = inject(GraphqlService);

  async getMasterData(
    farmId: string,
    onRefresh?: (data: WorkspaceMasterData) => void,
  ): Promise<WorkspaceMasterData> {
    const result = await this.graphql.request<FarmMasterDataResponse>(`
      query FarmWorkspaceGetMasterData($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          farm { id farm_name location total_area }
          effectiveActions { id code label sortOrder isActive }
          actionUsageCounts { code recordedEntryCount }
          chunks {
            id farm_id chunk_code area_size
            actions { id code label sortOrder isActive }
          }
          fertilizers { id farm_id name default_unit totalQuantity usedQuantity remainingQuantity is_active }
          members { user_id name role is_active }
        }
      }
    `, { farmId }, (fresh) => {
      if (fresh.getFarmMasterData) {
        onRefresh?.(this.mapMasterData(fresh.getFarmMasterData));
      }
    });
    return this.mapMasterData(result.getFarmMasterData);
  }

  async getInsightsContext(farmId: string): Promise<WorkspaceInsightsContext> {
    const result = await this.graphql.request<FarmInsightsContextResponse>(`
      query FarmWorkspaceGetInsightsContext($farmId: ID!) {
        getFarmInsightsContext(farmId: $farmId) {
          farm { id owner_id farm_name location total_area }
          chunks { id farm_id chunk_code area_size }
          members { user_id name role is_active }
        }
      }
    `, { farmId });
    const context = result.getFarmInsightsContext;
    if (!context) {
      throw new Error('Farm insights context was not returned.');
    }
    return {
      farm: context.farm,
      chunks: (context.chunks ?? []).map((chunk) => ({
        id: chunk.id,
        farm_id: chunk.farm_id,
        plot_code: chunk.chunk_code,
        area_size: chunk.area_size,
      })),
      members: context.members ?? [],
    };
  }

  async getPlantations(
    farmId: string,
    onRefresh?: (plantations: ChunkPlantation[]) => void,
  ): Promise<ChunkPlantation[]> {
    const result = await this.graphql.request<{ getChunkPlantations: ChunkPlantation[] }>(`
      query FarmWorkspaceGetPlantations($farmId: ID!) {
        getChunkPlantations(farmId: $farmId) {
          id chunk_id farm_id plant_name output_name plant_category plant_count
          expected_yield_type expected_yield_qty expected_yield_unit planted_date created_by
          material_item_id material_quantity material_cost
        }
      }
    `, { farmId }, (fresh) => onRefresh?.(fresh.getChunkPlantations ?? []));
    return result.getChunkPlantations ?? [];
  }

  private mapMasterData(
    masterData: FarmMasterDataResponse['getFarmMasterData'],
  ): WorkspaceMasterData {
    if (!masterData) {
      throw new Error('Farm master data was not returned.');
    }

    const effectiveActions = masterData.effectiveActions ?? [];

    return {
      farm: masterData.farm,
      effectiveActions,
      actionUsageCounts: masterData.actionUsageCounts ?? [],
      chunks: (masterData.chunks ?? []).map((chunk) => ({
        id: chunk.id,
        farm_id: chunk.farm_id,
        plot_code: chunk.chunk_code,
        area_size: chunk.area_size,
        actions: chunk.actions ?? effectiveActions,
      })),
      fertilizers: masterData?.fertilizers ?? [],
      members: masterData.members ?? [],
    };
  }

  async addChunks(
    farmId: string,
    chunkCodes: string[],
    actionCodes?: string[],
  ): Promise<void> {
    await this.graphql.request<{ setupFarmMasters: boolean }>(`
      mutation FarmWorkspaceAddChunks($farmId: ID!, $chunkCodes: [String!]!, $actionCodes: [String!]) {
        setupFarmMasters(
          farmId: $farmId,
          chunkCodes: $chunkCodes,
          fertilizers: [],
          actionCodes: $actionCodes
        )
      }
    `, { farmId, chunkCodes, actionCodes });
  }

  async syncFarmChunkActions(
    farmId: string,
    actionCodes: string[],
  ): Promise<ChunkAction[]> {
    const response = await this.graphql.request<{
      syncFarmChunkActions: ChunkAction[];
    }>(`
      mutation FarmWorkspaceSyncChunkActions($farmId: ID!, $actionCodes: [String!]!) {
        syncFarmChunkActions(farmId: $farmId, actionCodes: $actionCodes) {
          id code label sortOrder isActive
        }
      }
    `, { farmId, actionCodes });
    return response.syncFarmChunkActions ?? [];
  }

  async addPlantation(farmId: string, input: PlantationInput): Promise<ChunkPlantation> {
    const response = await this.graphql.request<{ addChunkPlantation: ChunkPlantation }>(`
      mutation FarmWorkspaceAddPlantation($farmId: ID!, $input: ChunkPlantationInput!) {
        addChunkPlantation(farmId: $farmId, input: $input) {
          id chunk_id farm_id plant_name output_name plant_category plant_count
          expected_yield_type expected_yield_qty expected_yield_unit planted_date created_by
          material_item_id material_quantity material_cost
        }
      }
    `, { farmId, input });
    return response.addChunkPlantation;
  }

  async updatePlantation(
    farmId: string,
    plantationId: string,
    input: PlantationInput,
  ): Promise<ChunkPlantation> {
    const response = await this.graphql.request<{ updateChunkPlantation: ChunkPlantation }>(`
      mutation FarmWorkspaceUpdatePlantation($farmId: ID!, $plantationId: ID!, $input: ChunkPlantationInput!) {
        updateChunkPlantation(farmId: $farmId, plantationId: $plantationId, input: $input) {
          id chunk_id farm_id plant_name output_name plant_category plant_count
          expected_yield_type expected_yield_qty expected_yield_unit planted_date created_by
          material_item_id material_quantity material_cost
        }
      }
    `, { farmId, plantationId, input });
    return response.updateChunkPlantation;
  }

  async deletePlantation(farmId: string, plantationId: string): Promise<boolean> {
    const response = await this.graphql.request<{ deleteChunkPlantation: boolean }>(`
      mutation FarmWorkspaceDeletePlantation($farmId: ID!, $plantationId: ID!) {
        deleteChunkPlantation(farmId: $farmId, plantationId: $plantationId)
      }
    `, { farmId, plantationId });
    return response.deleteChunkPlantation;
  }

  async getChunkActionEntries(farmId: string): Promise<ChunkActionEntry[]> {
    const response = await this.graphql.request<{ chunkActionEntries: ChunkActionEntry[] }>(`
      query FarmWorkspaceGetChunkActionEntries($farmId: ID!) {
        chunkActionEntries(farmId: $farmId) {
          id farmId chunkId chunkCode actionCode actionLabel entryDate
          itemId itemName quantity unit waterQuantity waterUnit durationMinutes
          plantationId cropName gradeName totalBoxes weightKg harvestBatchId
          materialCost notes createdBy createdAt
        }
      }
    `, { farmId });
    return response.chunkActionEntries ?? [];
  }

  async saveChunkActionEntry(input: SaveChunkActionEntryInput): Promise<ChunkActionEntry> {
    const response = await this.graphql.request<{ saveChunkActionEntry: ChunkActionEntry }>(`
      mutation FarmWorkspaceSaveChunkActionEntry($input: ChunkActionEntryInput!) {
        saveChunkActionEntry(input: $input) {
          id farmId chunkId chunkCode actionCode actionLabel entryDate
          itemId itemName quantity unit waterQuantity waterUnit durationMinutes
          plantationId cropName gradeName totalBoxes weightKg harvestBatchId
          materialCost notes createdBy createdAt
        }
      }
    `, { input });
    return response.saveChunkActionEntry;
  }

  async updateChunkActionEntry(
    entryId: string,
    input: SaveChunkActionEntryInput,
  ): Promise<ChunkActionEntry> {
    const response = await this.graphql.request<{ updateChunkActionEntry: ChunkActionEntry }>(`
      mutation FarmWorkspaceUpdateChunkActionEntry($entryId: ID!, $input: ChunkActionEntryInput!) {
        updateChunkActionEntry(entryId: $entryId, input: $input) {
          id farmId chunkId chunkCode actionCode actionLabel entryDate
          itemId itemName quantity unit waterQuantity waterUnit durationMinutes
          plantationId cropName gradeName totalBoxes weightKg harvestBatchId
          materialCost notes createdBy createdAt
        }
      }
    `, { entryId, input });
    return response.updateChunkActionEntry;
  }

  async deleteChunkActionEntry(farmId: string, entryId: string): Promise<boolean> {
    const response = await this.graphql.request<{ deleteChunkActionEntry: boolean }>(`
      mutation FarmWorkspaceDeleteChunkActionEntry($farmId: ID!, $entryId: ID!) {
        deleteChunkActionEntry(farmId: $farmId, entryId: $entryId)
      }
    `, { farmId, entryId });
    return response.deleteChunkActionEntry;
  }

  async addFertilizer(
    farmId: string,
    name: string,
    defaultUnit: string,
    totalQuantity: number,
  ): Promise<Fertilizer> {
    const response = await this.graphql.request<{ createFertilizer: Fertilizer }>(`
      mutation FarmWorkspaceAddFertilizer($farmId: ID!, $name: String!, $defaultUnit: String, $totalQuantity: Float) {
        createFertilizer(
          farmId: $farmId,
          name: $name,
          defaultUnit: $defaultUnit,
          totalQuantity: $totalQuantity
        ) {
          id farm_id name default_unit totalQuantity usedQuantity remainingQuantity is_active
        }
      }
    `, { farmId, name, defaultUnit, totalQuantity });
    return response.createFertilizer;
  }

  async addFertilizerStock(fertilizerId: string, addedQuantity: number): Promise<Fertilizer> {
    const response = await this.graphql.request<{ addFertilizerStock: Fertilizer }>(`
      mutation FarmWorkspaceAddFertilizerStock($id: ID!, $addedQuantity: Float!) {
        addFertilizerStock(id: $id, addedQuantity: $addedQuantity) {
          id farm_id name default_unit totalQuantity usedQuantity remainingQuantity is_active
        }
      }
    `, { id: fertilizerId, addedQuantity });
    return response.addFertilizerStock;
  }

  async setFertilizerActive(
    farmId: string,
    fertilizerId: string,
    isActive: boolean,
  ): Promise<boolean> {
    const response = await this.graphql.request<{ setFertilizerActive: boolean }>(`
      mutation FarmWorkspaceSetFertilizerActive($farmId: ID!, $fertilizerId: ID!, $isActive: Boolean!) {
        setFertilizerActive(farmId: $farmId, fertilizerId: $fertilizerId, isActive: $isActive)
      }
    `, { farmId, fertilizerId, isActive });
    return response.setFertilizerActive;
  }
}