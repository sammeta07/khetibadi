export type AnalyticsRange = '7D' | '30D' | '90D' | 'ALL';

export type GradeName = 'Grade A' | 'Grade B' | 'Grade C';

export interface FarmAnalyticsMember {
  user_id: string;
  name: string;
  role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
  is_active: boolean;
}

export interface GradeSummary {
  name: GradeName;
  boxes: number;
  share: number;
  color: string;
}

export interface BuyerSummary {
  name: string;
  collected: number;
  due: number;
}

export interface FertilizerConsumption {
  name: string;
  unit: string;
  quantity: number;
  entriesCount: number;
  chunks: string[];
  recordedEntries: number;
  unrecordedEntries: number;
}

export interface FertilizerInventoryItem {
  id: string;
  name: string;
  unit: string;
  total: number;
  used: number;
  remaining: number;
  remainingPercent: number;
  usedPercent: number;
  lowStock: boolean;
}

export interface CropSellingRate {
  name: string;
  boxes: number;
  weightKg: number;
  totalAmount: number;
  averageRate: number;
  minRate: number;
  maxRate: number;
}
