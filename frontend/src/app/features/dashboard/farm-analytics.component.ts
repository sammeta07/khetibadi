import { CommonModule } from '@angular/common';
import { Component, computed, input, OnChanges, OnInit, signal, SimpleChanges, inject } from '@angular/core';
import { ChartData, ChartOptions } from 'chart.js';
import { ReportService } from '../reports/report.service';
import { ReportRow, Fertilizer, Plot, Farm, FarmInvitation } from '../../shared/models/domain.models';
import { formatLocalDate } from '../../shared/utils/local-date.util';
import { ExportDispatch, ExportDispatchService, DispatchBuyer, HarvestBatch } from './export-dispatch.service';
import { ChunkPlantation } from './farm-workspace.service';
import { AnalyticsChartComponent } from './analytics-chart.component';
import { FarmWorkersService, WorkerAttendanceRecord } from './farm-workers.service';
import { DashboardService } from './dashboard.service';
import { InviteSupervisorModalComponent } from './invite-supervisor-modal.component';
import { NotificationService } from '../../core/notifications/notification.service';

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

interface FertilizerConsumption {
  name: string;
  unit: string;
  quantity: number;
  entriesCount: number;
  chunks: string[];
  recordedEntries: number;
  unrecordedEntries: number;
}

interface FertilizerInventoryItem {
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

interface CropSellingRate {
  name: string;
  boxes: number;
  weightKg: number;
  totalAmount: number;
  averageRate: number;
  minRate: number;
  maxRate: number;
}

@Component({
  selector: 'app-farm-analytics',
  standalone: true,
  imports: [CommonModule, AnalyticsChartComponent, InviteSupervisorModalComponent],
  templateUrl: './farm-analytics.component.html',
  styleUrl: './farm-analytics.component.scss',
})
export class FarmAnalyticsComponent implements OnInit, OnChanges {
  readonly farmId = input.required<string>();
  readonly farm = input<Farm | null>(null);
  readonly role = input<'OWNER' | 'SUPERVISOR' | 'WORKER'>('SUPERVISOR');
  readonly members = input<Array<{
    user_id: string;
    name: string;
    role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
    is_active: boolean;
  }>>([]);
  readonly chunks = input<Plot[]>([]);
  readonly fertilizers = input<Fertilizer[]>([]);
  readonly plantations = input<ChunkPlantation[]>([]);

  private readonly exportService = inject(ExportDispatchService);
  private readonly reportService = inject(ReportService);
  private readonly workersService = inject(FarmWorkersService);
  private readonly dashboardService = inject(DashboardService);
  private readonly notifications = inject(NotificationService);

