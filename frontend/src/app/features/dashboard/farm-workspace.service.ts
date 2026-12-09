import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../core/graphql/graphql.service';
import { Farm, Fertilizer, Plot } from '../../shared/models/domain.models';

export interface ChunkPlantation {
  id: string;
  chunk_id: string;
  farm_id: string;
  plant_name: string;
  plant_category: 'TREE' | 'PLANT' | 'CROP' | 'HERB';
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

export interface WorkspaceMasterData {
  farm: Farm;
  chunks: Plot[];
  fertilizers: Fertilizer[];
  members: Array<{
    user_id: string;
    name: string;
    role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
    is_active: boolean;
  }>;
}

interface FarmMasterDataResponse {
  getFarmMasterData?: {
    farm: Farm;
    chunks?: Array<Omit<Plot, 'plot_code'> & { chunk_code: string }> | null;
    fertilizers?: Fertilizer[] | null;
    members?: WorkspaceMasterData['members'] | null;
  } | null;
}

export interface PlantationInput {
  chunkId: string;
  plantName: string;
  plantCategory: 'TREE' | 'PLANT' | 'CROP' | 'HERB';
  plantCount: number;
  expectedYieldType: 'FRUIT' | 'GRAIN' | 'FLOWER' | 'VEGETABLE' | 'TIMBER' | 'OTHER';
  expectedYieldQty: number;
  expectedYieldUnit: string;
  plantedDate: string | null;
  materialItemId?: string | null;
  materialQuantity?: number | null;
}

@Injectable({ providedIn: 'root' })
export class FarmWorkspaceService {
  private readonly graphql = inject(GraphqlService);

  async getMasterData(
    farmId: string,
    onRefresh?: (data: WorkspaceMasterData) => void,
  ): Promise<WorkspaceMasterData> {
    const result = await this.graphql.request<FarmMasterDataResponse>(`
      query($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          farm { id farm_name location total_area }
          chunks { id farm_id chunk_code area_size is_active isDisabled }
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

  async getPlantations(
    farmId: string,
    onRefresh?: (plantations: ChunkPlantation[]) => void,
  ): Promise<ChunkPlantation[]> {
    const result = await this.graphql.request<{ getChunkPlantations: ChunkPlantation[] }>(`
      query($farmId: ID!) {
        getChunkPlantations(farmId: $farmId) {
          id chunk_id farm_id plant_name plant_category plant_count
          expected_yield_type expected_yield_qty expected_yield_unit planted_date created_by
          material_item_id material_quantity material_cost
        }
      }
    `, { farmId }, (fresh) => onRefresh?.(fresh.getChunkPlantations));
    return result.getChunkPlantations;
  }

  private mapMasterData(
    masterData: FarmMasterDataResponse['getFarmMasterData'],
  ): WorkspaceMasterData {
    if (!masterData) {
      throw new Error('Farm master data was not returned.');
    }

    return {
      farm: masterData.farm,
      chunks: (masterData.chunks ?? []).map((chunk) => ({
        id: chunk.id,
        farm_id: chunk.farm_id,
        plot_code: chunk.chunk_code,
        area_size: chunk.area_size,
        is_active: chunk.is_active,
        isDisabled: chunk.isDisabled,
      })),
      fertilizers: masterData?.fertilizers ?? [],
      members: masterData.members ?? [],
    };
  }

  async addChunks(farmId: string, chunkCodes: string[]): Promise<void> {
    await this.graphql.request<{ setupFarmMasters: boolean }>(`
      mutation($farmId: ID!, $chunkCodes: [String!]!) {
        setupFarmMasters(farmId: $farmId, chunkCodes: $chunkCodes, fertilizers: [])
      }
    `, { farmId, chunkCodes });
  }

  async toggleChunkStatus(chunkId: string, isDisabled: boolean): Promise<Pick<Plot, 'id' | 'isDisabled'>> {
    const response = await this.graphql.request<{ toggleChunkStatus: Pick<Plot, 'id' | 'isDisabled'> }>(`
      mutation($chunkId: ID!, $isDisabled: Boolean!) {
        toggleChunkStatus(chunkId: $chunkId, isDisabled: $isDisabled) {
          id isDisabled
        }
      }
    `, { chunkId, isDisabled });
    return response.toggleChunkStatus;
  }

  async addPlantation(farmId: string, input: PlantationInput): Promise<ChunkPlantation> {
    const response = await this.graphql.request<{ addChunkPlantation: ChunkPlantation }>(`
      mutation($farmId: ID!, $input: ChunkPlantationInput!) {
        addChunkPlantation(farmId: $farmId, input: $input) {
          id chunk_id farm_id plant_name plant_category plant_count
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
      mutation($farmId: ID!, $plantationId: ID!, $input: ChunkPlantationInput!) {
        updateChunkPlantation(farmId: $farmId, plantationId: $plantationId, input: $input) {
          id chunk_id farm_id plant_name plant_category plant_count
          expected_yield_type expected_yield_qty expected_yield_unit planted_date created_by
          material_item_id material_quantity material_cost
        }
      }
    `, { farmId, plantationId, input });
    return response.updateChunkPlantation;
  }

  async deletePlantation(farmId: string, plantationId: string): Promise<boolean> {
    const response = await this.graphql.request<{ deleteChunkPlantation: boolean }>(`
      mutation($farmId: ID!, $plantationId: ID!) {
        deleteChunkPlantation(farmId: $farmId, plantationId: $plantationId)
      }
    `, { farmId, plantationId });
    return response.deleteChunkPlantation;
  }

  async addFertilizer(
    farmId: string,
    name: string,
    defaultUnit: string,
    totalQuantity: number,
  ): Promise<Fertilizer> {
    const response = await this.graphql.request<{ createFertilizer: Fertilizer }>(`
      mutation($farmId: ID!, $name: String!, $defaultUnit: String, $totalQuantity: Float) {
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
      mutation($id: ID!, $addedQuantity: Float!) {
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
      mutation($farmId: ID!, $fertilizerId: ID!, $isActive: Boolean!) {
        setFertilizerActive(farmId: $farmId, fertilizerId: $fertilizerId, isActive: $isActive)
      }
    `, { farmId, fertilizerId, isActive });
    return response.setFertilizerActive;
  }
}
