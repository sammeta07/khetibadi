import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../core/graphql/graphql.service';

export interface HarvestBatch {
  id: string;
  farm_id: string;
  chunk_id: string;
  plantation_id: string | null;
  crop_name: string;
  grade_name: string;
  harvest_date: string;
  total_boxes: number;
  remaining_boxes: number;
  total_weight_kg: number;
  remaining_weight_kg: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  chunk_code: string;
  plantation_name: string | null;
}

export interface ChunkStockSummary {
  chunkId: string;
  chunkName: string;
  remainingBoxes: number;
  remainingWeightKg: number;
}

export interface GroupedStockItem {
  cropName: string;
  gradeName: string;
  totalRemainingBoxes: number;
  totalRemainingWeightKg: number;
  chunkBreakdown: ChunkStockSummary[];
}

export type DispatchPaymentStatus = 'PENDING' | 'PARTIAL' | 'PAID';

export interface ExportDispatchItem {
  id: string;
  dispatch_id: string;
  harvest_batch_id: string | null;
  chunk_id: string | null;
  crop_name: string;
  grade_name: string;
  boxes_sold: number;
  weight_kg: number;
  rate_per_kg: number;
  line_amount: number;
  chunk_code: string | null;
}

export interface ExportDispatch {
  id: string;
  farm_id: string;
  buyer_id: string | null;
  dispatch_date: string;
  company_name: string;
  location: string;
  contact_person: string;
  contact_mobile: string | null;
  total_boxes: number;
  total_weight_kg: number;
  total_amount: number;
  amount_received: number;
  payment_status: DispatchPaymentStatus;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  items: ExportDispatchItem[];
}

export interface DispatchBuyer {
  id: string;
  farm_id: string;
  company_name: string;
  location: string;
  contact_person: string;
  contact_mobile: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateDispatchBuyerInput {
  farmId: string;
  companyName: string;
  contactPerson: string;
  location: string;
  contactMobile: string | null;
}

export interface UpdateDispatchBuyerInput {
  companyName: string;
  contactPerson: string;
  location: string;
  contactMobile: string | null;
}

export interface CreateHarvestBatchInput {
  farmId: string;
  chunkId: string;
  plantationId: string;
  cropName: string;
  gradeName: string;
  harvestDate: string;
  totalBoxes: number;
  totalWeightKg: number;
  notes: string | null;
}

export interface CreateExportDispatchInput {
  farmId: string;
  buyerId: string;
  dispatchDate: string;
  amountReceived: number;
  paymentStatus: DispatchPaymentStatus;
  packagingItemId?: string;
  packagingQuantity?: number;
  notes: string | null;
  items: Array<{
    cropName: string;
    gradeName: string;
    boxesSold: number;
    weightKg: number;
    ratePerKg: number;
  }>;
}

@Injectable({ providedIn: 'root' })
export class ExportDispatchService {
  private readonly graphql = inject(GraphqlService);

  async getHarvestBatches(farmId: string, onlyAvailable = false): Promise<HarvestBatch[]> {
    const result = await this.graphql.request<{ harvestBatches: HarvestBatch[] }>(`
      query($farmId: ID!, $onlyAvailable: Boolean) {
        harvestBatches(farmId: $farmId, onlyAvailable: $onlyAvailable) {
          id farm_id chunk_id plantation_id crop_name grade_name harvest_date
          total_boxes remaining_boxes total_weight_kg remaining_weight_kg
          notes created_by created_at chunk_code plantation_name
        }
      }
    `, { farmId, onlyAvailable });
    return result.harvestBatches;
  }

  async getGroupedAvailableStock(farmId: string): Promise<GroupedStockItem[]> {
    const result = await this.graphql.request<{ groupedAvailableStock: GroupedStockItem[] }>(`
      query($farmId: ID!) {
        groupedAvailableStock(farmId: $farmId) {
          cropName gradeName totalRemainingBoxes totalRemainingWeightKg
          chunkBreakdown { chunkId chunkName remainingBoxes remainingWeightKg }
        }
      }
    `, { farmId });
    return result.groupedAvailableStock;
  }

