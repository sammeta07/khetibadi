import { Plot } from '../../../shared/models/chunk.models';
import { ReportRow } from '../../../shared/models/report.models';
import { formatDateForDisplay } from '../../../shared/utils/local-date.util';

export interface PlantationReportRow {
  id: string;
  chunk_id: string;
  farm_id: string;
  plant_name: string;
  plant_category: 'TREE' | 'PLANT' | 'CROP' | 'HERB' | null;
  plant_count: number;
  expected_yield_type: 'FRUIT' | 'GRAIN' | 'FLOWER' | 'VEGETABLE' | 'TIMBER' | 'OTHER';
  expected_yield_qty: number;
  expected_yield_unit: string;
  planted_date: string | null;
  created_by: string;
  chunk_code: string;
}

export interface ReportPlotsResponse {
  getFarmChunks: Array<Omit<Plot, 'plot_code'> & { chunk_code: string }>;
}

export interface FarmReportResponse {
  getFarmReport: {
    plantations: PlantationReportRow[];
    dailyEntries: ReportRow[];
  };
}

export interface ChunkCycle {
  id: string;
  chunkId: string;
  cycleNumber: number;
  startDate: string;
  endDate: string;
  isOngoing: boolean;
}

export interface ChunkCycleInputItem {
  itemId: string;
  itemName: string;
  category: string | null;
  quantity: number;
  unit: string;
  totalCost: number;
}

export interface ChunkCycleInsights {
  totalInputCost: number;
  inputEntryCount: number;
  dispatchBoxes: number;
  dispatchValue: number;
  inputItems: ChunkCycleInputItem[];
}

export interface FarmChunkCurrentCycleInsight {
  chunkId: string;
  chunkCode: string;
  cycleStartDate: string;
  totalInputCost: number;
  inputEntryCount: number;
  dispatchBoxes: number;
  dispatchValue: number;
}

export interface FarmCurrentCycleInsights {
  totalInputCost: number;
  inputEntryCount: number;
  dispatchBoxes: number;
  dispatchValue: number;
  chunks: FarmChunkCurrentCycleInsight[];
}

export interface FarmCycleSummary {
  totalInputCost: number;
  inputEntryCount: number;
  dispatchBoxes: number;
  dispatchValue: number;
  farmStartYear: number;
  inputCategories: FarmCycleInputCategory[];
  chunks: FarmCycleChunkSummary[];
}

export interface FarmCycleInputCategory {
  category: string;
  totalCost: number;
}

export interface FarmCycleChunkSummary {
  chunkId: string;
  chunkCode: string;
  totalInputCost: number;
  dispatchBoxes: number;
  dispatchValue: number;
}

export interface FarmCycleSummaryResponse {
  getFarmCycleSummary: FarmCycleSummary;
  godownStockValue: number;
}

export interface FarmGlobalInsightsResponse {
  getFarmCurrentCycleInsights: FarmCurrentCycleInsights;
  godownStockValue: number;
}

export interface GroupedDailyReportRow {
  entry_date: string;
  chunk_code: string;
  fertilizers: Array<{
    name: string;
    unit: string;
    isNoFertilizer: boolean;
  }>;
  entered_by: string[];
}

export function fertilizerNamesForPdf(
  fertilizers: GroupedDailyReportRow['fertilizers'],
  formatName: (name: string) => string,
): string {
  return fertilizers
    .map(({ name, isNoFertilizer }) => isNoFertilizer ? 'No Fertilizer' : formatName(name))
    .join('\n');
}

export interface FertilizerLogDateGroup {
  dateLabel: string;
  entries: Array<{
    chunkName: string;
    enteredBy: string[];
    fertilizers: GroupedDailyReportRow['fertilizers'];
  }>;
}

interface MutableGroupedDailyReportRow {
  entry_date: string;
  chunk_code: string;
  fertilizers: Map<string, GroupedDailyReportRow['fertilizers'][number]>;
  entered_by: Map<string, string>;
}

export function groupDailyReportRows(rows: ReportRow[]): GroupedDailyReportRow[] {
  const groups = new Map<string, MutableGroupedDailyReportRow>();

  for (const row of rows) {
    const chunkCode = row.chunk_code.trim().replace(/\s+/g, ' ');
    const groupKey = `${row.entry_date}\u0000${chunkCode.toLowerCase()}`;
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        entry_date: row.entry_date,
        chunk_code: chunkCode,
        fertilizers: new Map(),
        entered_by: new Map(),
      };
      groups.set(groupKey, group);
    }

    const fertilizerName = row.fertilizer_name?.trim().replace(/\s+/g, ' ');
    const hasFertilizer = Boolean(fertilizerName);
    const name = fertilizerName || 'No Fertilizer';
    const unit = row.unit.trim() || 'kg';
    const fertilizerKey = `${hasFertilizer ? name.toLowerCase() : ''}\u0000${unit.toLowerCase()}`;
    if (!group.fertilizers.has(fertilizerKey)) {
      group.fertilizers.set(fertilizerKey, {
        name,
        unit,
        isNoFertilizer: !hasFertilizer,
      });
    }

    const enteredBy = row.entered_by.trim().replace(/\s+/g, ' ');
    const enteredByKey = enteredBy.toLowerCase();
    if (enteredBy && !group.entered_by.has(enteredByKey)) {
      group.entered_by.set(enteredByKey, enteredBy);
    }
  }

  return [...groups.values()].map((group) => ({
    entry_date: group.entry_date,
    chunk_code: group.chunk_code,
    fertilizers: [...group.fertilizers.values()],
    entered_by: [...group.entered_by.values()],
  }));
}

export function groupFertilizerLogsByDate(rows: GroupedDailyReportRow[]): FertilizerLogDateGroup[] {
  const groups = new Map<string, { sortDate: string; entries: FertilizerLogDateGroup['entries'] }>();

  for (const row of rows) {
    const dateLabel = formatDateForDisplay(row.entry_date) ?? row.entry_date;
    let group = groups.get(dateLabel);
    if (!group) {
      group = { sortDate: row.entry_date, entries: [] };
      groups.set(dateLabel, group);
    }
    group.entries.push({
      chunkName: row.chunk_code,
      enteredBy: row.entered_by,
      fertilizers: row.fertilizers,
    });
    if (row.entry_date > group.sortDate) {
      group.sortDate = row.entry_date;
    }
  }

  return [...groups.entries()]
    .sort(([, first], [, second]) => second.sortDate.localeCompare(first.sortDate))
    .map(([dateLabel, group]) => ({ dateLabel, entries: group.entries }));
}
