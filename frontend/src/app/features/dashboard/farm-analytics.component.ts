import { CommonModule } from '@angular/common';
import { Component, computed, input, OnChanges, OnInit, signal, SimpleChanges, inject } from '@angular/core';
import { ChartData, ChartOptions } from 'chart.js';
import { ReportService } from '../reports/report.service';
import { ReportRow, Fertilizer, Plot } from '../../shared/models/domain.models';
import { formatLocalDate } from '../../shared/utils/local-date.util';
import { ExportDispatch, ExportDispatchService, DispatchBuyer, HarvestBatch } from './export-dispatch.service';
import { ChunkPlantation } from './farm-workspace.service';
import { AnalyticsChartComponent } from './analytics-chart.component';

type AnalyticsRange = '7D' | '30D' | '90D' | 'ALL';
type GradeName = 'Grade A' | 'Grade B' | 'Grade C';

const GRADES: GradeName[] = ['Grade A', 'Grade B', 'Grade C'];
const GRADE_COLORS = ['#16A34A', '#2563EB', '#D97706'];
const CHART_COLORS = {
  green: '#1B5E20',
  emerald: '#2E7D32',
  blue: '#0284C7',
  amber: '#D97706',
  rose: '#E11D48',
  slate: '#64748B',
};

interface GradeSummary {
  name: GradeName;
  boxes: number;
  share: number;
  color: string;
}

interface BuyerSummary {
  name: string;
  collected: number;
  due: number;
}

@Component({
  selector: 'app-farm-analytics',
  standalone: true,
  imports: [CommonModule, AnalyticsChartComponent],
  templateUrl: './farm-analytics.component.html',
  styleUrl: './farm-analytics.component.scss',
})
export class FarmAnalyticsComponent implements OnInit, OnChanges {
  readonly farmId = input.required<string>();
  readonly chunks = input<Plot[]>([]);
  readonly fertilizers = input<Fertilizer[]>([]);
  readonly plantations = input<ChunkPlantation[]>([]);

  private readonly exportService = inject(ExportDispatchService);
  private readonly reportService = inject(ReportService);

  protected readonly selectedRange = signal<AnalyticsRange>('30D');
  protected readonly loading = signal(true);
  protected readonly dailyEntriesLoading = signal(false);
  protected readonly errorMessage = signal('');
  private readonly harvestBatches = signal<HarvestBatch[]>([]);
  private readonly dispatches = signal<ExportDispatch[]>([]);
  private readonly buyers = signal<DispatchBuyer[]>([]);
  private readonly dailyEntries = signal<ReportRow[]>([]);
  private requestId = 0;
  private dailyRequestId = 0;

