import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { ChunkActionCode } from '../../../shared/models/chunk.models';

export type GodownCategory =
  | ChunkActionCode
  | 'OTHER'
  | 'FERTILIZER_PESTICIDE'
  | 'FIELD_SUPPLY'
  | 'PACKAGING';

export interface GodownItem {
  id: string;
  farmId: string;
  name: string;
  category: GodownCategory;
  variety?: string | null;
  unit: string;
  isReturnable: boolean;
  availableQuantity?: number;
  issuedQuantity: number;
  isActive: boolean;
}

export interface GodownStock {
  itemId: string;
  name: string;
  category: GodownCategory;
  variety?: string | null;
  unit: string;
  isReturnable?: boolean;
  issuedQuantity?: number;
  purchasedQty: number;
  usedQty: number;
  availableQty: number;
  avgUnitCost: number;
  stockValue: number;
}

export interface GodownChunkInputCost {
  chunkId: string;
  totalCost: number;
}

export interface GodownMovement {
  id: string;
  farmId: string;
  itemId: string;
  itemName: string;
  variety?: string | null;
  unit: string;
  movementType: 'IN' | 'OUT' | 'ADJUSTMENT';
  quantity: number;
  unitCost: number;
  referenceType: string;
  referenceId: string | null;
  chunkId: string | null;
  movementDate: string;
  notes: string | null;
  createdAt: string;
}

export interface GodownPurchase {
  id: string;
  purchaseDate: string;
  supplierId: string | null;
  supplierName: string;
  invoiceNo: string | null;
  paymentStatus: 'PAID' | 'PENDING';
  totalAmount: number;
  notes: string | null;
  items: Array<{
    id: string;
    itemId: string;
    itemName: string;
    category: GodownCategory;
    variety?: string | null;
    unit: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
}

export interface GodownSupplier {
  id: string;
  farmId: string;
  supplierName: string;
  contactPerson: string | null;
  contactMobile: string | null;
  location: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GodownCategoryOption {
  value: GodownCategory;
  label: string;
}

export interface StockInCatalogOption {
  catalogItemId: string;
  name: string;
  unit: string;
  itemType: 'CONSUMABLE' | 'RETURNABLE';
  isSelected: boolean;
  isLocked: boolean;
}

export interface StockInSelectedItem {
  itemId: string;
  catalogItemId: string | null;
  name: string;
  unit: string;
  isReturnable: boolean;
  issuedQuantity: number;
  availableQty: number;
  purchasedQty: number;
  avgUnitCost: number;
  stockValue: number;
  canRemove: boolean;
  isLocked: boolean;
}

export interface StockInCategory {
  category: GodownCategory;
  label: string;
  catalogOptions: StockInCatalogOption[];
  selectedItems: StockInSelectedItem[];
}

@Injectable({ providedIn: 'root' })
export class GodownService {
  private readonly graphql = inject(GraphqlService);

  async getItems(farmId: string): Promise<GodownItem[]> {
    const result = await this.graphql.request<{ godownItems: GodownItem[] }>(`
      query GetGodownItems($farmId: ID!) {
        godownItems(farmId: $farmId) {
          id farmId name category variety unit isReturnable
          availableQuantity issuedQuantity isActive
        }
      }
    `, { farmId });
    return result.godownItems ?? [];
  }

  async getStockSummary(farmId: string): Promise<GodownStock[]> {
    const result = await this.graphql.request<{ godownStockSummary: GodownStock[] }>(`
      query GetGodownStockSummary($farmId: ID!) {
        godownStockSummary(farmId: $farmId) {
          itemId name category variety unit isReturnable issuedQuantity
          purchasedQty usedQty availableQty avgUnitCost stockValue
        }
      }
    `, { farmId });
    return result.godownStockSummary ?? [];
  }

  async getChunkInputCosts(farmId: string): Promise<GodownChunkInputCost[]> {
    const result = await this.graphql.request<{
      godownChunkInputCosts: GodownChunkInputCost[];
    }>(`
      query GetGodownChunkInputCosts($farmId: ID!) {
        godownChunkInputCosts(farmId: $farmId) { chunkId totalCost }
      }
    `, { farmId });
    return result.godownChunkInputCosts ?? [];
  }

  async getInventoryReport(farmId: string): Promise<{
    stocks: GodownStock[];
    movements: GodownMovement[];
  }> {
    const result = await this.graphql.request<{
      godownStockSummary: GodownStock[];
      godownMovements: GodownMovement[];
    }>(`
      query GetGodownInventoryReport($farmId: ID!) {
        godownStockSummary(farmId: $farmId) {
          itemId name category variety unit isReturnable issuedQuantity
          purchasedQty usedQty availableQty avgUnitCost stockValue
        }
        godownMovements(farmId: $farmId) {
          id farmId itemId itemName variety unit movementType quantity unitCost
          referenceType referenceId chunkId movementDate notes createdAt
        }
      }
    `, { farmId });
    return {
      stocks: result.godownStockSummary ?? [],
      movements: result.godownMovements ?? [],
    };
  }