  async getExportDispatches(farmId: string): Promise<ExportDispatch[]> {
    const result = await this.graphql.request<{ exportDispatches: ExportDispatch[] }>(`
      query($farmId: ID!) {
        exportDispatches(farmId: $farmId) {
          id farm_id buyer_id dispatch_date company_name location contact_person contact_mobile
          total_boxes total_weight_kg total_amount amount_received payment_status
          notes created_by created_at
          items {
            id dispatch_id harvest_batch_id chunk_id crop_name grade_name
            boxes_sold weight_kg rate_per_kg line_amount chunk_code
          }
        }
      }
    `, { farmId });
    return result.exportDispatches;
  }

  async getDispatchBuyers(farmId: string): Promise<DispatchBuyer[]> {
    const result = await this.graphql.request<{ dispatchBuyers: DispatchBuyer[] }>(`
      query($farmId: ID!) {
        dispatchBuyers(farmId: $farmId) {
          id farm_id company_name location contact_person contact_mobile created_at updated_at
        }
      }
    `, { farmId });
    return result.dispatchBuyers;
  }

  async createDispatchBuyer(input: CreateDispatchBuyerInput): Promise<DispatchBuyer> {
    const result = await this.graphql.request<{ createDispatchBuyer: DispatchBuyer }>(`
      mutation($input: CreateDispatchBuyerInput!) {
        createDispatchBuyer(input: $input) {
          id farm_id company_name location contact_person contact_mobile created_at updated_at
        }
      }
    `, { input });
    return result.createDispatchBuyer;
  }

  async updateDispatchBuyer(id: string, input: UpdateDispatchBuyerInput): Promise<DispatchBuyer> {
    const result = await this.graphql.request<{ updateDispatchBuyer: DispatchBuyer }>(`
      mutation($id: ID!, $input: UpdateDispatchBuyerInput!) {
        updateDispatchBuyer(id: $id, input: $input) {
          id farm_id company_name location contact_person contact_mobile created_at updated_at
        }
      }
    `, { id, input });
    return result.updateDispatchBuyer;
  }

  async createHarvestBatch(input: CreateHarvestBatchInput): Promise<HarvestBatch> {
    const result = await this.graphql.request<{ createHarvestBatch: HarvestBatch }>(`
      mutation($input: CreateHarvestBatchInput!) {
        createHarvestBatch(input: $input) {
          id farm_id chunk_id plantation_id crop_name grade_name harvest_date
          total_boxes remaining_boxes total_weight_kg remaining_weight_kg
          notes created_by created_at chunk_code plantation_name
        }
      }
    `, { input });
    return result.createHarvestBatch;
  }

  async createExportDispatch(input: CreateExportDispatchInput): Promise<ExportDispatch> {
    const result = await this.graphql.request<{ createExportDispatch: ExportDispatch }>(`
      mutation($input: CreateExportDispatchInput!) {
        createExportDispatch(input: $input) {
          id farm_id buyer_id dispatch_date company_name location contact_person contact_mobile
          total_boxes total_weight_kg total_amount amount_received payment_status
          notes created_by created_at
          items {
            id dispatch_id harvest_batch_id chunk_id crop_name grade_name
            boxes_sold weight_kg rate_per_kg line_amount chunk_code
          }
        }
      }
    `, { input });
    return result.createExportDispatch;
  }

  async updateDispatchPayment(
    dispatchId: string,
    amountReceived: number,
    paymentStatus: DispatchPaymentStatus,
  ): Promise<ExportDispatch> {
    const result = await this.graphql.request<{ updateDispatchPayment: ExportDispatch }>(`
      mutation($dispatchId: ID!, $amountReceived: Float!, $paymentStatus: String!) {
        updateDispatchPayment(
          dispatchId: $dispatchId,
          amountReceived: $amountReceived,
          paymentStatus: $paymentStatus
        ) {
          id farm_id buyer_id dispatch_date company_name location contact_person contact_mobile
          total_boxes total_weight_kg total_amount amount_received payment_status
          notes created_by created_at
          items {
            id dispatch_id harvest_batch_id chunk_id crop_name grade_name
            boxes_sold weight_kg rate_per_kg line_amount chunk_code
          }
        }
      }
    `, { dispatchId, amountReceived, paymentStatus });
    return result.updateDispatchPayment;
  }
}
