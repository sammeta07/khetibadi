import { CommonModule } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, signal, ViewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader.component';
import { Plot, ReportRow } from '../../shared/models/domain.models';
import { formatDateForDisplay, formatLocalDate, getMonthStartDate, getTodayDate } from '../../shared/utils/local-date.util';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import {
  groupDailyReportRows,
  groupFertilizerLogsByDate,
  PlantationReportRow,
} from './report.models';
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
  private readonly notifications = inject(NotificationService);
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
  protected readonly fertilizerLogGroups = computed(() => groupFertilizerLogsByDate(this.groupedRows()));
  protected readonly plantations = signal<PlantationReportRow[]>([]);
  protected readonly loading = signal(false);
  protected readonly exporting = signal(false);
  protected readonly errorMessage = signal('');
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
      const document = new jsPDF({ orientation: 'portrait' });
      const margin = 12;
      if (plantations.length) {
        document.setFontSize(15);
        document.text(`${this.smartTitleCasePipe.transform(this.farmName)} - farm report`, margin, 16);
        document.setFontSize(11);
        document.text('Plantation log', margin, 23);
        autoTable(document, {
          startY: 27,
          margin: { left: margin, right: margin },
          head: [['Date / chunk', 'Plantation details']],
          body: plantations.map((plantation) => {
            const date = plantation.planted_date
              ? this.formatDisplayDate(plantation.planted_date)
              : 'Not recorded';
            const chunk = this.smartTitleCasePipe.transform(plantation.chunk_code, 'uppercase');
            const plant = this.smartTitleCasePipe.transform(plantation.plant_name);
            const category = this.smartTitleCasePipe.transform(plantation.plant_category, 'uppercase');
            const yieldType = this.smartTitleCasePipe.transform(plantation.expected_yield_type).toLowerCase();
            return [
              `${date}\nChunk ${chunk}`,
              `${plant} (${category})\n${plantation.plant_count} plants\nExpected ${yieldType}: ${this.formatQuantity(plantation.expected_yield_qty)} ${plantation.expected_yield_unit}`,
            ];
          }),
          styles: { fontSize: 10, cellPadding: 3, overflow: 'linebreak', valign: 'middle' },
          columnStyles: { 0: { cellWidth: 46 } },
          headStyles: { fillColor: [36, 85, 60], fontSize: 10 },
        });
      }
      if (rows.length) {
        if (plantations.length) {
          document.addPage();
        }
        document.setFontSize(15);
        document.text(`${this.smartTitleCasePipe.transform(this.farmName)} - farm report`, margin, 16);
        document.setFontSize(11);
        document.text('Fertilizer log', margin, 23);
        autoTable(document, {
          startY: 27,
          margin: { left: margin, right: margin },
          head: [['Date / chunk', 'Fertilizers and entered by']],
          body: this.groupedRows().map((row) => {
            const chunk = this.smartTitleCasePipe.transform(row.chunk_code, 'uppercase');
            const fertilizers = row.fertilizers.map((fertilizer) => {
              if (fertilizer.isNoFertilizer) {
                return 'No Fertilizer';
              }
              const name = this.smartTitleCasePipe.transform(fertilizer.name);
              return `${name} · ${this.formatQuantity(fertilizer.quantity)} ${fertilizer.unit}`;
            });
            const enteredBy = row.entered_by
              .map((name) => this.smartTitleCasePipe.transform(name))
              .join(', ');
            return [
              `${this.formatDisplayDate(row.entry_date)}\nChunk ${chunk}`,
              `${fertilizers.join('\n')}\nBy ${enteredBy}`,
            ];
          }),
          styles: { fontSize: 10, cellPadding: 3, overflow: 'linebreak', valign: 'middle' },
          columnStyles: { 0: { cellWidth: 46 } },
          headStyles: { fillColor: [36, 85, 60], fontSize: 10 },
        });
      }
      await this.shareOrDownload(
        document.output('blob'),
        'khetibadi-report.pdf',
        'application/pdf',
      );
      this.notifications.success('PDF report is ready to share.');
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

}