  protected readonly filteredHarvestBatches = computed(() =>
    this.harvestBatches().filter((batch) => this.isInSelectedRange(batch.harvest_date)),
  );
  protected readonly filteredDispatches = computed(() =>
    this.dispatches().filter((dispatch) => this.isInSelectedRange(dispatch.dispatch_date)),
  );
  protected readonly filteredDailyEntries = computed(() =>
    this.dailyEntries().filter((entry) => this.isInSelectedRange(entry.entry_date)),
  );
  protected readonly totalRevenue = computed(() =>
    this.filteredDispatches().reduce((total, dispatch) => total + this.amount(dispatch.total_amount), 0),
  );
  protected readonly totalReceived = computed(() =>
    this.filteredDispatches().reduce((total, dispatch) => {
      const totalAmount = this.amount(dispatch.total_amount);
      return total + Math.min(totalAmount, this.amount(dispatch.amount_received));
    }, 0),
  );
  protected readonly collectionRate = computed(() =>
    this.totalRevenue() > 0 ? (this.totalReceived() / this.totalRevenue()) * 100 : 0,
  );
  protected readonly harvestedBoxes = computed(() =>
    this.filteredHarvestBatches().reduce((total, batch) => total + this.amount(batch.total_boxes), 0),
  );
  protected readonly harvestedWeightKg = computed(() =>
    this.filteredHarvestBatches().reduce((total, batch) => total + this.amount(batch.total_weight_kg), 0),
  );
  protected readonly activePlantCount = computed(() => {
    const activeChunkIds = new Set(
      this.chunks().filter((chunk) => chunk.is_active && !chunk.isDisabled).map((chunk) => chunk.id),
    );
    return this.plantations()
      .filter((plantation) => activeChunkIds.has(plantation.chunk_id))
      .reduce((total, plantation) => total + this.amount(plantation.plant_count), 0);
  });
  protected readonly gradeSummary = computed<GradeSummary[]>(() => {
    const totals = new Map(GRADES.map((grade) => [grade, 0]));
    for (const batch of this.filteredHarvestBatches()) {
      const grade = this.matchGrade(batch.grade_name);
      if (grade) {
        totals.set(grade, (totals.get(grade) ?? 0) + this.amount(batch.total_boxes));
      }
    }
    const overall = [...totals.values()].reduce((sum, boxes) => sum + boxes, 0);
    return GRADES.map((name, index) => {
      const boxes = totals.get(name) ?? 0;
      return {
        name,
        boxes,
        share: overall ? (boxes / overall) * 100 : 0,
        color: GRADE_COLORS[index],
      };
    });
  });
  protected readonly totalGradeBoxes = computed(() =>
    this.gradeSummary().reduce((total, grade) => total + grade.boxes, 0),
  );
  protected readonly activeChunkCount = computed(() =>
    this.chunks().filter((chunk) => chunk.is_active && !chunk.isDisabled).length,
  );
  protected readonly entryDayCount = computed(() =>
    new Set(this.filteredDailyEntries().map((entry) => entry.entry_date.slice(0, 10))).size,
  );

