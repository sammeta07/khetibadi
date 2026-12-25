import { CommonModule } from '@angular/common';
import { Component, computed, HostListener, input, OnChanges, signal, SimpleChanges, inject } from '@angular/core';
import { ChartData, ChartOptions } from 'chart.js';
import { NotificationService } from '../../../core/notifications/notification.service';
import { Plot } from '../../../shared/models/chunk.models';
import { Farm } from '../../../shared/models/farm.models';
import { FarmInvitation } from '../../../shared/models/invitation.models';
import { AnalyticsChartComponent } from '../analytics-chart/analytics-chart.component';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import { InviteSupervisorModalComponent } from '../invite-supervisor-modal/invite-supervisor-modal.component';
import { ReportService } from '../../reports/report/report.service';
import type {
  ChunkCycle,
  ChunkCycleInsights,
  FarmCycleSummary,
} from '../../reports/report/report.models';
import type { FarmAnalyticsMember } from './farm-analytics.models';

interface InputCostCategorySummary {
  category: string;
  totalCost: number;
}

type InsightPeriod = 'ALL' | 'YEAR' | 'CUSTOM';

function localDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

@Component({
  selector: 'app-farm-analytics',
  standalone: true,
  imports: [CommonModule, AnalyticsChartComponent, InviteSupervisorModalComponent],
  templateUrl: './farm-analytics.component.html',
  styleUrl: './farm-analytics.component.scss',
})
export class FarmAnalyticsComponent implements OnChanges {
  readonly farmId = input.required<string>();
  readonly farm = input<Farm | null>(null);
  readonly role = input<'OWNER' | 'SUPERVISOR' | 'WORKER'>('SUPERVISOR');
  readonly members = input<FarmAnalyticsMember[]>([]);
  readonly chunks = input<Plot[]>([]);
  readonly chunk = input<Plot | null>(null);

  private readonly reportService = inject(ReportService);
  private readonly farmsDataService = inject(FarmsDataService);
  private readonly notifications = inject(NotificationService);

  protected readonly selectedChunkId = signal('');
  protected readonly selectedCycleId = signal('');
  protected readonly currentYear = new Date().getFullYear();
  protected readonly insightPeriod = signal<InsightPeriod>('YEAR');
  protected readonly selectedInsightYear = signal(this.currentYear);
  protected readonly yearDropdownOpen = signal(false);
  protected readonly customFromDate = signal(`${this.currentYear}-01-01`);
  protected readonly customToDate = signal(localDateInputValue(new Date()));
  protected readonly insightPeriodError = signal('');
  protected readonly cycles = signal<ChunkCycle[]>([]);
  protected readonly insights = signal<ChunkCycleInsights | null>(null);
  protected readonly globalInsights = signal<FarmCycleSummary | null>(null);
  protected readonly globalStockValue = signal(0);
  protected readonly loading = signal(true);
  protected readonly errorMessage = signal('');
  protected readonly farmInvitations = signal<FarmInvitation[]>([]);
  protected readonly invitationError = signal('');
  protected readonly inviteOpen = signal(false);
  protected readonly revokingInvitationId = signal('');

  private readonly cyclesCache = new Map<string, ChunkCycle[]>();
  private readonly insightsCache = new Map<string, ChunkCycleInsights>();
  private requestId = 0;

