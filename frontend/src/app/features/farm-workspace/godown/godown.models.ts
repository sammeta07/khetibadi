import type { DispatchBuyer } from '../../dashboard/export-dispatch/export-dispatch.service';
import type {
  GodownCategory,
  GodownItem,
  GodownPurchase,
  GodownStock,
  GodownSupplier,
} from './godown.service';

export type GodownTab = 'stock' | 'purchases' | 'buyers' | 'suppliers';

export interface GodownStockGroup {
  category: GodownCategory;
  label: string;
  stocks: GodownStock[];
}

export interface GodownItemGroup {
  category: GodownCategory;
  label: string;
  items: GodownItem[];
}

export interface GodownPurchaseGroup {
  key: string;
  supplierName: string;
  purchases: GodownPurchase[];
  hasPendingPurchase: boolean;
}

export interface GodownPurchaseCategoryEntry {
  purchase: GodownPurchase;
  items: GodownPurchase['items'];
  categoryTotal: number;
}

export interface GodownPurchaseCategoryGroup {
  category: GodownCategory;
  label: string;
  entries: GodownPurchaseCategoryEntry[];
  hasPendingPurchase: boolean;
}

export type PurchaseDropdownField = 'item' | 'supplier';

export interface PurchaseDropdownState {
  lineIndex: number;
  field: PurchaseDropdownField;
}

export interface PurchaseDropdownPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export type ContactDeleteTarget =
  | { type: 'buyer'; buyer: DispatchBuyer }
  | { type: 'supplier'; supplier: GodownSupplier };