  protected readonly revenueChartData = computed<ChartData<'line'>>(() => {
    const byDate = new Map<string, { dispatched: number; received: number }>();
    for (const dispatch of this.filteredDispatches()) {
      const date = dispatch.dispatch_date.slice(0, 10);
      const totals = byDate.get(date) ?? { dispatched: 0, received: 0 };
      totals.dispatched += this.amount(dispatch.total_amount);
      totals.received += Math.min(this.amount(dispatch.total_amount), this.amount(dispatch.amount_received));
      byDate.set(date, totals);
    }
    const dates = [...byDate.keys()].sort();
    return {
      labels: dates.map((date) => this.shortDate(date)),
      datasets: [
        {
          label: 'Dispatched Value',
          data: dates.map((date) => byDate.get(date)?.dispatched ?? 0),
          borderColor: CHART_COLORS.green,
          backgroundColor: 'rgba(27, 94, 32, 0.13)',
          fill: true,
          tension: 0.35,
          pointRadius: 2,
          pointHoverRadius: 4,
        },
        {
          label: 'Amount Received',
          data: dates.map((date) => byDate.get(date)?.received ?? 0),
          borderColor: CHART_COLORS.blue,
          backgroundColor: CHART_COLORS.blue,
          borderDash: [6, 4],
          fill: false,
          tension: 0.35,
          pointRadius: 2,
          pointHoverRadius: 4,
        },
      ],
    };
  });
  protected readonly revenueChartOptions = computed<ChartOptions<'line'>>(() => ({
    interaction: { intersect: false, mode: 'index' },
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, font: { size: 11 } } },
      tooltip: {
        callbacks: {
          label: (context) => `${context.dataset.label ?? ''}: ${this.formatMoney(this.numericValue(context.parsed.y))}`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: CHART_COLORS.slate, font: { size: 11 }, maxRotation: 0 } },
      y: {
        beginAtZero: true,
        grid: { color: '#EEF2EF' },
        ticks: {
          color: CHART_COLORS.slate,
          font: { size: 11 },
          callback: (value) => this.compactMoney(Number(value)),
        },
      },
    },
  }));
  protected readonly gradeChartData = computed<ChartData<'doughnut'>>(() => ({
    labels: this.gradeSummary().map((grade) => grade.name),
    datasets: [{
      data: this.gradeSummary().map((grade) => grade.boxes),
      backgroundColor: this.gradeSummary().map((grade) => grade.color),
      borderColor: '#ffffff',
      borderWidth: 3,
      hoverOffset: 4,
    }],
  }));
  protected readonly gradeChartOptions = computed<ChartOptions<'doughnut'>>(() => ({
    cutout: '64%',
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (context) => {
            const grade = this.gradeSummary()[context.dataIndex];
            return `${grade?.name ?? context.label}: ${this.formatInteger(this.numericValue(context.parsed))} boxes (${this.formatPercent(grade?.share ?? 0)})`;
          },
        },
      },
    },
  }));
  protected readonly chunkChartData = computed<ChartData<'bar'>>(() => {
    const byChunk = new Map<string, Map<GradeName, number>>();
    for (const batch of this.filteredHarvestBatches()) {
      const grade = this.matchGrade(batch.grade_name);
      if (!grade) {
        continue;
      }
      const chunk = batch.chunk_code || this.chunks().find((item) => item.id === batch.chunk_id)?.plot_code || 'Unknown';
      const totals = byChunk.get(chunk) ?? new Map(GRADES.map((item) => [item, 0]));
      totals.set(grade, (totals.get(grade) ?? 0) + this.amount(batch.total_boxes));
      byChunk.set(chunk, totals);
    }
    const labels = [...byChunk.keys()].sort((first, second) =>
      first.localeCompare(second, undefined, { numeric: true, sensitivity: 'base' }),
    );
    return {
      labels,
      datasets: GRADES.map((grade, index) => ({
        label: grade,
        data: labels.map((chunk) => byChunk.get(chunk)?.get(grade) ?? 0),
        backgroundColor: GRADE_COLORS[index],
        borderRadius: 3,
        stack: 'harvest',
      })),
    };
  });
  protected readonly chunkChartOptions = computed<ChartOptions<'bar'>>(() => ({
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, font: { size: 11 } } },
      tooltip: { callbacks: { label: (context) => `${context.dataset.label}: ${this.formatInteger(this.numericValue(context.parsed.y))} boxes` } },
    },
    scales: {
      x: { stacked: true, grid: { display: false }, ticks: { color: CHART_COLORS.slate, font: { size: 11 } } },
      y: {
        stacked: true,
        beginAtZero: true,
        grid: { color: '#EEF2EF' },
        ticks: { color: CHART_COLORS.slate, font: { size: 11 }, callback: (value) => this.formatInteger(Number(value)) },
      },
    },
  }));
  protected readonly buyerSummary = computed<BuyerSummary[]>(() => {
    const buyerMap = new Map(this.buyers().map((buyer) => [buyer.id, buyer]));
    const groups = new Map<string, BuyerSummary>();
    for (const dispatch of this.filteredDispatches()) {
      const buyer = dispatch.buyer_id ? buyerMap.get(dispatch.buyer_id) : undefined;
      const company = buyer?.company_name || dispatch.company_name || 'Unknown buyer';
      const location = buyer?.location || dispatch.location;
      const label = location ? `${this.titleCase(company)} • ${this.titleCase(location)}` : this.titleCase(company);
      const key = dispatch.buyer_id || `${normalize(company)}|${normalize(location || '')}`;
      const summary = groups.get(key) ?? { name: label, collected: 0, due: 0 };
      const total = this.amount(dispatch.total_amount);
      const received = Math.min(total, this.amount(dispatch.amount_received));
      summary.collected += received;
      summary.due += Math.max(0, total - received);
      groups.set(key, summary);
    }
    return [...groups.values()]
      .sort((first, second) => (second.collected + second.due) - (first.collected + first.due))
      .slice(0, 8);
  });
  protected readonly buyerChartData = computed<ChartData<'bar'>>(() => ({
    labels: this.buyerSummary().map((buyer) => buyer.name),
    datasets: [
      {
        label: 'Paid',
        data: this.buyerSummary().map((buyer) => buyer.collected),
        backgroundColor: '#16A34A',
        borderRadius: 3,
        stack: 'payment',
      },
      {
        label: 'Pending Due',
        data: this.buyerSummary().map((buyer) => buyer.due),
        backgroundColor: '#E11D48',
        borderRadius: 3,
        stack: 'payment',
      },
    ],
  }));
  protected readonly buyerChartOptions = computed<ChartOptions<'bar'>>(() => ({
    indexAxis: 'y',
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, font: { size: 11 } } },
      tooltip: {
        callbacks: {
          label: (context) => `${context.dataset.label}: ${this.formatMoney(this.numericValue(context.parsed.x))}`,
        },
      },
    },
    scales: {
      x: {
        stacked: true,
        beginAtZero: true,
        grid: { color: '#EEF2EF' },
        ticks: { color: CHART_COLORS.slate, font: { size: 11 }, callback: (value) => this.compactMoney(Number(value)) },
      },
      y: { stacked: true, grid: { display: false }, ticks: { color: CHART_COLORS.slate, font: { size: 11 } } },
    },
  }));
  protected readonly yieldChartData = computed<ChartData<'bar'>>(() => {
    const expected = new Map<string, number>();
    const cropNames = new Map<string, string>();
    const averageBoxWeights = this.averageBoxWeightByCrop();
    for (const plantation of this.plantations()) {
      const crop = this.cropKey(plantation.plant_name);
      if (!crop) {
        continue;
      }
      cropNames.set(crop, cropNames.get(crop) ?? this.titleCase(plantation.plant_name));
      const factor = this.kilogramFactor(
        plantation.expected_yield_unit,
        averageBoxWeights.get(crop) ?? 12,
      );
      if (factor === null) {
        continue;
      }
      expected.set(crop, (expected.get(crop) ?? 0) + this.amount(plantation.expected_yield_qty) * factor);
    }
    const actual = new Map<string, number>();
    for (const batch of this.filteredHarvestBatches()) {
      const crop = this.cropKey(batch.crop_name);
      if (!crop) {
        continue;
      }
      cropNames.set(crop, cropNames.get(crop) ?? this.titleCase(batch.crop_name));
      actual.set(crop, (actual.get(crop) ?? 0) + this.amount(batch.total_weight_kg));
    }
    const cropKeys = [...new Set([...expected.keys(), ...actual.keys()])]
      .sort((first, second) =>
        ((actual.get(second) ?? 0) + (expected.get(second) ?? 0)) -
          ((actual.get(first) ?? 0) + (expected.get(first) ?? 0)) ||
        (cropNames.get(first) ?? first).localeCompare(cropNames.get(second) ?? second, undefined, { sensitivity: 'base' }),
      )
      .slice(0, 8);
    return {
      labels: cropKeys.map((crop) => cropNames.get(crop) ?? crop),
      datasets: [
        {
          label: 'Expected Output (kg)',
          data: cropKeys.map((crop) => expected.get(crop) ?? 0),
          backgroundColor: '#0284C7',
          borderRadius: 3,
          minBarLength: 4,
        },
        {
          label: 'Actual Harvested (kg)',
          data: cropKeys.map((crop) => actual.get(crop) ?? 0),
          backgroundColor: '#16A34A',
          borderRadius: 3,
          minBarLength: 4,
        },
      ],
    };
  });
  protected readonly yieldChartOptions = computed<ChartOptions<'bar'>>(() => ({
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, font: { size: 11 } } },
      tooltip: {
        callbacks: {
          label: (context) => `${context.dataset.label}: ${this.formatWeight(this.numericValue(context.parsed.y))}`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: CHART_COLORS.slate, font: { size: 11 } } },
      y: {
        beginAtZero: true,
        grid: { color: '#EEF2EF' },
        ticks: { color: CHART_COLORS.slate, font: { size: 11 }, callback: (value) => `${this.formatInteger(Number(value))} kg` },
      },
    },
  }));
  protected readonly fertilizerUsage = computed(() => {
    const counts = new Map(
      this.fertilizers().map((fertilizer) => [normalize(fertilizer.name), { name: this.titleCase(fertilizer.name), count: 0 }]),
    );
    for (const entry of this.filteredDailyEntries()) {
      const name = entry.fertilizer_name?.trim();
      if (!name) {
        continue;
      }
      const key = normalize(name);
      const summary = counts.get(key) ?? { name: this.titleCase(name), count: 0 };
      summary.count += 1;
      counts.set(key, summary);
    }
    return [...counts.values()]
      .sort((first, second) => second.count - first.count || first.name.localeCompare(second.name, undefined, { sensitivity: 'base' }))
      .slice(0, 8);
  });
  protected readonly fertilizerChartData = computed<ChartData<'bar'>>(() => ({
    labels: this.fertilizerUsage().map((fertilizer) => fertilizer.name),
    datasets: [{
      label: 'Chunk entries',
      data: this.fertilizerUsage().map((fertilizer) => fertilizer.count),
      backgroundColor: this.fertilizerUsage().map((_, index) =>
        [CHART_COLORS.green, CHART_COLORS.emerald, CHART_COLORS.blue, CHART_COLORS.amber, CHART_COLORS.rose, CHART_COLORS.slate][index % 6],
      ),
      borderRadius: 4,
    }],
  }));
  protected readonly fertilizerChartOptions = computed<ChartOptions<'bar'>>(() => ({
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (context) => `${this.formatInteger(this.numericValue(context.parsed.y))} chunk entries` } },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { color: CHART_COLORS.slate, font: { size: 11 }, maxRotation: 35, minRotation: 0 },
      },
      y: {
        beginAtZero: true,
        grid: { color: '#EEF2EF' },
        ticks: { precision: 0, color: CHART_COLORS.slate, font: { size: 11 } },
      },
    },
  }));

  ngOnInit(): void {
    void this.loadAnalytics();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['farmId'] && !changes['farmId'].firstChange) {
      void this.loadAnalytics();
    }
  }

  protected selectRange(range: AnalyticsRange): void {
    if (this.selectedRange() === range) {
      return;
    }
    this.selectedRange.set(range);
    void this.loadDailyEntriesForRange();
  }

  protected async retry(): Promise<void> {
    await this.loadAnalytics();
  }

  protected get hasRevenueData(): boolean {
    return this.filteredDispatches().length > 0;
  }

  protected get hasGradeData(): boolean {
    return this.totalGradeBoxes() > 0;
  }

  protected get hasChunkData(): boolean {
    return (this.chunkChartData().labels?.length ?? 0) > 0;
  }

  protected get hasBuyerData(): boolean {
    return this.buyerSummary().length > 0;
  }

  protected get hasYieldData(): boolean {
    return this.yieldChartData().datasets.some((dataset) =>
      (dataset.data as number[]).some((value) => this.amount(value)),
    );
  }

  protected get hasExpectedOutput(): boolean {
    return !this.plantations().some((plantation) => this.amount(plantation.expected_yield_qty) > 0);
  }

  protected get hasFertilizerData(): boolean {
    return this.filteredDailyEntries().some((entry) => Boolean(entry.fertilizer_name?.trim()));
  }

  protected get rangeOptions(): Array<{ value: AnalyticsRange; label: string }> {
    return [
      { value: '7D', label: '7D' },
      { value: '30D', label: '30D' },
      { value: '90D', label: '90D' },
      { value: 'ALL', label: 'All Time' },
    ];
  }

  private async loadAnalytics(): Promise<void> {
    const farmId = this.farmId();
    const requestId = ++this.requestId;
    this.dailyRequestId += 1;
    this.loading.set(true);
    this.dailyEntriesLoading.set(false);
    this.errorMessage.set('');
    this.harvestBatches.set([]);
    this.dispatches.set([]);
    this.buyers.set([]);
    this.dailyEntries.set([]);
    try {
      const [batches, dispatches, buyers] = await Promise.all([
        this.exportService.getHarvestBatches(farmId),
        this.exportService.getExportDispatches(farmId),
        this.exportService.getDispatchBuyers(farmId),
      ]);
      if (requestId !== this.requestId) {
        return;
      }
      this.harvestBatches.set(batches);
      this.dispatches.set(dispatches);
      this.buyers.set(buyers);
      void this.loadDailyEntriesForRange();
    } catch (error) {
      if (requestId === this.requestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load farm analytics.');
      }
    } finally {
      if (requestId === this.requestId) {
        this.loading.set(false);
      }
    }
  }

  private async loadDailyEntriesForRange(): Promise<void> {
    const requestId = ++this.dailyRequestId;
    this.dailyEntries.set([]);
    this.dailyEntriesLoading.set(true);
    try {
      const report = await this.reportService.getFarmReport(
        this.farmId(),
        this.rangeStartDate(),
        formatLocalDate(new Date()),
        null,
      );
      if (requestId === this.dailyRequestId) {
        this.dailyEntries.set(report.dailyEntries);
      }
    } catch (error) {
      if (requestId === this.dailyRequestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load farm entry activity.');
      }
    } finally {
      if (requestId === this.dailyRequestId) {
        this.dailyEntriesLoading.set(false);
      }
    }
  }

  private rangeStartDate(): string {
    const range = this.selectedRange();
    if (range === 'ALL') {
      return '1970-01-01';
    }
    const dayCount = Number(range.slice(0, -1));
    const start = new Date(`${formatLocalDate(new Date())}T00:00:00`);
    start.setDate(start.getDate() - dayCount + 1);
    return formatLocalDate(start);
  }

  private isInSelectedRange(value: string): boolean {
    const date = value.slice(0, 10);
    const range = this.selectedRange();
    if (range === 'ALL') {
      return true;
    }
    const dayCount = Number(range.slice(0, -1));
    const today = formatLocalDate(new Date());
    const start = new Date(`${today}T00:00:00`);
    start.setDate(start.getDate() - dayCount + 1);
    return date >= formatLocalDate(start) && date <= today;
  }

  private matchGrade(value: string): GradeName | null {
    const normalized = normalize(value).replace(/[^a-z0-9]/g, '');
    return GRADES.find((grade) => normalized === normalize(grade).replace(/[^a-z0-9]/g, '')) ?? null;
  }

  private kilogramFactor(unit: string, averageBoxWeightKg: number): number | null {
    const normalized = unit.trim().toLowerCase().replace(/\s+/g, '');
    if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(normalized)) {
      return 1;
    }
    if (['g', 'gram', 'grams'].includes(normalized)) {
      return 0.001;
    }
    if (['quintal', 'quintals', 'qtl'].includes(normalized)) {
      return 100;
    }
    if (['ton', 'tons', 'tonne', 'tonnes', 'mt'].includes(normalized)) {
      return 1000;
    }
    if (['box', 'boxes'].includes(normalized)) {
      return averageBoxWeightKg;
    }
    return null;
  }

  private averageBoxWeightByCrop(): Map<string, number> {
    const totals = new Map<string, { boxes: number; weightKg: number }>();
    for (const batch of this.harvestBatches()) {
      const crop = this.cropKey(batch.crop_name);
      const boxes = this.amount(batch.total_boxes);
      if (!crop || boxes <= 0) {
        continue;
      }
      const total = totals.get(crop) ?? { boxes: 0, weightKg: 0 };
      total.boxes += boxes;
      total.weightKg += this.amount(batch.total_weight_kg);
      totals.set(crop, total);
    }
    return new Map(
      [...totals]
        .filter(([, total]) => total.weightKg > 0)
        .map(([crop, total]) => [crop, total.weightKg / total.boxes]),
    );
  }

  private cropKey(value: string): string {
    return value.trim().toLowerCase();
  }

  private amount(value: number | string | null | undefined): number {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }

  private numericValue(value: number | null | undefined): number {
    return Number.isFinite(value) ? Number(value) : 0;
  }

  private shortDate(value: string): string {
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(date);
  }

  private titleCase(value: string): string {
    return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, boundary: string, letter: string) =>
      `${boundary}${letter.toLocaleUpperCase()}`,
    );
  }

  protected formatInteger(value: number): string {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value);
  }

  protected formatMoney(value: number): string {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
  }

  protected formatPercent(value: number): string {
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)}%`;
  }

  protected formatWeight(value: number): string {
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)} kg`;
  }

  private compactMoney(value: number): string {
    return `₹${new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`;
  }
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}