  protected readonly farmChunks = computed(() =>
    this.chunk()
      ? [this.chunk()!]
      : this.chunks().filter((chunk) => chunk.farm_id === this.farmId()),
  );
  protected readonly insightYears = computed(() => {
    const firstYear = Math.min(this.globalInsights()?.farmStartYear ?? this.currentYear, this.currentYear);
    return Array.from(
      { length: Math.max(1, this.currentYear - firstYear + 1) },
      (_, index) => this.currentYear - index,
    );
  });
  protected readonly insightPeriodLabel = computed(() => {
    if (this.insightPeriod() === 'ALL') {
      return 'All cycles';
    }
    if (this.insightPeriod() === 'CUSTOM') {
      return 'Custom date range';
    }
    return `${this.selectedInsightYear()} cycles`;
  });
  protected readonly hasGlobalInsightData = computed(() => {
    const summary = this.globalInsights();
    return !!summary && (
      summary.inputEntryCount > 0 ||
      summary.dispatchBoxes > 0 ||
      summary.totalInputCost > 0 ||
      summary.dispatchValue > 0
    );
  });
  protected readonly selectedChunk = computed(() =>
    this.farmChunks().find((chunk) => chunk.id === this.selectedChunkId()) ?? null,
  );
  protected readonly selectedCycle = computed(() =>
    this.cycles().find((cycle) => cycle.id === this.selectedCycleId()) ?? null,
  );
  protected readonly netProfit = computed(() =>
    (this.insights()?.dispatchValue ?? 0) - (this.insights()?.totalInputCost ?? 0),
  );
  protected readonly globalNetProfit = computed(() =>
    (this.globalInsights()?.dispatchValue ?? 0) - (this.globalInsights()?.totalInputCost ?? 0),
  );
  protected readonly globalComparisonChartData = computed<ChartData<'bar'>>(() => ({
    labels: ['Farm'],
    datasets: [
      {
        label: 'Input Cost',
        data: [this.globalInsights()?.totalInputCost ?? 0],
        backgroundColor: '#D97706',
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 42,
      },
      {
        label: 'Dispatch / Output Value',
        data: [this.globalInsights()?.dispatchValue ?? 0],
        backgroundColor: '#16A34A',
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 42,
      },
    ],
  }));
  protected readonly globalChunkComparisonChartData = computed<ChartData<'bar'>>(() => {
    const chunks = this.globalInsights()?.chunks ?? [];
    return {
      labels: chunks.map((chunk) => chunk.chunkCode.toUpperCase()),
      datasets: [
        {
          label: 'Input Materials',
          data: chunks.map((chunk) => chunk.totalInputCost),
          backgroundColor: '#D97706',
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 30,
        },
        {
          label: 'Dispatch / Output Value',
          data: chunks.map((chunk) => chunk.dispatchValue),
          backgroundColor: '#16A34A',
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 30,
        },
      ],
    };
  });
  protected readonly globalInputBreakdownItems = computed(() => {
    const totalInputCost = this.globalInsights()?.totalInputCost ?? 0;
    const categoryLabels: Record<string, string> = {
      FERTILIZER: 'Fertilizer',
      LABOR: 'Labor',
      PLANTATION: 'Seeds & Plantation',
    };
    const categoryCosts = new Map<string, number>();
    for (const item of this.globalInsights()?.inputCategories ?? []) {
      const code = item.category.trim().toUpperCase();
      const category = categoryLabels[code] ?? 'Other';
      categoryCosts.set(category, (categoryCosts.get(category) ?? 0) + item.totalCost);
    }

    return ['Seeds & Plantation', 'Fertilizer', 'Labor', 'Other']
      .flatMap((category) => {
        const totalCost = categoryCosts.get(category) ?? 0;
        return totalCost > 0
          ? [{
            category,
            totalCost,
            sharePercentage: totalInputCost > 0 ? (totalCost / totalInputCost) * 100 : 0,
          }]
          : [];
      });
  });
  protected readonly globalChunkChartMinWidth = computed(() =>
    Math.max(300, (this.globalInsights()?.chunks.length ?? 0) * 92 + 72),
  );
  protected readonly pendingInvitations = computed(() =>
    this.farmInvitations().filter((invitation) => invitation.status === 'PENDING'),
  );
  protected readonly activeSupervisors = computed(() =>
    this.members().filter((member) => member.role === 'SUPERVISOR' && member.is_active),
  );
  protected readonly comparisonChartData = computed<ChartData<'bar'>>(() => {
    const chunkName = this.selectedChunk()?.plot_code.toUpperCase() ?? 'Chunk';
    const data = this.insights();
    return {
      labels: [chunkName],
      datasets: [
        {
          label: 'Input Cost',
          data: [data?.totalInputCost ?? 0],
          backgroundColor: '#D97706',
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 42,
        },
        {
          label: 'Dispatch / Output Value',
          data: [data?.dispatchValue ?? 0],
          backgroundColor: '#16A34A',
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 42,
        },
      ],
    };
  });
  protected readonly inputBreakdownItems = computed<InputCostCategorySummary[]>(() => {
    const costsByCategory = new Map<string, number>();
    for (const item of this.insights()?.inputItems ?? []) {
      const category = item.category?.trim() || 'Uncategorized';
      const key = category.toUpperCase();
      costsByCategory.set(key, (costsByCategory.get(key) ?? 0) + item.totalCost);
    }
    return [...costsByCategory].map(([category, totalCost]) => ({
      category: this.formatCategoryLabel(category),
      totalCost,
    })).sort((left, right) =>
      right.totalCost - left.totalCost || left.category.localeCompare(right.category),
    );
  });
  protected readonly inputBreakdownChartData = computed<ChartData<'bar'>>(() => {
    const items = this.inputBreakdownItems();
    return {
      labels: items.map((item) => item.category),
      datasets: [{
        label: 'Category Input Cost',
        data: items.map((item) => item.totalCost),
        backgroundColor: '#D97706',
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 24,
      }],
    };
  });
  protected readonly inputBreakdownChartHeight = computed(() =>
    Math.max(160, this.inputBreakdownItems().length * 42 + 64),
  );
  protected readonly comparisonChartOptions: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: { top: 16, right: 4 } },
    plugins: {
      legend: {
        position: 'bottom',
        labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, font: { size: 11 } },
      },
      tooltip: {
        callbacks: {
          label: (context) => `${context.dataset.label ?? ''}: ${this.formatMoney(Number(context.parsed.y) || 0)}`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: '#64748B', font: { size: 11 } } },
      y: {
        beginAtZero: true,
        grace: '25%',
        grid: { color: '#EEF2EF' },
        ticks: {
          color: '#64748B',
          font: { size: 10 },
          callback: (value) => this.compactMoney(Number(value)),
        },
      },
    },
  };
  protected readonly inputBreakdownChartOptions: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: 'y',
    layout: { padding: { left: 12, right: 112 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (context) => {
            const value = Number(context.parsed.x) || 0;
            const total = this.insights()?.totalInputCost ?? 0;
            const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
            return `${this.formatMoney(value)} · ${percentage}%`;
          },
        },
      },
    },
    scales: {
      x: {
        beginAtZero: true,
        grace: '55%',
        grid: { color: '#EEF2EF' },
        ticks: {
          color: '#64748B',
          font: { size: 9 },
          callback: (value) => this.compactMoney(Number(value)),
        },
      },
      y: {
        grid: { display: false },
        ticks: {
          color: '#34493B',
          font: { size: 10 },
          padding: 6,
          callback: (_value, index) =>
            this.wrapCategoryLabel(this.inputBreakdownItems()[index]?.category ?? ''),
        },
      },
    },
  };

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['farmId'] || changes['chunk']) {
      this.requestId += 1;
      this.cyclesCache.clear();
      this.insightsCache.clear();
      this.cycles.set([]);
      this.insights.set(null);
      this.globalInsights.set(null);
      this.globalStockValue.set(0);
      this.selectedChunkId.set('');
      this.selectedCycleId.set('');
      this.farmInvitations.set([]);
      this.invitationError.set('');
      this.revokingInvitationId.set('');
      this.insightPeriodError.set('');
      this.yearDropdownOpen.set(false);
      if (changes['farmId']) {
        this.insightPeriod.set('YEAR');
        this.selectedInsightYear.set(this.currentYear);
        this.customFromDate.set(`${this.currentYear}-01-01`);
        this.customToDate.set(localDateInputValue(new Date()));
      }
    }

    if (this.chunk()) {
      this.selectedChunkId.set(this.chunk()!.id);
      if (this.farmId()) {
        void this.loadCyclesAndInsights();
      }
    } else if (changes['farmId'] || changes['chunks']) {
      if (this.farmId()) {
        void this.loadGlobalInsights();
      }
    }

    if (!this.chunk() && (changes['farmId'] || changes['chunks'])) {
      const currentChunkExists = this.farmChunks().some((chunk) => chunk.id === this.selectedChunkId());
      if (!currentChunkExists) {
        this.selectedChunkId.set(this.farmChunks()[0]?.id ?? '');
        this.selectedCycleId.set('');
        this.cycles.set([]);
      }
    }

    if (
      (changes['farmId'] || changes['farm'] || changes['role']) &&
      this.role() === 'OWNER' &&
      this.farm()?.id === this.farmId()
    ) {
      void this.loadTeam();
    }
  }

  protected selectChunk(event: Event): void {
    const chunkId = (event.target as HTMLSelectElement).value;
    if (!chunkId || chunkId === this.selectedChunkId()) {
      return;
    }
    this.selectedChunkId.set(chunkId);
    this.selectedCycleId.set('');
    this.cycles.set([]);
    this.insights.set(null);
    void this.loadCyclesAndInsights();
  }

  protected selectCycle(event: Event): void {
    const cycleId = (event.target as HTMLSelectElement).value;
    if (!cycleId || cycleId === this.selectedCycleId()) {
      return;
    }
    this.selectedCycleId.set(cycleId);
    void this.loadCycleInsights();
  }

  protected cycleLabel(cycle: ChunkCycle): string {
    const end = cycle.isOngoing ? 'Ongoing' : this.formatDate(cycle.endDate);
    return `Cycle ${cycle.cycleNumber}: ${this.formatDate(cycle.startDate)} – ${end}`;
  }

  protected selectInsightPeriod(period: 'ALL' | 'CUSTOM'): void {
    this.insightPeriodError.set('');
    this.insightPeriod.set(period);
    if (period === 'ALL') {
      void this.loadGlobalInsights();
      return;
    }
    this.applyCustomRange();
  }

  protected toggleYearDropdown(): void {
    this.yearDropdownOpen.update((isOpen) => !isOpen);
  }

  protected selectInsightYear(year: number): void {
    if (!this.insightYears().includes(year)) {
      this.insightPeriodError.set('Choose a valid farm year.');
      return;
    }
    this.insightPeriodError.set('');
    this.selectedInsightYear.set(year);
    this.insightPeriod.set('YEAR');
    this.yearDropdownOpen.set(false);
    void this.loadGlobalInsights();
  }

  protected closeYearDropdown(): void {
    this.yearDropdownOpen.set(false);
  }

  @HostListener('document:click', ['$event'])
  protected closeYearDropdownOnOutsideClick(event: Event): void {
    if (!this.yearDropdownOpen()) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest('.insight-year-select')) {
      return;
    }
    this.closeYearDropdown();
  }

  @HostListener('document:keydown.escape')
  protected closeYearDropdownOnEscape(): void {
    this.closeYearDropdown();
  }

  protected updateCustomFromDate(event: Event): void {
    this.customFromDate.set((event.target as HTMLInputElement).value);
  }

  protected updateCustomToDate(event: Event): void {
    this.customToDate.set((event.target as HTMLInputElement).value);
  }

  protected applyCustomRange(): void {
    const fromDate = this.customFromDate();
    const toDate = this.customToDate();
    if (!fromDate || !toDate || fromDate > toDate) {
      this.insightPeriodError.set('Choose a valid custom date range.');
      return;
    }
    this.insightPeriod.set('CUSTOM');
    this.insightPeriodError.set('');
    void this.loadGlobalInsights();
  }

  protected formatDate(value: string): string {
    const date = new Date(`${value.slice(0, 10)}T00:00:00`);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  }

  protected formatMoney(value: number): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(value);
  }

  protected formatQuantity(value: number): string {
    return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value);
  }

  protected wrapCategoryLabel(value: string): string[] {
    const lines: string[] = [];
    for (const word of value.split(/\s+/).filter(Boolean)) {
      const currentLine = lines[lines.length - 1];
      if (currentLine && currentLine.length + word.length + 1 <= 14) {
        lines[lines.length - 1] = `${currentLine} ${word}`;
      } else {
        lines.push(word);
      }
    }
    return lines.length ? lines : ['Uncategorized'];
  }

  private formatCategoryLabel(value: string): string {
    const labels: Record<string, string> = {
      FIELD_SUPPLY: 'Field Supplies',
      FERTILIZER_PESTICIDE: 'Fertilizer & Pesticide',
      LABOR: 'Labor',
      PACKAGING: 'Packaging',
      PLANTATION: 'Seeds & Plantation',
      SPRAY: 'Pesticide / Spray',
      UNCATEGORIZED: 'Uncategorized',
    };
    if (labels[value]) return labels[value];
    return value
      .toLowerCase()
      .split('_')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  protected async retry(): Promise<void> {
    if (!this.chunk()) {
      await this.loadGlobalInsights();
      return;
    }
    this.cyclesCache.delete(`${this.farmId()}:${this.selectedChunkId()}`);
    await this.loadCyclesAndInsights();
  }

  private async loadGlobalInsights(): Promise<void> {
    const farmId = this.farmId();
    if (!farmId) {
      this.loading.set(false);
      return;
    }
    const { fromDate, toDate } = this.selectedInsightDateRange();
    if (this.insightPeriod() === 'CUSTOM' && (!fromDate || !toDate || fromDate > toDate)) {
      this.requestId += 1;
      this.loading.set(false);
      this.errorMessage.set('');
      this.insightPeriodError.set('Choose a valid custom date range.');
      return;
    }
    const requestId = ++this.requestId;
    this.loading.set(true);
    this.errorMessage.set('');
    try {
      const data = await this.reportService.getFarmCycleSummary(
        farmId,
        fromDate,
        toDate,
        (fresh, stockValue) => {
          if (requestId === this.requestId) {
            this.globalInsights.set(fresh);
            this.globalStockValue.set(stockValue);
          }
        },
      );
      if (requestId === this.requestId) {
        this.globalInsights.set(data.insights);
        this.globalStockValue.set(data.stockValue);
      }
    } catch (error) {
      if (requestId === this.requestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load farm insights.');
      }
    } finally {
      if (requestId === this.requestId) {
        this.loading.set(false);
      }
    }
  }

  private selectedInsightDateRange(): { fromDate: string | null; toDate: string | null } {
    if (this.insightPeriod() === 'ALL') {
      return { fromDate: null, toDate: null };
    }
    if (this.insightPeriod() === 'YEAR') {
      const year = this.selectedInsightYear();
      return { fromDate: `${year}-01-01`, toDate: `${year}-12-31` };
    }
    return { fromDate: this.customFromDate(), toDate: this.customToDate() };
  }

  protected async loadTeam(): Promise<void> {
    const farmId = this.farmId();
    if (this.role() !== 'OWNER' || !farmId) {
      return;
    }
    const requestId = this.requestId;
    this.invitationError.set('');
    try {
      const invitations = await this.farmsDataService.getFarmInvitations(farmId);
      if (requestId === this.requestId && farmId === this.farmId()) {
        this.farmInvitations.set(invitations);
      }
    } catch (error) {
      if (requestId === this.requestId && farmId === this.farmId()) {
        this.invitationError.set(
          error instanceof Error ? error.message : 'Could not load team invitations.',
        );
      }
    }
  }

  protected async revokeInvitation(invitation: FarmInvitation): Promise<void> {
    if (this.revokingInvitationId() || invitation.status !== 'PENDING') {
      return;
    }
    const farmId = this.farmId();
    this.revokingInvitationId.set(invitation.id);
    this.invitationError.set('');
    try {
      await this.farmsDataService.revokeInvitation(invitation.id);
      if (farmId === this.farmId()) {
        this.farmInvitations.update((invitations) => invitations.map((item) =>
          item.id === invitation.id ? { ...item, status: 'CANCELLED' } : item,
        ));
      }
      this.notifications.success('Invitation cancelled.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not cancel the invitation.';
      if (farmId === this.farmId()) {
        this.invitationError.set(message);
      }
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

  private async loadCyclesAndInsights(): Promise<void> {
    const farmId = this.farmId();
    const chunkId = this.selectedChunkId();
    if (!farmId || !chunkId) {
      this.loading.set(false);
      this.insights.set(null);
      return;
    }

    const requestId = ++this.requestId;
    this.loading.set(true);
    this.errorMessage.set('');
    this.insights.set(null);
    try {
      const key = `${farmId}:${chunkId}`;
      let chunkCycles = this.cyclesCache.get(key);
      if (!chunkCycles) {
        chunkCycles = await this.reportService.getChunkCycles(farmId, chunkId);
        this.cyclesCache.set(key, chunkCycles);
      }
      if (requestId !== this.requestId) {
        return;
      }
      this.cycles.set(chunkCycles);
      const nextCycle = chunkCycles.find((cycle) => cycle.id === this.selectedCycleId())
        ?? chunkCycles.find((cycle) => cycle.isOngoing)
        ?? chunkCycles[0];
      if (!nextCycle) {
        this.loading.set(false);
        return;
      }
      this.selectedCycleId.set(nextCycle.id);
      await this.loadCycleInsights(requestId);
    } catch (error) {
      if (requestId === this.requestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load chunk cycles.');
        this.loading.set(false);
      }
    }
  }

  private async loadCycleInsights(activeRequestId?: number): Promise<void> {
    const requestId = activeRequestId ?? ++this.requestId;
    const farmId = this.farmId();
    const chunkId = this.selectedChunkId();
    const cycle = this.selectedCycle();
    if (!farmId || !chunkId || !cycle) {
      this.loading.set(false);
      this.insights.set(null);
      return;
    }

    this.loading.set(true);
    this.errorMessage.set('');
    const cacheKey = `${farmId}:${chunkId}:${cycle.startDate}:${cycle.endDate}`;
    const cachedInsights = this.insightsCache.get(cacheKey);
    if (cachedInsights) {
      this.insights.set(cachedInsights);
      this.loading.set(false);
      return;
    }
    const applyFresh = (fresh: ChunkCycleInsights) => {
      if (requestId === this.requestId) {
        this.insightsCache.set(cacheKey, fresh);
        this.insights.set(fresh);
      }
    };
    try {
      const data = await this.reportService.getChunkCycleInsights(
        farmId,
        chunkId,
        cycle.startDate,
        cycle.endDate,
        applyFresh,
      );
      if (requestId === this.requestId) {
        this.insightsCache.set(cacheKey, data);
        this.insights.set(data);
      }
    } catch (error) {
      if (requestId === this.requestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load cycle insights.');
      }
    } finally {
      if (requestId === this.requestId) {
        this.loading.set(false);
      }
    }
  }

  private compactMoney(value: number): string {
    return `₹${new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`;
  }
}