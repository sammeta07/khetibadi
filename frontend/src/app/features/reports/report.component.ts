import { CommonModule } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, signal, ViewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader.component';
import { Plot, ReportRow } from '../../shared/models/domain.models';
import { formatDateForDisplay, formatLocalDate, getMonthStartDate, getTodayDate } from '../../shared/utils/local-date.util';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { groupDailyReportRows, PlantationReportRow } from './report.models';
import { ReportService } from './report.service';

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
  private readonly authState = inject(AuthStateService);
  private readonly smartTitleCasePipe = new SmartTitleCasePipe();
  protected readonly activeFarm = this.authState.activeFarm;

  protected readonly filters = new FormGroup({
    fromDate: new FormControl(this.monthStart(), { nonNullable: true, validators: [Validators.required] }),
    toDate: new FormControl(this.today(), { nonNullable: true, validators: [Validators.required] }),
    chunkId: new FormControl('', { nonNullable: true }),
  });
  protected readonly plots = signal<Plot[]>([]);
  protected readonly rows = signal<ReportRow[]>([]);
  protected readonly groupedRows = computed(() => groupDailyReportRows(this.rows()));
  protected readonly plantations = signal<PlantationReportRow[]>([]);
  protected readonly loading = signal(false);
  protected readonly exporting = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly successMessage = signal('');
  protected readonly datePreset = signal<'week' | 'month' | 'year' | 'custom'>('month');
  @ViewChild('fromDateInput') private fromDateInput?: ElementRef<HTMLInputElement>;
  private plotsFarmId = '';
  private reportRequestId = 0;

  constructor() {
    effect(() => {
      const farm = this.authState.activeFarm();
      if (farm) {
        this.plots.set([]);
        this.plotsFarmId = '';
        this.rows.set([]);
        this.plantations.set([]);
        this.filters.controls.chunkId.reset('');
        void this.loadReport();
      }
    });
  }

  protected get farmName(): string {
    return this.authState.activeFarm()?.farm_name ?? '';
  }

  protected async loadReport(): Promise<void> {
    const { fromDate, toDate, chunkId } = this.filters.getRawValue();
    const requestedFarmId = this.authState.activeFarm()?.id ?? '';
    const requestId = ++this.reportRequestId;
    this.errorMessage.set('');
    this.successMessage.set('');
    if (!requestedFarmId || !fromDate || !toDate || fromDate > toDate) {
      this.errorMessage.set('Choose a valid date range.');
      return;
    }
    this.loading.set(true);
    try {
      if (this.plotsFarmId !== requestedFarmId) {
        const plots = await this.reportService.getFarmPlots(requestedFarmId);
        if (requestId !== this.reportRequestId) {
          return;
        }
        this.plots.set(plots);
        this.plotsFarmId = requestedFarmId;
      }
      const rows = await this.reportService.getFarmReport(
        requestedFarmId,
        fromDate,
        toDate,
        chunkId || null,
      );
      if (requestId !== this.reportRequestId) {
        return;
      }
      this.rows.set(rows.dailyEntries);
      this.plantations.set(rows.plantations);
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
    const today = new Date();
    const monday = new Date(today);
    const day = (today.getDay() + 6) % 7;
    monday.setDate(today.getDate() - day);
    this.filters.setValue({
      fromDate: this.formatDate(monday),
      toDate: this.today(),
      chunkId: this.filters.controls.chunkId.value,
    });
    this.datePreset.set('week');
    await this.loadReport();
  }

  protected async useThisMonth(): Promise<void> {
    this.filters.setValue({
      fromDate: this.monthStart(),
      toDate: this.today(),
      chunkId: this.filters.controls.chunkId.value,
    });
    this.datePreset.set('month');
    await this.loadReport();
  }

  protected async useThisYear(): Promise<void> {
    const today = new Date();
    this.filters.setValue({
      fromDate: this.formatDate(new Date(today.getFullYear(), 0, 1)),
      toDate: this.today(),
      chunkId: this.filters.controls.chunkId.value,
    });
    this.datePreset.set('year');
    await this.loadReport();
  }

  protected useCustomDates(): void {
    this.datePreset.set('custom');
    const input = this.fromDateInput?.nativeElement;
    input?.closest('.report-filters')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input?.focus();
  }

  protected selectCustomDates(): void {
    this.datePreset.set('custom');
  }

  protected formatDisplayDate(value: string | null | undefined): string {
    return formatDateForDisplay(value) ?? 'Select date';
  }

  protected formatQuantity(value: number): string {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  }

  protected async exportExcel(): Promise<void> {
    const rows = this.rows();
    const plantations = this.plantations();
    if (!rows.length && !plantations.length) {
      return;
    }
    this.exporting.set(true);
    this.errorMessage.set('');
    try {
      const XLSX = await import('xlsx');
      const fertilizerData = this.groupedRows().map((row) => ({
        Date: this.formatDisplayDate(row.entry_date),
        Chunk: this.smartTitleCasePipe.transform(row.chunk_code, 'uppercase'),
        'Fertilizers / quantities': this.formatFertilizerDetails(row.fertilizers),
        'Entered By': row.entered_by
          .map((name) => this.smartTitleCasePipe.transform(name))
          .join(', '),
      }));
      const plantationData = plantations.map((plantation) => ({
        Date: this.formatDisplayDate(plantation.planted_date) || 'Not recorded',
        Chunk: this.smartTitleCasePipe.transform(plantation.chunk_code, 'uppercase'),
        Plant: this.smartTitleCasePipe.transform(plantation.plant_name),
        Category: this.smartTitleCasePipe.transform(plantation.plant_category, 'uppercase'),
        Count: plantation.plant_count,
        'Expected output': plantation.expected_yield_type,
        'Expected quantity': plantation.expected_yield_qty,
        Unit: plantation.expected_yield_unit,
      }));
      const workbook = XLSX.utils.book_new();
      if (plantationData.length) {
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(plantationData), 'Plantations');
      }
      if (fertilizerData.length) {
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(fertilizerData), 'Fertilizers');
      }
      const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      await this.shareOrDownload(
        new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        'khetibadi-report.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      this.successMessage.set('Excel report is ready to share.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not export the Excel report.');
    } finally {
      this.exporting.set(false);
    }
  }

  protected async exportPdf(): Promise<void> {
    const rows = this.rows();
    const plantations = this.plantations();
    if (!rows.length && !plantations.length) {
      return;
    }
    this.exporting.set(true);
    this.errorMessage.set('');
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const document = new jsPDF({ orientation: 'landscape' });
      document.setFontSize(16);
      document.text(`${this.smartTitleCasePipe.transform(this.farmName)} - farm report`, 14, 16);
      if (plantations.length) {
        document.setFontSize(11);
        document.text('Plantation log', 14, 22);
        autoTable(document, {
          startY: 26,
          head: [['Date', 'Chunk', 'Plant', 'Category', 'Count', 'Expected output']],
          body: plantations.map((plantation) => [
            this.formatDisplayDate(plantation.planted_date) || 'Not recorded',
            this.smartTitleCasePipe.transform(plantation.chunk_code, 'uppercase'),
            this.smartTitleCasePipe.transform(plantation.plant_name),
            this.smartTitleCasePipe.transform(plantation.plant_category, 'uppercase'),
            String(plantation.plant_count),
            `${plantation.expected_yield_type}: ${plantation.expected_yield_qty} ${plantation.expected_yield_unit}`,
          ]),
          styles: { fontSize: 8, cellPadding: 2 },
          headStyles: { fillColor: [36, 85, 60] },
        });
      }
      if (rows.length) {
        if (plantations.length) {
          document.addPage();
        }
        document.setFontSize(plantations.length ? 16 : 11);
        document.text(
          `${this.smartTitleCasePipe.transform(this.farmName)} - fertilizer report`,
          14,
          plantations.length ? 16 : 22,
        );
        autoTable(document, {
          startY: plantations.length ? 23 : 27,
          head: [['Date', 'Chunk', 'Fertilizers / quantities', 'Entered By']],
          body: this.groupedRows().map((row) => [
            this.formatDisplayDate(row.entry_date),
            this.smartTitleCasePipe.transform(row.chunk_code, 'uppercase'),
            this.formatFertilizerDetails(row.fertilizers),
            row.entered_by
              .map((name) => this.smartTitleCasePipe.transform(name))
              .join(', '),
          ]),
          styles: { fontSize: 8, cellPadding: 2 },
          headStyles: { fillColor: [36, 85, 60] },
        });
      }
      await this.shareOrDownload(
        document.output('blob'),
        'khetibadi-report.pdf',
        'application/pdf',
      );
      this.successMessage.set('PDF report is ready to share.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not export the PDF report.');
    } finally {
      this.exporting.set(false);
    }
  }

  private async shareOrDownload(blob: Blob, fileName: string, mimeType: string): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      const saved = await Filesystem.writeFile({
        path: fileName,
        data: await this.toBase64(blob),
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({
        title: 'KhetiBadi farm report',
        text: `${this.farmName} fertilizer report`,
        url: saved.uri,
        dialogTitle: 'Share report',
      });
      return;
    }

    const file = new File([blob], fileName, { type: mimeType });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ title: 'KhetiBadi farm report', files: [file] });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  }

  private toBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result !== 'string') {
          reject(new Error('Could not encode the report for sharing.'));
          return;
        }
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.onerror = () => reject(reader.error ?? new Error('Could not read the exported report.'));
      reader.readAsDataURL(blob);
    });
  }

  private today(): string {
    return getTodayDate();
  }

  private monthStart(): string {
    return getMonthStartDate();
  }

  private formatDate(date: Date): string {
    return formatLocalDate(date);
  }

  private formatFertilizerDetails(
    fertilizers: Array<{ name: string; quantity: number; unit: string; isNoFertilizer: boolean }>,
  ): string {
    return fertilizers.map((fertilizer) => {
      if (fertilizer.isNoFertilizer) {
        return 'No Fertilizer';
      }
      const quantity = this.formatQuantity(fertilizer.quantity);
      return `${this.smartTitleCasePipe.transform(fertilizer.name)} · ${quantity} ${fertilizer.unit}`;
    }).join('; ');
  }
}
