import type { FormControl, FormGroup } from '@angular/forms';
import type { ExportDispatch, HarvestBatch } from './export-dispatch.service';

export type ExportDispatchView = 'stock' | 'dispatches';

export interface StockGradeGroup {
  key: string;
  gradeName: string;
  remainingByUnit: Array<{ unit: string; quantity: number }>;
  batches: HarvestBatch[];
}

export interface StockCropGroup {
  key: string;
  cropName: string;
  remainingByUnit: Array<{ unit: string; quantity: number }>;
  grades: StockGradeGroup[];
}

export interface StockGradeGroupBuilder {
  key: string;
  gradeName: string;
  quantities: Map<string, number>;
  batches: HarvestBatch[];
}

export interface StockCropGroupBuilder {
  key: string;
  cropName: string;
  grades: Map<string, StockGradeGroupBuilder>;
}

export interface DispatchStockItem {
  batchId: string;
  cropName: string;
  gradeName: string;
  unit: string;
  availableQuantity: number;
  chunkCode: string;
  harvestDate: string;
}

export interface LastSoldRate {
  buyerKey: string;
  buyerName: string;
  rate: number;
  unit: string;
}

export type DispatchDisplayStatus = 'PAID' | 'PARTIAL' | 'DUE';

export interface DispatchRecordView {
  record: ExportDispatch;
  id: string;
  dispatchDate: string;
  status: DispatchDisplayStatus;
  boxes: number;
  weightKg: number;
  totalAmount: number;
  receivedAmount: number;
  dueAmount: number;
}

export interface CompanyDispatchGroup {
  key: string;
  companyName: string;
  contactSummary: string;
  totalBoxes: number;
  totalKg: number;
  totalAmount: number;
  totalReceived: number;
  totalDue: number;
  dispatchCount: number;
  dispatches: DispatchRecordView[];
}

export interface DropdownPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export type DispatchItemForm = FormGroup<{
  selected: FormControl<boolean>;
  configured: FormControl<boolean>;
  batchId: FormControl<string>;
  quantity: FormControl<number>;
  ratePerUnit: FormControl<number>;
}>;
