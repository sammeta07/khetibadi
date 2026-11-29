import { CommonModule } from '@angular/common';
import { Component, effect, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { Plot, ReportRow } from '../../shared/models/domain.models';
import { formatLocalDate, getMonthStartDate, getTodayDate } from '../../shared/utils/local-date.util';
import { ReportService } from './report.service';

@Component({
  selector: 'app-report',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './report.component.html',
})
export class ReportComponent {
  private readonly reportService = inject(ReportService);
  private readonly authState = inject(AuthStateService);
  protected readonly activeFarm = this.authState.activeFarm;

  protected readonly filters = new FormGroup({
    fromDate: new FormControl(this.monthStart(), { nonNullable: true, validators: [Validators.required] }),
    toDate: new FormControl(this.today(), { nonNullable: true, validators: [Validators.required] }),
    plotId: new FormControl('', { nonNullable: true }),
  });
  protected plots: Plot[] = [];
  protected rows: ReportRow[] = [];
  protected loading = false;
  protected exporting = false;
  protected errorMessage = '';
  protected successMessage = '';
  private plotsFarmId = '';
  private reportRequestId = 0;

  constructor() {
    effect(() => {
      const farm = this.authState.activeFarm();
      if (farm) {
        this.plots = [];
        this.plotsFarmId = '';
        this.rows = [];
        this.filters.controls.plotId.reset('');
        void this.loadReport();
      }
    });
  }

  protected get farmName(): string {
    return this.authState.activeFarm()?.farm_name ?? '';
  }

  protected async loadReport(): Promise<void> {
    const { fromDate, toDate, plotId } = this.filters.getRawValue();
    const requestedFarmId = this.authState.activeFarm()?.id ?? '';
    const requestId = ++this.reportRequestId;
    this.errorMessage = '';
    this.successMessage = '';
    if (!requestedFarmId || !fromDate || !toDate || fromDate > toDate) {
      this.errorMessage = 'Choose a valid date range.';
      return;
    }
    this.loading = true;
    try {
      if (this.plotsFarmId !== requestedFarmId) {
        const plots = await this.reportService.getFarmPlots(requestedFarmId);
        if (requestId !== this.reportRequestId) {
          return;
        }
        this.plots = plots;
        this.plotsFarmId = requestedFarmId;
      }
      const rows = await this.reportService.getFarmReport(
        requestedFarmId,
        fromDate,
        toDate,
        plotId || null,
      );
      if (requestId !== this.reportRequestId) {
        return;
      }
      this.rows = rows;
    } catch (error) {
      if (requestId === this.reportRequestId) {
        this.errorMessage = error instanceof Error ? error.message : 'Could not load the report.';
      }
    } finally {
      if (requestId === this.reportRequestId) {
        this.loading = false;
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
      plotId: this.filters.controls.plotId.value,
    });
    await this.loadReport();
  }

  protected async useThisMonth(): Promise<void> {
    this.filters.setValue({
      fromDate: this.monthStart(),
      toDate: this.today(),
      plotId: this.filters.controls.plotId.value,
    });
    await this.loadReport();
  }

  protected async exportExcel(): Promise<void> {
    if (!this.rows.length) {
      return;
    }
    this.exporting = true;
    this.errorMessage = '';
    try {
      const XLSX = await import('xlsx');
      const data = this.rows.map((row) => ({
        Date: row.entry_date,
        Plot: row.plot_code,
        Fertilizer: row.fertilizer_name || 'No Fertilizer',
        Quantity: row.quantity,
        Unit: row.unit,
        'Entered By': row.entered_by,
        Notes: row.notes || '',
      }));
      const sheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, 'Farm report');
      const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      await this.shareOrDownload(
        new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        'khetibadi-report.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      this.successMessage = 'Excel report is ready to share.';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not export the Excel report.';
    } finally {
      this.exporting = false;
    }
  }

  protected async exportPdf(): Promise<void> {
    if (!this.rows.length) {
      return;
    }
    this.exporting = true;
    this.errorMessage = '';
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const document = new jsPDF({ orientation: 'landscape' });
      document.setFontSize(16);
      document.text(`${this.farmName} - fertilizer report`, 14, 16);
      autoTable(document, {
        startY: 23,
        head: [['Date', 'Plot', 'Fertilizer', 'Quantity', 'Unit', 'Entered By', 'Notes']],
        body: this.rows.map((row) => [
          row.entry_date,
          row.plot_code,
          row.fertilizer_name || 'No Fertilizer',
          String(row.quantity),
          row.unit,
          row.entered_by,
          row.notes || '',
        ]),
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [36, 85, 60] },
      });
      await this.shareOrDownload(
        document.output('blob'),
        'khetibadi-report.pdf',
        'application/pdf',
      );
      this.successMessage = 'PDF report is ready to share.';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not export the PDF report.';
    } finally {
      this.exporting = false;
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