  async getStockInOverview(farmId: string): Promise<StockInCategory[]> {
    const result = await this.graphql.request<{ stockInOverview: StockInCategory[] }>(`
      query GodownGetStockInOverview($farmId: ID!) {
        stockInOverview(farmId: $farmId) {
          category label
          catalogOptions { catalogItemId name unit itemType isSelected isLocked }
          selectedItems {
            itemId catalogItemId name unit isReturnable issuedQuantity availableQty
            purchasedQty avgUnitCost stockValue canRemove isLocked
          }
        }
      }
    `, { farmId });
    return result.stockInOverview ?? [];
  }

  async getPurchases(farmId: string): Promise<GodownPurchase[]> {
    const result = await this.graphql.request<{ godownPurchases: GodownPurchase[] }>(`
      query GodownGetPurchases($farmId: ID!) {
        godownPurchases(farmId: $farmId) {
          id purchaseDate supplierId supplierName invoiceNo paymentStatus totalAmount notes
          items { id itemId itemName category variety unit quantity unitPrice totalPrice }
        }
      }
    `, { farmId });
    return result.godownPurchases ?? [];
  }

  async getSuppliers(farmId: string): Promise<GodownSupplier[]> {
    const result = await this.graphql.request<{ godownSuppliers: GodownSupplier[] }>(`
      query GodownGetSuppliers($farmId: ID!) {
        godownSuppliers(farmId: $farmId) {
          id farmId supplierName contactPerson contactMobile location createdAt updatedAt
        }
      }
    `, { farmId });
    return result.godownSuppliers ?? [];
  }

  async getPurchaseFormData(farmId: string): Promise<{
    godownItems: GodownItem[];
    godownSuppliers: GodownSupplier[];
  }> {
    const result = await this.graphql.request<{
      godownItems: GodownItem[];
      godownSuppliers: GodownSupplier[];
    }>(`
      query GodownGetPurchaseFormData($farmId: ID!) {
        godownItems(farmId: $farmId) {
          id farmId name category variety unit isReturnable
          availableQuantity issuedQuantity isActive
        }
        godownSuppliers(farmId: $farmId) {
          id farmId supplierName contactPerson contactMobile location createdAt updatedAt
        }
      }
    `, { farmId });
    return {
      godownItems: result.godownItems ?? [],
      godownSuppliers: result.godownSuppliers ?? [],
    };
  }

  async toggleCatalogItem(
    farmId: string,
    catalogItemId: string,
    checked: boolean,
  ): Promise<void> {
    const result = await this.graphql.request<{ toggleCatalogItem: boolean }>(`
      mutation ToggleGodownCatalogItem($farmId: ID!, $catalogItemId: ID!, $checked: Boolean!) {
        toggleCatalogItem(farmId: $farmId, catalogItemId: $catalogItemId, checked: $checked)
      }
    `, { farmId, catalogItemId, checked });
    if (!result.toggleCatalogItem) {
      throw new Error('Catalog item selection could not be updated.');
    }
  }

  async addCustomItem(farmId: string, input: {
    category: GodownCategory;
    name: string;
    unit: string;
    itemType: 'CONSUMABLE' | 'RETURNABLE';
  }): Promise<GodownItem> {
    const result = await this.graphql.request<{ addCustomStockItem: GodownItem }>(`
      mutation AddGodownCustomStockItem($farmId: ID!, $input: AddCustomStockItemInput!) {
        addCustomStockItem(farmId: $farmId, input: $input) {
          id farmId name category variety unit isReturnable
          availableQuantity issuedQuantity isActive
        }
      }
    `, { farmId, input });
    return result.addCustomStockItem;
  }

  async createItem(farmId: string, input: {
    name: string;
    category: GodownCategory;
    variety?: string | null;
    unit: string;
    isReturnable?: boolean;
  }): Promise<GodownItem> {
    const result = await this.graphql.request<{ createGodownItem: GodownItem }>(`
      mutation CreateGodownItem($farmId: ID!, $input: CreateGodownItemInput!) {
        createGodownItem(farmId: $farmId, input: $input) {
          id farmId name category variety unit isReturnable
          availableQuantity issuedQuantity isActive
        }
      }
    `, { farmId, input });
    return result.createGodownItem;
  }

