export interface Fertilizer {
  id: string;
  farm_id: string;
  name: string;
  default_unit: string;
  totalQuantity: number;
  usedQuantity: number;
  remainingQuantity: number;
  is_active: boolean;
}
