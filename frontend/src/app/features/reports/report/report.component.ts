import { CommonModule } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, signal, untracked, ViewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { SkeletonLoaderComponent } from '../../../shared/components/skeleton-loader/skeleton-loader.component';
import { Plot } from '../../../shared/models/chunk.models';
import { ReportRow } from '../../../shared/models/report.models';
import { formatDateForDisplay, formatLocalDate } from '../../../shared/utils/local-date.util';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';
import { RouterLink } from '@angular/router';
import { ExportDispatch, ExportDispatchService } from '../../dashboard/export-dispatch/export-dispatch.service';
import { GodownMovement, GodownService, GodownStock } from '../../farm-workspace/godown/godown.service';
import {
  fertilizerNamesForPdf,
  groupDailyReportRows,
  PlantationReportRow,
} from './report.models';
import { ReportService } from './report.service';

type ReportType = 'plantation' | 'fertilizer' | 'exports';
type ReportAction = `${'download' | 'share'}-${ReportType}`;
type ChunkDropdownPosition = { top: number; left: number; width: number; maxHeight: number };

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

interface ChunkInputCostRow {
  key: string;
  chunkName: string;
  itemName: string;
  quantity: number;
  unit: string;
  totalCost: number;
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
    RouterLink,
  ],
  templateUrl: './report.component.html',
  styleUrl: './report.component.scss',
})
export class ReportComponent {
  private readonly reportService = inject(ReportService);
  private readonly exportDispatchService = inject(ExportDispatchService);
  private readonly godownService = inject(GodownService);
  private readonly route = inject(ActivatedRoute);
  private readonly authState = inject(AuthStateService);
  private readonly notifications = inject(NotificationService);
  private readonly smartTitleCasePipe = new SmartTitleCasePipe();
  protected readonly activeFarm = this.authState.activeFarm;