  async updateItem(farmId: string, itemId: string, input: {
    name: string;
    category: GodownCategory;
    variety?: string | null;
    unit: string;
    isReturnable: boolean;
    isActive: boolean;
  }): Promise<GodownItem> {
    const result = await this.graphql.request<{ updateGodownItem: GodownItem }>(`
      mutation UpdateGodownItem($farmId: ID!, $itemId: ID!, $input: UpdateGodownItemInput!) {
        updateGodownItem(farmId: $farmId, itemId: $itemId, input: $input) {
          id farmId name category variety unit isReturnable
          availableQuantity issuedQuantity isActive
        }
      }
    `, { farmId, itemId, input });
    return result.updateGodownItem;
  }

  async deleteItem(farmId: string, itemId: string): Promise<void> {
    const result = await this.graphql.request<{ deleteGodownItem: boolean }>(`
      mutation DeleteGodownItem($farmId: ID!, $itemId: ID!) {
        deleteGodownItem(farmId: $farmId, itemId: $itemId)
      }
    `, { farmId, itemId });
    if (!result.deleteGodownItem) {
      throw new Error('Godown item could not be deleted.');
    }
  }

  async returnItem(
    farmId: string,
    itemId: string,
    quantity: number,
    damagedQuantity: number,
  ): Promise<GodownItem> {
    const result = await this.graphql.request<{ returnGodownItem: GodownItem }>(`
      mutation ReturnGodownItem(
        $farmId: ID!,
        $itemId: ID!,
        $quantity: Float!,
        $damagedQuantity: Float!
      ) {
        returnGodownItem(
          farmId: $farmId,
          itemId: $itemId,
          quantity: $quantity,
          damagedQuantity: $damagedQuantity
        ) {
          id farmId name category variety unit isReturnable
          availableQuantity issuedQuantity isActive
        }
      }
    `, { farmId, itemId, quantity, damagedQuantity });
    return result.returnGodownItem;
  }

  async createPurchase(input: {
    farmId: string;
    purchaseDate: string;
    supplierId: string;
    invoiceNo: string | null;
    paymentStatus: 'PAID' | 'PENDING';
    items: Array<{ itemId: string; quantity: number; unitPrice: number }>;
  }): Promise<void> {
    await this.graphql.request(`
      mutation CreateGodownPurchase($input: CreateGodownPurchaseInput!) {
        createGodownPurchase(input: $input) { id }
      }
    `, { input });
  }

  async createSupplier(farmId: string, input: {
    supplierName: string;
    contactPerson: string | null;
    contactMobile: string | null;
    location: string | null;
  }): Promise<GodownSupplier> {
    const result = await this.graphql.request<{ createGodownSupplier: GodownSupplier }>(`
      mutation CreateGodownSupplier($farmId: ID!, $input: CreateGodownSupplierInput!) {
        createGodownSupplier(farmId: $farmId, input: $input) {
          id farmId supplierName contactPerson contactMobile location createdAt updatedAt
        }
      }
    `, { farmId, input });
    return result.createGodownSupplier;
  }

  async updateSupplier(farmId: string, supplierId: string, input: {
    supplierName: string;
    contactPerson: string | null;
    contactMobile: string | null;
    location: string | null;
  }): Promise<GodownSupplier> {
    const result = await this.graphql.request<{ updateGodownSupplier: GodownSupplier }>(`
      mutation UpdateGodownSupplier(
        $farmId: ID!,
        $supplierId: ID!,
        $input: UpdateGodownSupplierInput!
      ) {
        updateGodownSupplier(farmId: $farmId, supplierId: $supplierId, input: $input) {
          id farmId supplierName contactPerson contactMobile location createdAt updatedAt
        }
      }
    `, { farmId, supplierId, input });
    return result.updateGodownSupplier;
  }

  async deleteSupplier(farmId: string, supplierId: string): Promise<void> {
    const result = await this.graphql.request<{ deleteGodownSupplier: boolean }>(`
      mutation DeleteGodownSupplier($farmId: ID!, $supplierId: ID!) {
        deleteGodownSupplier(farmId: $farmId, supplierId: $supplierId)
      }
    `, { farmId, supplierId });
    if (!result.deleteGodownSupplier) {
      throw new Error('Supplier could not be deleted.');
    }
  }

  async markPaid(farmId: string, purchaseId: string): Promise<void> {
    await this.graphql.request(`
      mutation MarkGodownPurchasePaid($farmId: ID!, $purchaseId: ID!) {
        markPurchasePaid(farmId: $farmId, purchaseId: $purchaseId) { id }
      }
    `, { farmId, purchaseId });
  }
}
