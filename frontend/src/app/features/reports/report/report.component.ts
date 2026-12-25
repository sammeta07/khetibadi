import { CommonModule } from '@angular/common';
import { Component, computed, effect, HostListener, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { SkeletonLoaderComponent } from '../../../shared/components/skeleton-loader/skeleton-loader.component';
import { Plot } from '../../../shared/models/chunk.models';
import { ReportRow } from '../../../shared/models/report.models';
import { formatDateForDisplay } from '../../../shared/utils/local-date.util';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';
import { ExportDispatch, ExportDispatchService } from '../../dashboard/export-dispatch/export-dispatch.service';
import {
  fertilizerNamesForPdf,
  groupDailyReportRows,
} from './report.models';
import type { ChunkCycle, PlantationReportRow } from './report.models';
import { ReportService } from './report.service';

type ReportType = 'plantation' | 'fertilizer' | 'exports';
type ReportAction = `${'download' | 'share'}-${ReportType}`;
type ReportPeriod = 'ALL' | 'YEAR' | 'CUSTOM';
interface ExportCompanyGroup {
  key: string;
  companyName: string;
  location: string;
  totalBoxes: number;
  totalWeightKg: number;
  totalAmount: number;
  totalReceived: number;
  totalDue: number;
  dispatches: ExportDispatch[];
}

function localDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

@Component({
  selector: 'app-report',
  standalone: true,
  imports: [
    CommonModule,
    EmptyStateComponent,
    ReactiveFormsModule,
    SkeletonLoaderComponent,
    SmartTitleCasePipe,
  ],
  templateUrl: './report.component.html',
  styleUrl: './report.component.scss',
})
export class ReportComponent {
  private readonly reportService = inject(ReportService);
  private readonly exportDispatchService = inject(ExportDispatchService);
  private readonly authState = inject(AuthStateService);
  private readonly notifications = inject(NotificationService);
  private readonly smartTitleCasePipe = new SmartTitleCasePipe();

  readonly chunk = input<Plot | null>(null);
  protected readonly currentYear = new Date().getFullYear();
  protected readonly reportPeriod = signal<ReportPeriod>('YEAR');
  protected readonly selectedReportYear = signal(this.currentYear);
  protected readonly yearDropdownOpen = signal(false);
  protected readonly farmStartYear = signal(this.currentYear);
  protected readonly customFromDate = signal(`${this.currentYear}-01-01`);
  protected readonly customToDate = signal(localDateInputValue(new Date()));
  protected readonly reportYears = computed(() => {
    const firstYear = Math.min(this.farmStartYear(), this.currentYear);
    return Array.from(
      { length: Math.max(1, this.currentYear - firstYear + 1) },
      (_, index) => this.currentYear - index,
    );
  });
  protected readonly filters = new FormGroup({
    fromDate: new FormControl('', { nonNullable: true }),
    toDate: new FormControl('', { nonNullable: true }),
    chunkId: new FormControl('', { nonNullable: true }),
  });
  protected readonly plots = signal<Plot[]>([]);
  protected readonly cycles = signal<ChunkCycle[]>([]);
  protected readonly selectedCycleId = signal('');
  protected readonly selectedCycle = computed(() =>
    this.cycles().find((cycle) => cycle.id === this.selectedCycleId()) ?? null,
  );
  protected readonly rows = signal<ReportRow[]>([]);
  protected readonly groupedRows = computed(() => groupDailyReportRows(this.rows()));
  protected readonly plantations = signal<PlantationReportRow[]>([]);
  protected readonly plantationLogs = computed(() => this.plantations());
  protected readonly dispatches = signal<ExportDispatch[]>([]);
  protected readonly exportLogs = computed(() => {
    return [...this.dispatches()]
      .sort((a, b) => b.dispatch_date.localeCompare(a.dispatch_date));
  });
  protected readonly exportCompanyGroups = computed<ExportCompanyGroup[]>(() => {
    const groups = new Map<string, ExportCompanyGroup>();
    for (const dispatch of this.exportLogs()) {
      const companyName = (dispatch.company_name ?? '').trim();
      const location = (dispatch.location ?? '').trim();
      const key = companyName.toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          companyName,
          location,
          totalBoxes: 0,
          totalWeightKg: 0,
          totalAmount: 0,
          totalReceived: 0,
          totalDue: 0,
          dispatches: [],
        };
        groups.set(key, group);
      }

      if (!group.location && location) {
        group.location = location;
      }
      group.totalBoxes += dispatch.total_boxes;
      group.totalWeightKg += dispatch.total_weight_kg;
      group.totalAmount += dispatch.total_amount;
      group.totalReceived += dispatch.amount_received;
      group.totalDue += Math.max(0, dispatch.total_amount - dispatch.amount_received);
      group.dispatches.push(dispatch);
    }

    return [...groups.values()];
  });
  protected readonly loading = signal(false);
  protected readonly activeActions = signal<ReadonlySet<ReportAction>>(new Set());
  protected readonly errorMessage = signal('');
  protected readonly activeReport = signal<ReportType | null>(null);
  private plotsFarmId = '';
  private reportRequestId = 0;
  private observedFarmId: string | null = null;
  private observedChunkId = '';
  private appliedChunkId = '';
  private appliedCycleId = '';
  private farmStartYearFarmId = '';
  private readonly cyclesCache = new Map<string, ChunkCycle[]>();

  constructor() {
    this.filters.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((values) => {
        if (!this.chunk() && this.reportPeriod() === 'CUSTOM') {
          this.customFromDate.set(values.fromDate ?? '');
          this.customToDate.set(values.toDate ?? '');
        }
        void this.loadReport();
      });
    effect(() => {
      const farmId = this.authState.activeFarm()?.id ?? null;
      const chunkId = this.chunk()?.id ?? '';
      if (farmId === this.observedFarmId && chunkId === this.observedChunkId) {
        return;
      }
      this.observedFarmId = farmId;
      this.observedChunkId = chunkId;
      if (farmId) {
        untracked(() => {
          this.plots.set([]);
          this.plotsFarmId = '';
          this.cycles.set([]);
          this.cyclesCache.clear();
          this.farmStartYearFarmId = '';
          this.farmStartYear.set(this.currentYear);
          this.reportPeriod.set('YEAR');
          this.selectedReportYear.set(this.currentYear);
          this.yearDropdownOpen.set(false);
          this.customFromDate.set(`${this.currentYear}-01-01`);
          this.customToDate.set(localDateInputValue(new Date()));
          this.appliedChunkId = '';
          this.appliedCycleId = '';
          this.rows.set([]);
          this.plantations.set([]);
          this.dispatches.set([]);
          this.filters.controls.chunkId.setValue(chunkId, { emitEvent: false });
          void this.loadReport();
        });
      }
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.yearDropdownOpen()) {
      this.yearDropdownOpen.set(false);
      return;
    }
    if (this.activeReport() !== null) {
      this.closeReportViewer();
    }
  }

  @HostListener('document:click', ['$event'])
  protected closeYearDropdownOutside(event: MouseEvent): void {
    if (
      this.yearDropdownOpen() &&
      (!(event.target instanceof Element) || !event.target.closest('.report-year-select'))
    ) {
      this.yearDropdownOpen.set(false);
    }
  }

  protected toggleYearDropdown(): void {
    this.yearDropdownOpen.update((open) => !open);
  }

  protected selectReportPeriod(period: ReportPeriod): void {
    this.reportPeriod.set(period);
    this.yearDropdownOpen.set(false);

    const dateRange = period === 'ALL'
      ? { fromDate: '', toDate: '' }
      : period === 'YEAR'
        ? {
          fromDate: `${this.selectedReportYear()}-01-01`,
          toDate: `${this.selectedReportYear()}-12-31`,
        }
        : {
          fromDate: this.customFromDate(),
          toDate: this.customToDate(),
        };
    this.filters.patchValue(dateRange, { emitEvent: false });
    void this.loadReport();
  }

  protected selectReportYear(year: number): void {
    this.selectedReportYear.set(year);
    this.selectReportPeriod('YEAR');
  }

  protected get farmName(): string {
    return this.authState.activeFarm()?.farm_name ?? '';
  }

  protected selectCycle(event: Event): void {
    const cycleId = (event.target as HTMLSelectElement).value;
    if (!cycleId || cycleId === this.selectedCycleId()) {
      return;
    }
    this.selectedCycleId.set(cycleId);
    this.appliedCycleId = '';
    const cycle = this.cycles().find((item) => item.id === cycleId);
    if (cycle) {
      this.applyCycleDates(cycle);
    }
    void this.loadReport();
  }

  protected cycleLabel(cycle: ChunkCycle): string {
    const end = cycle.isOngoing ? 'Ongoing' : this.formatDisplayDate(cycle.endDate);
    return `Cycle ${cycle.cycleNumber}: ${this.formatDisplayDate(cycle.startDate)} – ${end}`;
  }

  protected async loadReport(): Promise<void> {
    const requestedFarmId = this.authState.activeFarm()?.id ?? '';
    const scopedChunk = this.chunk();
    const requestId = ++this.reportRequestId;
    this.errorMessage.set('');
    if (!requestedFarmId) {
      this.rows.set([]);
      this.plantations.set([]);
      this.dispatches.set([]);
      this.loading.set(false);
      return;
    }
    this.rows.set([]);
    this.plantations.set([]);
    this.dispatches.set([]);
    this.loading.set(true);
    try {
      if (scopedChunk && scopedChunk.farm_id !== requestedFarmId) {
        throw new Error('The selected chunk does not belong to this farm.');
      }
      if (!scopedChunk && this.farmStartYearFarmId !== requestedFarmId) {
        const startYear = await this.reportService.getFarmStartYear(requestedFarmId);
        if (requestId !== this.reportRequestId) {
          return;
        }
        this.farmStartYear.set(startYear);
        this.farmStartYearFarmId = requestedFarmId;
      }
      const plotsKey = scopedChunk
        ? `${requestedFarmId}:chunk:${scopedChunk.id}`
        : `${requestedFarmId}:all`;
      if (this.plotsFarmId !== plotsKey) {
        if (scopedChunk) {
          this.plots.set([scopedChunk]);
        } else {
          const plots = await this.reportService.getFarmPlots(
            requestedFarmId,
            (fresh) => {
              if (requestId === this.reportRequestId) {
                this.plots.set(fresh);
              }
            },
          );
          if (requestId !== this.reportRequestId) {
            return;
          }
          this.plots.set(plots);
        }
        this.plotsFarmId = plotsKey;
      }

      const selectedChunkId = scopedChunk?.id ?? '';
      if (scopedChunk && this.filters.controls.chunkId.value !== selectedChunkId) {
        this.filters.controls.chunkId.setValue(selectedChunkId, { emitEvent: false });
      } else if (!scopedChunk && this.filters.controls.chunkId.value) {
        this.filters.controls.chunkId.setValue('', { emitEvent: false });
      }

      if (!scopedChunk) {
        this.appliedChunkId = '';
        this.appliedCycleId = '';
        this.selectedCycleId.set('');
        this.cycles.set([]);
      } else if (this.appliedChunkId !== selectedChunkId) {
        this.appliedChunkId = selectedChunkId;
        this.selectedCycleId.set('');
        this.appliedCycleId = '';
        this.cycles.set([]);
      }

      let cycle: ChunkCycle | null = null;
      if (scopedChunk && selectedChunkId) {
        const cyclesKey = `${requestedFarmId}:${selectedChunkId}`;
        let chunkCycles = this.cyclesCache.get(cyclesKey);
        if (!chunkCycles) {
          chunkCycles = await this.reportService.getChunkCycles(requestedFarmId, selectedChunkId);
          this.cyclesCache.set(cyclesKey, chunkCycles);
        }
        if (requestId !== this.reportRequestId) {
          return;
        }
        this.cycles.set(chunkCycles);
        cycle = chunkCycles.find((item) => item.id === this.selectedCycleId())
          ?? chunkCycles.find((item) => item.isOngoing)
          ?? chunkCycles[0]
          ?? null;
        if (!cycle) {
          throw new Error('No crop cycles are available for this chunk.');
        }
        if (this.selectedCycleId() !== cycle.id) {
          this.selectedCycleId.set(cycle.id);
          this.appliedCycleId = '';
        }
        if (this.appliedCycleId !== cycle.id) {
          this.applyCycleDates(cycle);
        }
      }

      const filters = this.filters.getRawValue();
      let fromDate = filters.fromDate || (cycle?.startDate ?? null);
      let toDate = filters.toDate || (cycle?.endDate ?? null);
      if (!scopedChunk) {
        if (this.reportPeriod() === 'ALL') {
          fromDate = null;
          toDate = null;
        } else if (this.reportPeriod() === 'YEAR') {
          fromDate = `${this.selectedReportYear()}-01-01`;
          toDate = `${this.selectedReportYear()}-12-31`;
        } else {
          fromDate = filters.fromDate || this.customFromDate() || null;
          toDate = filters.toDate || this.customToDate() || null;
        }
      }
      if (filters.fromDate !== (fromDate ?? '') || filters.toDate !== (toDate ?? '')) {
        this.filters.patchValue(
          { fromDate: fromDate ?? '', toDate: toDate ?? '' },
          { emitEvent: false },
        );
      }
      if (fromDate && toDate && fromDate > toDate) {
        throw new Error('Choose a valid date range.');
      }
      if (
        cycle &&
        ((fromDate && (fromDate < cycle.startDate || fromDate > cycle.endDate)) ||
         (toDate && (toDate < cycle.startDate || toDate > cycle.endDate)))
      ) {
        throw new Error('Choose a valid date range within the selected cycle.');
      }

      const [report, dispatches] = await Promise.all([
        this.reportService.getFarmReport(
          requestedFarmId,
          fromDate,
          toDate,
          selectedChunkId || null,
          (fresh) => {
            if (requestId === this.reportRequestId) {
              this.rows.set(fresh.dailyEntries);
              this.plantations.set(fresh.plantations);
            }
          },
        ),
        this.exportDispatchService.getExportDispatches(
          requestedFarmId,
          selectedChunkId || undefined,
          fromDate ?? undefined,
          toDate ?? undefined,
        ),
      ]);
      if (requestId !== this.reportRequestId) {
        return;
      }
      this.rows.set(report.dailyEntries);
      this.plantations.set(report.plantations);
      this.dispatches.set(dispatches);
    } catch (error) {
      if (requestId === this.reportRequestId) {
        this.rows.set([]);
        this.plantations.set([]);
        this.dispatches.set([]);
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load the report.');
      }
    } finally {
      if (requestId === this.reportRequestId) {
        this.loading.set(false);
      }
    }
  }

  protected formatDisplayDate(value: string | null | undefined): string {
    return formatDateForDisplay(value) ?? '—';
  }

  protected formatQuantity(value: number): string {
    return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value);
  }

  protected formatMoney(value: number): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(value);
  }

  protected openReportViewer(report: ReportType): void {
    if (
      this.loading() ||
      !this.hasReportData(
        report,
        this.plantationLogs().length,
        this.groupedRows().length,
        this.exportLogs().length,
      )
    ) {
      return;
    }
    this.activeReport.set(report);
  }

  protected closeReportViewer(): void {
    this.activeReport.set(null);
  }

  protected reportTitle(report: ReportType): string {
    return report === 'plantation'
      ? 'Plantation Logs'
      : report === 'fertilizer'
        ? 'Fertilizer Logs'
        : 'Export Logs';
  }

  protected activeReportCount(): number {
    return this.activeReport() === 'plantation'
      ? this.plantationLogs().length
      : this.activeReport() === 'fertilizer'
        ? this.groupedRows().length
        : this.exportLogs().length;
  }

  protected reportViewerMetadata(): string {
    return [
      this.smartTitleCasePipe.transform(this.farmName),
      this.chunkFilterLabel(),
    ].filter(Boolean).join(' • ');
  }

  protected reportViewerDateRange(): string {
    const { fromDate, toDate } = this.filters.getRawValue();
    if (!fromDate && !toDate) {
      return 'All dates';
    }
    const formattedFrom = this.formatDisplayDate(fromDate);
    const formattedTo = this.formatDisplayDate(toDate);
    const fromYear = / (\d{4})$/.exec(formattedFrom)?.[1];
    const compactFrom = fromYear && fromYear === / (\d{4})$/.exec(formattedTo)?.[1]
      ? formattedFrom.slice(0, -5)
      : formattedFrom;
    return `${compactFrom} – ${formattedTo}`;
  }

  protected chunkFilterLabel(): string {
    const chunkId = this.filters.controls.chunkId.value;
    const chunk = this.plots().find((plot) => plot.id === chunkId);
    return chunk
      ? this.smartTitleCasePipe.transform(chunk.plot_code, 'uppercase')
      : '';
  }

  protected isActionActive(action: ReportAction): boolean {
    return this.activeActions().has(action);
  }

  protected async downloadReport(report: ReportType): Promise<void> {
    const action: ReportAction = `download-${report}`;
    const plantations = this.plantationLogs();
    const fertilizerRows = this.groupedRows();
    const exportRows = this.exportLogs();
    if (
      this.loading() ||
      !this.hasReportData(report, plantations.length, fertilizerRows.length, exportRows.length) ||
      !this.startAction(action)
    ) {
      return;
    }
    this.errorMessage.set('');
    try {
      const { blob, fileName } = await this.createReportPdf(report, plantations, fertilizerRows, exportRows);
      if (Capacitor.isNativePlatform()) {
        const savedPath = await this.savePdfToDocuments(fileName, await this.toBase64(blob));
        this.notifications.success(`Saved PDF: ${savedPath}`);
      } else {
        this.downloadPdfInBrowser(blob, fileName);
        this.notifications.success('PDF downloaded.');
      }
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not download the PDF report.');
    } finally {
      this.finishAction(action);
    }
  }

  protected async shareReport(report: ReportType): Promise<void> {
    const action: ReportAction = `share-${report}`;
    const plantations = this.plantationLogs();
    const fertilizerRows = this.groupedRows();
    const exportRows = this.exportLogs();
    if (
      this.loading() ||
      !this.hasReportData(report, plantations.length, fertilizerRows.length, exportRows.length) ||
      !this.startAction(action)
    ) {
      return;
    }
    this.errorMessage.set('');
    try {
      const { blob, fileName } = await this.createReportPdf(report, plantations, fertilizerRows, exportRows);
      if (Capacitor.isNativePlatform()) {
        const saved = await Filesystem.writeFile({
          path: fileName,
          data: await this.toBase64(blob),
          directory: Directory.Cache,
          recursive: true,
        });
        await Share.share({ title: fileName, url: saved.uri });
        return;
      }

      const file = new File([blob], fileName, { type: 'application/pdf' });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ title: fileName, files: [file] });
      } else {
        this.downloadPdfInBrowser(blob, fileName);
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not share the PDF report.');
      }
    } finally {
      this.finishAction(action);
    }
  }

  private hasReportData(
    report: ReportType,
    plantationCount: number,
    fertilizerCount: number,
    exportCount: number,
  ): boolean {
    return report === 'plantation'
      ? plantationCount > 0
      : report === 'fertilizer'
        ? fertilizerCount > 0
        : exportCount > 0;
  }

  private startAction(action: ReportAction): boolean {
    if (this.activeActions().has(action)) {
      return false;
    }
    this.activeActions.update((actions) => new Set(actions).add(action));
    return true;
  }

  private finishAction(action: ReportAction): void {
    this.activeActions.update((actions) => {
      const next = new Set(actions);
      next.delete(action);
      return next;
    });
  }

  private async createReportPdf(
    report: ReportType,
    plantations: PlantationReportRow[],
    fertilizerRows: ReturnType<typeof groupDailyReportRows>,
    exportRows: ExportDispatch[],
  ): Promise<{ blob: Blob; fileName: string }> {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const document = new jsPDF({ orientation: report === 'fertilizer' ? 'portrait' : 'landscape' });
    const margin = 12;
    const { fromDate, toDate } = this.filters.getRawValue();
    const reportTitle = `${this.reportTitle(report)} Report`;
    const recordCount = report === 'plantation'
      ? plantations.length
      : report === 'fertilizer'
        ? fertilizerRows.length
        : exportRows.length;
    const period = fromDate || toDate
      ? `${this.formatDisplayDate(fromDate)} – ${this.formatDisplayDate(toDate)}`
      : 'All dates';
    const chunkLabel = this.chunkFilterLabel() || 'All';
    const metadata = `Farm: ${this.smartTitleCasePipe.transform(this.farmName)} | Period: ${period} | Chunk: ${chunkLabel} | Total Records: ${recordCount}`;
    const pageWidth = document.internal.pageSize.getWidth();
    const pageHeight = document.internal.pageSize.getHeight();
    const metadataLines = document.splitTextToSize(metadata, pageWidth - margin * 2);
    const bannerHeight = 24;
    const metadataHeight = Math.max(12, metadataLines.length * 4 + 5);
    const tableStartY = bannerHeight + metadataHeight + 6;

    const drawHeader = (): void => {
      document.setFillColor(27, 67, 50);
      document.rect(0, 0, pageWidth, bannerHeight, 'F');
      document.setTextColor(255, 255, 255);
      document.setFont('helvetica', 'bold');
      document.setFontSize(15);
      document.text('KhetiBadi', margin, 10);
      document.setFontSize(11);
      document.text(reportTitle, margin, 19);

      document.setFillColor(246, 250, 247);
      document.rect(0, bannerHeight, pageWidth, metadataHeight, 'F');
      document.setTextColor(55, 75, 63);
      document.setFont('helvetica', 'normal');
      document.setFontSize(8);
      document.text(metadataLines, margin, bannerHeight + 7);
    };

    let head: string[];
    let body: string[][];
    if (report === 'plantation') {
      head = ['#', 'Date', 'Chunk', 'Category', 'Plant / Crop', 'Count', 'Expected Yield'];
      body = plantations.map((plantation, index) => {
        const date = plantation.planted_date
          ? this.formatDisplayDate(plantation.planted_date)
          : 'Not recorded';
        const chunk = this.smartTitleCasePipe.transform(plantation.chunk_code, 'uppercase');
        const plant = this.smartTitleCasePipe.transform(plantation.plant_name);
        const category = plantation.plant_category
          ? this.smartTitleCasePipe.transform(plantation.plant_category)
          : '—';
        const yieldType = this.smartTitleCasePipe.transform(plantation.expected_yield_type);
        return [
          String(index + 1),
          date,
          chunk,
          category,
          plant,
          String(plantation.plant_count),
          `${yieldType}: ${this.formatQuantity(plantation.expected_yield_qty)} ${plantation.expected_yield_unit}`,
        ];
      });
    } else if (report === 'fertilizer') {
      head = ['#', 'Date', 'Chunk', 'Fertilizers Used', 'Recorded By'];
      body = fertilizerRows.map((row, index) => {
        const chunk = this.smartTitleCasePipe.transform(row.chunk_code, 'uppercase');
        const fertilizers = fertilizerNamesForPdf(
          row.fertilizers,
          (name) => this.smartTitleCasePipe.transform(name),
        );
        const enteredBy = row.entered_by
          .map((name) => this.smartTitleCasePipe.transform(name))
          .join(', ');
        return [String(index + 1), this.formatDisplayDate(row.entry_date), chunk, fertilizers, enteredBy];
      });
    } else {
      head = ['#', 'Date', 'Company', 'Items / Grades', 'Boxes', 'Weight (kg)', 'Total ₹', 'Received ₹', 'Status'];
      body = exportRows.map((dispatch, index) => [
        String(index + 1),
        this.formatDisplayDate(dispatch.dispatch_date),
        this.smartTitleCasePipe.transform(dispatch.company_name),
        dispatch.items
          .map((item) => `${this.smartTitleCasePipe.transform(item.crop_name)} - ${this.smartTitleCasePipe.transform(item.grade_name)}`)
          .join(', '),
        String(dispatch.total_boxes),
        this.formatQuantity(dispatch.total_weight_kg),
        this.formatQuantity(dispatch.total_amount),
        this.formatQuantity(dispatch.amount_received),
        this.smartTitleCasePipe.transform(dispatch.payment_status),
      ]);
    }

    autoTable(document, {
      theme: 'grid',
      head: [head],
      body,
      margin: { top: tableStartY, bottom: 17, left: margin, right: margin },
      styles: {
        font: 'helvetica',
        fontSize: 9.5,
        cellPadding: 3.5,
        overflow: 'linebreak',
        valign: 'middle',
        textColor: [34, 55, 43],
        lineColor: [220, 230, 223],
        lineWidth: 0.1,
      },
      headStyles: {
        fillColor: [45, 106, 79],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      alternateRowStyles: { fillColor: [246, 250, 247] },
      columnStyles: { 0: { halign: 'center', cellWidth: 8 } },
      willDrawPage: drawHeader,
    });

    const generatedAt = new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date());
    const totalPages = document.getNumberOfPages();
    for (let page = 1; page <= totalPages; page += 1) {
      document.setPage(page);
      document.setDrawColor(220, 230, 223);
      document.setLineWidth(0.2);
      document.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
      document.setFont('helvetica', 'normal');
      document.setFontSize(8);
      document.setTextColor(98, 117, 104);
      document.text(`Generated ${generatedAt}`, margin, pageHeight - 6);
      document.text(`Page ${page} of ${totalPages}`, pageWidth - margin, pageHeight - 6, { align: 'right' });
    }

    return {
      blob: document.output('blob'),
      fileName: this.reportFileName(report, fromDate, toDate),
    };
  }

  private async savePdfToDocuments(fileName: string, base64Data: string): Promise<string> {
    try {
      await Filesystem.writeFile({
        path: `KhetiBadi/${fileName}`,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      return `Documents/KhetiBadi/${fileName}`;
    } catch (documentsError) {
      try {
        await Filesystem.writeFile({
          path: `Download/${fileName}`,
          data: base64Data,
          directory: Directory.ExternalStorage,
          recursive: true,
        });
        return `Download/${fileName}`;
      } catch (fallbackError) {
        const documentsMessage = documentsError instanceof Error
          ? documentsError.message
          : String(documentsError);
        const fallbackMessage = fallbackError instanceof Error
          ? fallbackError.message
          : String(fallbackError);
        throw new Error(
          `Could not save the PDF. Documents error: ${documentsMessage}. Download fallback error: ${fallbackMessage}`,
        );
      }
    }
  }

  private downloadPdfInBrowser(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private reportFileName(report: ReportType, fromDate: string, toDate: string): string {
    const safeFarmName = this.farmName
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '') || 'KhetiBadi';
    const reportName = report === 'plantation'
      ? 'Plantation_Logs'
      : report === 'fertilizer'
        ? 'Fertilizer_Logs'
        : 'Export_Logs';
    const dateRange = fromDate || toDate
      ? `${fromDate || 'start'}_to_${toDate || 'end'}`
      : 'All_Dates';
    return `${safeFarmName}_${reportName}_${dateRange}.pdf`;
  }

  private applyCycleDates(cycle: ChunkCycle): void {
    this.filters.patchValue({
      fromDate: cycle.startDate,
      toDate: cycle.endDate,
    }, { emitEvent: false });
    this.appliedCycleId = cycle.id;
  }

  private toBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result !== 'string') {
          reject(new Error('Could not encode the PDF for saving.'));
          return;
        }
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.onerror = () => reject(reader.error ?? new Error('Could not read the exported PDF.'));
      reader.readAsDataURL(blob);
    });
  }
}