  protected readonly filters = new FormGroup({
    fromDate: new FormControl(
      { value: '', disabled: true },
      { nonNullable: true, validators: [Validators.required] },
    ),
    toDate: new FormControl(
      { value: '', disabled: true },
      { nonNullable: true, validators: [Validators.required] },
    ),
    chunkId: new FormControl('', { nonNullable: true }),
  });
  protected readonly chunkDropdownOpen = signal(false);
  protected readonly chunkDropdownPosition = signal<ChunkDropdownPosition | null>(null);
  protected readonly plots = signal<Plot[]>([]);
  protected readonly rows = signal<ReportRow[]>([]);
  protected readonly groupedRows = computed(() => groupDailyReportRows(this.rows()));
  protected readonly plantations = signal<PlantationReportRow[]>([]);
  protected readonly plantationLogs = computed(() => this.plantations());
  protected readonly fertilizerLogs = computed(() => this.rows());
  protected readonly dispatches = signal<ExportDispatch[]>([]);
  protected readonly godownStocks = signal<GodownStock[]>([]);
  protected readonly godownMovements = signal<GodownMovement[]>([]);
  private readonly reversedInputMovementKeys = computed(() => new Set(
    this.godownMovements()
      .filter((movement) =>
        movement.movementType === 'ADJUSTMENT' &&
        movement.notes === 'Reversal: daily entry deleted',
      )
      .map((movement) => this.inputMovementKey(movement)),
  ));
  private readonly reportFilterRevision = signal(0);
  protected readonly filteredGodownMovements = computed(() => {
    this.reportFilterRevision();
    const { fromDate, toDate, chunkId } = this.filters.getRawValue();
    return this.godownMovements().filter((movement) =>
      movement.movementDate >= fromDate &&
      movement.movementDate <= toDate &&
      (!chunkId || movement.chunkId === chunkId),
    );
  });
  protected readonly godownStockValue = computed(() =>
    this.godownStocks().reduce((total, item) => total + item.stockValue, 0),
  );
  protected readonly totalInputCost = computed(() =>
    this.filteredGodownMovements()
      .filter((movement) =>
        movement.movementType === 'OUT' &&
        ['DAILY_ENTRY', 'PLANTATION'].includes(movement.referenceType) &&
        !this.reversedInputMovementKeys().has(this.inputMovementKey(movement)),
      )
      .reduce((total, movement) => total + movement.quantity * movement.unitCost, 0),
  );
  protected readonly harvestDispatchOutput = computed(() => {
    const dispatches = this.exportLogs();
    return {
      boxes: dispatches.reduce((total, dispatch) => total + dispatch.total_boxes, 0),
      amount: dispatches.reduce((total, dispatch) => total + dispatch.total_amount, 0),
    };
  });
  protected readonly chunkInputCostBreakdown = computed<ChunkInputCostRow[]>(() => {
    const grouped = new Map<string, ChunkInputCostRow>();
    for (const movement of this.filteredGodownMovements()) {
      if (movement.movementType !== 'OUT' ||
          !['DAILY_ENTRY', 'PLANTATION'].includes(movement.referenceType) ||
          this.reversedInputMovementKeys().has(this.inputMovementKey(movement))) continue;
      const chunk = this.plots().find((plot) => plot.id === movement.chunkId);
      const chunkName = chunk?.plot_code ?? 'Farm-wide';
      const key = `${movement.chunkId ?? 'farm'}:${movement.itemId}`;
      const row = grouped.get(key) ?? {
        key,
        chunkName,
        itemName: movement.itemName,
        quantity: 0,
        unit: movement.unit,
        totalCost: 0,
      };
      row.quantity += movement.quantity;
      row.totalCost += movement.quantity * movement.unitCost;
      grouped.set(key, row);
    }
    return [...grouped.values()].sort((left, right) =>
      left.chunkName.localeCompare(right.chunkName) || left.itemName.localeCompare(right.itemName),
    );
  });
  protected readonly exportLogs = computed(() => {
    const { fromDate, toDate } = this.filters.getRawValue();
    return this.dispatches()
      .filter((dispatch) => dispatch.dispatch_date >= fromDate && dispatch.dispatch_date <= toDate)
      .sort((a, b) => b.dispatch_date.localeCompare(a.dispatch_date));
  });
  protected readonly exportCompanyGroups = computed<ExportCompanyGroup[]>(() => {
    const groups = new Map<string, ExportCompanyGroup>();
    for (const dispatch of this.exportLogs()) {
      const companyName = dispatch.company_name.trim();
      const key = companyName.toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          companyName,
          location: dispatch.location.trim(),
          totalBoxes: 0,
          totalWeightKg: 0,
          totalAmount: 0,
          totalReceived: 0,
          totalDue: 0,
          dispatches: [],
        };
        groups.set(key, group);
      }

      if (!group.location && dispatch.location.trim()) {
        group.location = dispatch.location.trim();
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
  protected readonly datePreset = signal<'week' | 'month' | 'year' | 'custom'>('month');
  protected readonly activeReport = signal<ReportType | null>(null);
  @ViewChild('fromDateInput') private fromDateInput?: ElementRef<HTMLInputElement>;
  private plotsFarmId = '';
  private reportRequestId = 0;
  private observedFarmId: string | null = null;
  private routeChunkId = '';

  constructor() {
    this.setPresetDateRange('month');
    this.route.queryParamMap.subscribe((params) => {
      this.routeChunkId = params.get('chunkId') ?? '';
      if (this.filters.controls.chunkId.value !== this.routeChunkId) {
        this.filters.controls.chunkId.setValue(this.routeChunkId);
      }
    });
    this.filters.valueChanges.subscribe(() => {
      this.reportFilterRevision.update((revision) => revision + 1);
      void this.loadReport();
    });
    effect(() => {
      const farmId = this.authState.activeFarm()?.id ?? null;
      if (farmId === this.observedFarmId) {
        return;
      }
      this.observedFarmId = farmId;
      if (farmId) {
        untracked(() => {
          this.plots.set([]);
          this.plotsFarmId = '';
          this.rows.set([]);
          this.plantations.set([]);
          this.dispatches.set([]);
          this.godownStocks.set([]);
          this.godownMovements.set([]);
          this.filters.controls.chunkId.reset(this.routeChunkId, { emitEvent: false });
          void this.loadReport();
        });
      }
    });
  }

  protected get farmName(): string {
    return this.authState.activeFarm()?.farm_name ?? '';
  }

  protected selectedChunkLabel(): string {
    const chunkId = this.filters.controls.chunkId.value;
    if (!chunkId) {
      return 'All chunks';
    }
    return this.plots().find((plot) => plot.id === chunkId)?.plot_code.toUpperCase() ?? 'All chunks';
  }

  protected toggleChunkDropdown(event: Event): void {
    if (this.chunkDropdownOpen()) {
      this.closeChunkDropdown();
      return;
    }

    const trigger = event.currentTarget as HTMLElement;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 12;
    const desiredHeight = Math.min((this.plots().length + 1) * 56 + 8, window.innerHeight * 0.55, 360);
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const opensAbove = spaceBelow < Math.min(desiredHeight, 180) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(96, Math.min(desiredHeight, opensAbove ? spaceAbove : spaceBelow));
    const width = Math.min(Math.max(rect.width, 200), window.innerWidth - viewportPadding * 2);
    const left = Math.min(
      Math.max(viewportPadding, rect.left + (rect.width - width) / 2),
      window.innerWidth - width - viewportPadding,
    );
    const top = opensAbove
      ? Math.max(viewportPadding, rect.top - maxHeight - 4)
      : Math.min(rect.bottom + 4, window.innerHeight - maxHeight - viewportPadding);

    this.chunkDropdownPosition.set({ top, left, width, maxHeight });
    this.chunkDropdownOpen.set(true);
  }

  protected closeChunkDropdown(): void {
    this.chunkDropdownOpen.set(false);
    this.chunkDropdownPosition.set(null);
  }

  protected selectChunk(chunkId: string): void {
    const control = this.filters.controls.chunkId;
    control.setValue(chunkId);
    control.markAsDirty();
    control.markAsTouched();
    this.closeChunkDropdown();
  }

  private inputMovementKey(movement: GodownMovement): string {
    return `${movement.referenceId ?? ''}:${movement.itemId}:${movement.chunkId ?? ''}:${movement.quantity}`;
  }

  protected async loadReport(): Promise<void> {
    const { fromDate, toDate, chunkId } = this.filters.getRawValue();
    const requestedFarmId = this.authState.activeFarm()?.id ?? '';
    const requestId = ++this.reportRequestId;
    this.errorMessage.set('');
    if (!requestedFarmId || !fromDate || !toDate || fromDate > toDate) {
      this.rows.set([]);
      this.plantations.set([]);
      this.dispatches.set([]);
      this.loading.set(false);
      this.errorMessage.set('Choose a valid date range.');
      return;
    }
    this.rows.set([]);
    this.plantations.set([]);
    this.loading.set(true);
    try {
      if (this.plotsFarmId !== requestedFarmId) {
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
        this.plotsFarmId = requestedFarmId;
      }
      const [rows, dispatches, inventory] = await Promise.all([
        this.reportService.getFarmReport(
          requestedFarmId,
          fromDate,
          toDate,
          chunkId || null,
          (fresh) => {
            if (requestId === this.reportRequestId) {
              this.rows.set(fresh.dailyEntries);
              this.plantations.set(fresh.plantations);
            }
          },
        ),
        this.exportDispatchService.getExportDispatches(requestedFarmId),
        this.godownService.getInventoryReport(requestedFarmId),
      ]);
      if (requestId !== this.reportRequestId) {
        return;
      }
      this.rows.set(rows.dailyEntries);
      this.plantations.set(rows.plantations);
      this.dispatches.set(dispatches);
      this.godownStocks.set(inventory.stocks);
      this.godownMovements.set(inventory.movements);
    } catch (error) {
      if (requestId === this.reportRequestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load the report.');
      }
    } finally {
      if (requestId === this.reportRequestId) {
        this.loading.set(false);
      }
    }
  }

  protected async useThisWeek(): Promise<void> {
    this.setPresetDateRange('week');
    await this.loadReport();
  }

  protected async useThisMonth(): Promise<void> {
    this.setPresetDateRange('month');
    await this.loadReport();
  }

  protected async useThisYear(): Promise<void> {
    this.setPresetDateRange('year');
    await this.loadReport();
  }

  protected useCustomDates(): void {
    this.setDatePreset('custom');
    const input = this.fromDateInput?.nativeElement;
    input?.closest('.report-filter-fields')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => input?.focus(), 0);
    void this.loadReport();
  }

  protected formatDisplayDate(value: string | null | undefined): string {
    return formatDateForDisplay(value) ?? 'Select date';
  }

  protected formatQuantity(value: number): string {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  }

  protected formatMoney(value: number): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(value);
  }