  protected readonly selectedRange = signal<AnalyticsRange>('30D');
  protected readonly loading = signal(true);
  protected readonly dailyEntriesLoading = signal(false);
  protected readonly errorMessage = signal('');
  private readonly harvestBatches = signal<HarvestBatch[]>([]);
  private readonly dispatches = signal<ExportDispatch[]>([]);
  private readonly buyers = signal<DispatchBuyer[]>([]);
  private readonly dailyEntries = signal<ReportRow[]>([]);
  private readonly attendanceRecords = signal<WorkerAttendanceRecord[]>([]);
  protected readonly farmInvitations = signal<FarmInvitation[]>([]);
  protected readonly invitationError = signal('');
  protected readonly inviteOpen = signal(false);
  protected readonly revokingInvitationId = signal('');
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
  protected readonly filteredAttendanceRecords = computed(() =>
    this.attendanceRecords().filter((record) => this.isInSelectedRange(record.date)),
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
  protected readonly labourExpense = computed(() =>
    this.filteredAttendanceRecords().reduce((total, record) => total + this.amount(record.wageEarned), 0),
  );
  protected readonly netMargin = computed(() => this.totalRevenue() - this.labourExpense());
  protected readonly labourShare = computed(() =>
    this.totalRevenue() > 0 ? (this.labourExpense() / this.totalRevenue()) * 100 : null,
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
  protected readonly pendingInvitations = computed(() =>
    this.farmInvitations().filter((invitation) => invitation.status === 'PENDING'),
  );
  protected readonly activeSupervisors = computed(() =>
    this.members().filter((member) => member.role === 'SUPERVISOR' && member.is_active),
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
  protected readonly revenueLabourChartData = computed<ChartData<'bar'>>(() => {
    const groups = new Map<string, { label: string; revenue: number; labour: number }>();
    for (const dispatch of this.filteredDispatches()) {
      const bucket = this.rangeBucket(dispatch.dispatch_date);
      const values = groups.get(bucket.key) ?? { label: bucket.label, revenue: 0, labour: 0 };
      values.revenue += this.amount(dispatch.total_amount);
      groups.set(bucket.key, values);
    }
    for (const record of this.filteredAttendanceRecords()) {
      const bucket = this.rangeBucket(record.date);
      const values = groups.get(bucket.key) ?? { label: bucket.label, revenue: 0, labour: 0 };
      values.labour += this.amount(record.wageEarned);
      groups.set(bucket.key, values);
    }
    const buckets = [...groups.entries()].sort(([first], [second]) => first.localeCompare(second));
    return {
      labels: buckets.map(([, values]) => values.label),
      datasets: [
        {
          label: 'Dispatched Revenue',
          data: buckets.map(([, values]) => values.revenue),
          backgroundColor: CHART_COLORS.green,
          borderRadius: 3,
        },
        {
          label: 'Worker Labour Cost',
          data: buckets.map(([, values]) => values.labour),
          backgroundColor: CHART_COLORS.amber,
          borderRadius: 3,
        },
      ],
    };
  });
  protected readonly revenueLabourChartOptions = computed<ChartOptions<'bar'>>(() => ({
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
        ticks: { color: CHART_COLORS.slate, font: { size: 11 }, callback: (value) => this.compactMoney(Number(value)) },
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
      const key = dispatch.buyer_id || normalize(company);
      const summary = groups.get(key) ?? { name: this.titleCase(company), collected: 0, due: 0 };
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
  protected buyerPaidPercent(buyer: BuyerSummary): number {
    const total = buyer.collected + buyer.due;
    return total > 0 ? (buyer.collected / total) * 100 : 0;
  }

  protected buyerDuePercent(buyer: BuyerSummary): number {
    const total = buyer.collected + buyer.due;
    return total > 0 ? (buyer.due / total) * 100 : 0;
  }
  protected readonly yieldChartData = computed<ChartData<'bar'>>(() => {
    const expected = new Map<string, number>();
    const cropNames = new Map<string, string>();
    const averageBoxWeights = this.averageBoxWeightByCrop();
    for (const plantation of this.plantations()) {
      const crop = this.cropKey(plantation.output_name);
      if (!crop) {
        continue;
      }
      cropNames.set(crop, cropNames.get(crop) ?? this.titleCase(plantation.output_name));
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
  protected readonly fertilizerConsumption = computed<FertilizerConsumption[]>(() => {
    const groups = new Map<string, FertilizerConsumption>();
    for (const entry of this.filteredDailyEntries()) {
      const rawName = entry.fertilizer_name?.trim();
      if (!rawName) {
        continue;
      }
      const unit = entry.unit.trim() || 'unit';
      const key = `${normalize(rawName)}|${normalize(unit)}`;
      const group = groups.get(key) ?? {
        name: this.titleCase(rawName),
        unit,
        quantity: 0,
        entriesCount: 0,
        chunks: [],
        recordedEntries: 0,
        unrecordedEntries: 0,
      };
      group.entriesCount += 1;
      const chunk = entry.chunk_code.trim();
      if (chunk && !group.chunks.includes(chunk)) {
        group.chunks.push(chunk);
      }
      const quantity = entry.quantity == null ? 0 : this.amount(entry.quantity);
      if (quantity > 0) {
        group.quantity += quantity;
        group.recordedEntries += 1;
      } else {
        group.unrecordedEntries += 1;
      }
      groups.set(key, group);
    }
    return [...groups.values()]
      .map((group) => ({
        ...group,
        chunks: group.chunks.sort((first, second) =>
          first.localeCompare(second, undefined, { numeric: true, sensitivity: 'base' }),
        ),
      }))
      .sort((first, second) => second.quantity - first.quantity || first.name.localeCompare(second.name));
  });
  protected readonly fertilizerInventory = computed<FertilizerInventoryItem[]>(() =>
    this.fertilizers()
      .filter((fertilizer) => fertilizer.totalQuantity > 0)
      .map((fertilizer) => {
        const total = fertilizer.totalQuantity;
        const used = Math.min(total, Math.max(0, fertilizer.usedQuantity));
        const remaining = Math.min(total, Math.max(0, fertilizer.remainingQuantity));
        return {
          id: fertilizer.id,
          name: this.titleCase(fertilizer.name),
          unit: fertilizer.default_unit,
          total,
          used,
          remaining,
          remainingPercent: Math.round((remaining / total) * 100),
          usedPercent: Math.round((used / total) * 100),
          lowStock: remaining / total < 0.2,
        };
      })
      .sort((first, second) =>
        first.remainingPercent - second.remainingPercent ||
        first.name.localeCompare(second.name, undefined, { sensitivity: 'base' }),
      ),
  );
  protected readonly fertilizerConsumptionChartData = computed<ChartData<'bar'>>(() => ({
    labels: this.fertilizerConsumption().map((item) => item.name),
    datasets: [{
      label: 'Consumption',
      data: this.fertilizerConsumption().map((item) =>
        item.quantity > 0 ? item.quantity : item.entriesCount,
      ),
      backgroundColor: this.fertilizerConsumption().map((_, index) =>
        [CHART_COLORS.green, CHART_COLORS.blue, CHART_COLORS.amber, CHART_COLORS.rose, CHART_COLORS.emerald, CHART_COLORS.slate][index % 6],
      ),
      borderRadius: 6,
      borderSkipped: false,
      barThickness: 18,
    }],
  }));
  protected readonly fertilizerConsumptionChartOptions = computed<ChartOptions<'bar'>>(() => ({
    indexAxis: 'y',
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          title: (items) => this.fertilizerConsumption()[items[0]?.dataIndex]?.name ?? '',
          label: (context) => {
            const item = this.fertilizerConsumption()[context.dataIndex];
            if (!item) {
              return '';
            }
            return item.quantity > 0
              ? `Quantity: ${this.formatQuantity(item.quantity)} ${item.unit}`
              : `Applications: ${item.entriesCount} ${item.entriesCount === 1 ? 'entry' : 'entries'} (qty not recorded)`;
          },
          afterLabel: (context) => {
            const item = this.fertilizerConsumption()[context.dataIndex];
            if (!item) {
              return [];
            }
            const details = [`Chunks: ${item.chunks.length ? item.chunks.join(', ') : 'not recorded'}`];
            if (item.quantity > 0 && item.unrecordedEntries > 0) {
              details.push(`${item.unrecordedEntries} ${item.unrecordedEntries === 1 ? 'entry' : 'entries'} without quantity`);
            }
            return details;
          },
        },
      },
    },
    scales: {
      x: {
        beginAtZero: true,
        grid: { color: '#EEF2EF' },
        ticks: { color: CHART_COLORS.slate, font: { size: 10 }, precision: 0 },
      },
      y: {
        grid: { display: false },
        ticks: { color: CHART_COLORS.slate, font: { size: 10 }, autoSkip: false },
      },
    },
  }));
  protected readonly fertilizerConsumptionChartHeight = computed(() =>
    Math.max(180, this.fertilizerConsumption().length * 36),
  );
  protected readonly cropSellingRates = computed<CropSellingRate[]>(() => {
    const groups = new Map<string, CropSellingRate>();
    for (const dispatch of this.filteredDispatches()) {
      for (const item of dispatch.items) {
        const crop = item.crop_name.trim();
        const key = normalize(crop);
        const weightKg = this.amount(item.weight_kg);
        if (!key || weightKg <= 0) {
          continue;
        }
        const rate = this.amount(item.rate_per_kg);
        const lineAmount = this.amount(item.line_amount) || rate * weightKg;
        const summary = groups.get(key) ?? {
          name: this.titleCase(crop),
          boxes: 0,
          weightKg: 0,
          totalAmount: 0,
          averageRate: 0,
          minRate: rate,
          maxRate: rate,
        };
        summary.boxes += this.amount(item.boxes_sold);
        summary.weightKg += weightKg;
        summary.totalAmount += lineAmount;
        summary.minRate = Math.min(summary.minRate, rate);
        summary.maxRate = Math.max(summary.maxRate, rate);
        groups.set(key, summary);
      }
    }
    return [...groups.values()]
      .map((crop) => ({ ...crop, averageRate: crop.totalAmount / crop.weightKg }))
      .sort((first, second) => second.weightKg - first.weightKg || first.name.localeCompare(second.name));
  });
  protected readonly cropSellingRateChartData = computed<ChartData<'bar'>>(() => ({
    labels: this.cropSellingRates().map((crop) => crop.name),
    datasets: [{
      label: 'Average selling rate',
      data: this.cropSellingRates().map((crop) => crop.averageRate),
      backgroundColor: this.cropSellingRates().map((_, index) =>
        [CHART_COLORS.green, CHART_COLORS.blue, CHART_COLORS.amber, CHART_COLORS.rose, CHART_COLORS.emerald, CHART_COLORS.slate][index % 6],
      ),
      borderRadius: 6,
      borderSkipped: false,
      barThickness: 18,
    }],
  }));
  protected readonly cropSellingRateChartOptions = computed<ChartOptions<'bar'>>(() => ({
    indexAxis: 'y',
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          title: (items) => this.cropSellingRates()[items[0]?.dataIndex]?.name ?? '',
          label: (context) => {
            const crop = this.cropSellingRates()[context.dataIndex];
            return crop ? `Avg Rate: ${this.formatMoney(crop.averageRate)}/kg` : '';
          },
          afterLabel: (context) => {
            const crop = this.cropSellingRates()[context.dataIndex];
            if (!crop) {
              return [];
            }
            const details = [
              `Volume: ${this.formatWeight(crop.weightKg)} (${this.formatInteger(crop.boxes)} ${crop.boxes === 1 ? 'Box' : 'Boxes'})`,
            ];
            if (crop.minRate !== crop.maxRate) {
              details.push(`Range: ${this.formatMoney(crop.minRate)} – ${this.formatMoney(crop.maxRate)}/kg`);
            }
            return details;
          },
        },
      },
    },
    scales: {
      x: {
        beginAtZero: true,
        grid: { color: '#EEF2EF' },
        ticks: {
          color: CHART_COLORS.slate,
          font: { size: 10 },
          callback: (value) => `₹${this.formatInteger(Number(value))}`,
        },
      },
      y: {
        grid: { display: false },
        ticks: { color: CHART_COLORS.slate, font: { size: 10 }, autoSkip: false },
      },
    },
  }));
  protected readonly cropSellingRateChartHeight = computed(() =>
    Math.max(180, this.cropSellingRates().length * 36),
  );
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
    if (this.role() === 'OWNER') {
      void this.loadTeam();
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['farmId'] || changes['role']) && !changes['farmId']?.firstChange) {
      void this.loadAnalytics();
      if (this.role() === 'OWNER') {
        void this.loadTeam();
      } else {
        this.farmInvitations.set([]);
        this.invitationError.set('');
      }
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

  protected async loadTeam(): Promise<void> {
    if (this.role() !== 'OWNER') {
      return;
    }
    this.invitationError.set('');
    try {
      this.farmInvitations.set(await this.dashboardService.getFarmInvitations(this.farmId()));
    } catch (error) {
      this.invitationError.set(
        error instanceof Error ? error.message : 'Could not load team invitations.',
      );
    }
  }

  protected async revokeInvitation(invitation: FarmInvitation): Promise<void> {
    if (this.revokingInvitationId() || invitation.status !== 'PENDING') {
      return;
    }
    this.revokingInvitationId.set(invitation.id);
    this.invitationError.set('');
    try {
      await this.dashboardService.revokeInvitation(invitation.id);
      this.farmInvitations.update((invitations) => invitations.map((item) =>
        item.id === invitation.id ? { ...item, status: 'CANCELLED' } : item,
      ));
      this.notifications.success('Invitation cancelled.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not cancel invitation.';
      this.invitationError.set(message);
      this.notifications.error(message);
    } finally {
      this.revokingInvitationId.set('');
    }
  }

  protected assignedChunks(invitation: FarmInvitation): string {
    return invitation.assigned_chunks.map((chunk) => chunk.chunk_code).join(', ');
  }

  protected handleInvitationSent(): void {
    this.inviteOpen.set(false);
    void this.loadTeam();
  }

  protected get hasRevenueData(): boolean {
    return this.filteredDispatches().length > 0;
  }

  protected get hasRevenueLabourData(): boolean {
    return this.filteredDispatches().length > 0 || this.filteredAttendanceRecords().length > 0;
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
    this.attendanceRecords.set([]);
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
    this.attendanceRecords.set([]);
    this.dailyEntriesLoading.set(true);
    try {
      const fromDate = this.rangeStartDate();
      const toDate = formatLocalDate(new Date());
      const [report, attendance] = await Promise.all([
        this.reportService.getFarmReport(this.farmId(), fromDate, toDate, null),
        this.workersService.getAttendanceRange(this.farmId(), fromDate, toDate),
      ]);
      if (requestId === this.dailyRequestId) {
        this.dailyEntries.set(report.dailyEntries);
        this.attendanceRecords.set(attendance);
      }
    } catch (error) {
      if (requestId === this.dailyRequestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load farm activity.');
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

  private rangeBucket(value: string): { key: string; label: string } {
    const date = value.slice(0, 10);
    if (this.selectedRange() === '7D') {
      return { key: date, label: this.shortDate(date) };
    }
    if (this.selectedRange() === 'ALL') {
      const month = date.slice(0, 7);
      const parsed = new Date(`${month}-01T00:00:00`);
      return {
        key: month,
        label: Number.isNaN(parsed.getTime())
          ? month
          : new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit' }).format(parsed),
      };
    }
    const [year, month, day] = date.split('-').map(Number);
    const weekStart = new Date(Date.UTC(year, month - 1, day));
    const daysSinceMonday = (weekStart.getUTCDay() + 6) % 7;
    weekStart.setUTCDate(weekStart.getUTCDate() - daysSinceMonday);
    const key = weekStart.toISOString().slice(0, 10);
    return { key, label: this.shortDate(key) };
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

  private formatQuantity(value: number): string {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  }

  private compactMoney(value: number): string {
    return `₹${new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`;
  }
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}