  protected chunkNameFor(chunkId: string): string {
    return this.plots().find((plot) => plot.id === chunkId)?.plot_code ?? 'Chunk';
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
    return `${this.smartTitleCasePipe.transform(this.farmName)} • ${this.chunkFilterLabel()}`;
  }

  protected reportViewerDateRange(): string {
    const { fromDate, toDate } = this.filters.getRawValue();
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
    if (!chunkId) {
      return 'All chunks';
    }
    const chunk = this.plots().find((plot) => plot.id === chunkId);
    return chunk
      ? this.smartTitleCasePipe.transform(chunk.plot_code, 'uppercase')
      : `Chunk ${chunkId}`;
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
    const period = `${this.formatDisplayDate(fromDate)} – ${this.formatDisplayDate(toDate)}`;
    const metadata = `Farm: ${this.smartTitleCasePipe.transform(this.farmName)} | Period: ${period} | Chunk: ${this.chunkFilterLabel()} | Total Records: ${recordCount}`;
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

    const generatedAt = new Intl.DateTimeFormat(undefined, {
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
    return `${safeFarmName}_${reportName}_${fromDate}_to_${toDate}.pdf`;
  }

  private setDatePreset(preset: 'week' | 'month' | 'year' | 'custom'): void {
    this.datePreset.set(preset);
    const options = { emitEvent: false };
    if (preset === 'custom') {
      this.filters.controls.fromDate.enable(options);
      this.filters.controls.toDate.enable(options);
      return;
    }
    this.filters.controls.fromDate.disable(options);
    this.filters.controls.toDate.disable(options);
  }

  private setPresetDateRange(preset: 'week' | 'month' | 'year'): void {
    const today = new Date();
    const toDate = this.formatDate(today);
    let fromDate: string;
    if (preset === 'week') {
      const monday = new Date(today);
      const day = (today.getDay() + 6) % 7;
      monday.setDate(today.getDate() - day);
      fromDate = this.formatDate(monday);
    } else if (preset === 'month') {
      fromDate = this.formatDate(new Date(today.getFullYear(), today.getMonth(), 1));
    } else {
      fromDate = this.formatDate(new Date(today.getFullYear(), 0, 1));
    }

    this.setDatePreset(preset);
    this.filters.setValue({
      fromDate,
      toDate,
      chunkId: this.filters.controls.chunkId.value,
    }, { emitEvent: false });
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

  private formatDate(date: Date): string {
    return formatLocalDate(date);
  }

}
