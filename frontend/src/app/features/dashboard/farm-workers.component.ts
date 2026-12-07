import { CommonModule } from '@angular/common';
import { Component, Input, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NotificationService } from '../../core/notifications/notification.service';
import { DigitsOnlyDirective } from '../../shared/directives/digits-only.directive';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { getTodayDate } from '../../shared/utils/local-date.util';
import {
  FarmWorker,
  FarmWorkersService,
  WorkerAttendance,
  WorkerAttendanceStatus,
  WorkerCycleFilter,
  WorkerLedgerEntry,
  WorkerPaymentCycle,
  WorkerPaymentMode,
  WorkerPaymentType,
  WorkerRoleTag,
} from './farm-workers.service';

type WorkersSection = 'attendance' | 'ledger' | 'workers';

@Component({
  selector: 'app-farm-workers',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    DigitsOnlyDirective,
    NormalizeTextDirective,
    SmartTitleCasePipe,
  ],
  templateUrl: './farm-workers.component.html',
  styleUrl: './farm-workers.component.scss',
})
export class FarmWorkersComponent implements OnInit {
  private readonly workersService = inject(FarmWorkersService);
  private readonly notifications = inject(NotificationService);

  @Input({ required: true }) farmId = '';

  readonly section = signal<WorkersSection>('attendance');
  readonly ledgerFilter = signal<WorkerCycleFilter>('WEEKLY');
  readonly todayDate = getTodayDate();
  readonly selectedDate = signal(this.todayDate);
  readonly workers = signal<FarmWorker[]>([]);
  readonly attendance = signal<WorkerAttendance[]>([]);
  readonly ledger = signal<WorkerLedgerEntry[]>([]);
  readonly loading = signal(true);
  readonly attendanceLoading = signal(false);
  readonly markAllSaving = signal(false);
  readonly workerSaving = signal(false);
  readonly paymentSaving = signal(false);
  readonly attendanceSavingIds = signal<ReadonlySet<string>>(new Set());
  readonly activeSavingIds = signal<ReadonlySet<string>>(new Set());
  readonly errorMessage = signal('');
  readonly workerFormOpen = signal(false);
  readonly paymentFormOpen = signal(false);
  readonly editingWorker = signal<FarmWorker | null>(null);
  readonly selectedPaymentType = signal<WorkerPaymentType>('ADVANCE');

  readonly activeWorkers = computed(() => this.workers().filter((worker) => worker.isActive));
  readonly presentCount = computed(() => {
    const activeIds = new Set(this.activeWorkers().map((worker) => worker.id));
    return this.attendance().filter(
      (row) => activeIds.has(row.workerId) && row.date === this.todayDate && row.status !== 'ABSENT',
    ).length;
  });
  readonly todaysWage = computed(() =>
    this.attendance()
      .filter((row) => row.date === this.todayDate)
      .reduce((total, row) => total + row.wageEarned, 0),
  );
  readonly pendingDue = computed(() =>
    this.ledger().reduce((total, entry) => total + entry.due, 0),
  );
  readonly filteredLedger = computed(() => {
    const filter = this.ledgerFilter();
    return this.ledger().filter(
      (entry) => filter === 'ALL' || entry.paymentCycle === filter,
    );
  });

  readonly workerForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    paymentCycle: new FormControl<WorkerPaymentCycle>('WEEKLY', { nonNullable: true }),
    dailyWage: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0.01)],
    }),
    mobile: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(20)] }),
    roleTag: new FormControl<WorkerRoleTag | ''>('', { nonNullable: true }),
  });

  readonly paymentForm = new FormGroup({
    workerId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    amount: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0.01)],
    }),
    paymentMode: new FormControl<WorkerPaymentMode>('CASH', { nonNullable: true }),
    date: new FormControl(getTodayDate(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    note: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
  });

  ngOnInit(): void {
    void this.loadInitialData();
  }

  async loadInitialData(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set('');
    const date = this.selectedDate();
    try {
      const [workers, attendance, ledger] = await Promise.all([
        this.workersService.getFarmWorkers(this.farmId),
        this.workersService.getAttendance(this.farmId, date),
        this.workersService.getLedger(this.farmId, 'ALL'),
      ]);
      this.workers.set(workers);
      this.attendance.set(attendance);
      this.ledger.set(ledger);
    } catch (error) {
      this.errorMessage.set(this.errorText(error, 'Could not load farm workers.'));
    } finally {
      this.loading.set(false);
    }
  }

  attendanceFor(workerId: string): WorkerAttendance | undefined {
    return this.attendance().find(
      (row) => row.workerId === workerId && row.date === this.selectedDate(),
    );
  }

  async changeDate(event: Event): Promise<void> {
    const date = (event.target as HTMLInputElement).value;
    if (!date || date === this.selectedDate()) {
      return;
    }
    this.selectedDate.set(date);
    this.attendanceLoading.set(true);
    this.errorMessage.set('');
    try {
      const rows = await this.workersService.getAttendance(this.farmId, date);
      if (this.selectedDate() === date) {
        this.attendance.update((current) => [
          ...current.filter((row) => row.date !== date),
          ...rows,
        ]);
      }
    } catch (error) {
      this.errorMessage.set(this.errorText(error, 'Could not load attendance for this date.'));
    } finally {
      this.attendanceLoading.set(false);
    }
  }

  async setAttendance(worker: FarmWorker, status: WorkerAttendanceStatus): Promise<void> {
    if (this.attendanceSavingIds().has(worker.id)) {
      return;
    }
    const date = this.selectedDate();
    const previous = this.attendanceFor(worker.id);
    const optimistic: WorkerAttendance = {
      id: this.attendanceFor(worker.id)?.id ?? `optimistic-${worker.id}-${date}`,
      farmId: this.farmId,
      workerId: worker.id,
      date,
      status,
      wageEarned: status === 'PRESENT' ? worker.dailyWage : status === 'HALF_DAY' ? worker.dailyWage / 2 : 0,
      note: this.attendanceFor(worker.id)?.note ?? null,
    };
    this.attendance.update((rows) => [
      ...rows.filter((row) => !(row.workerId === worker.id && row.date === date)),
      optimistic,
    ]);
    this.addPending(this.attendanceSavingIds, worker.id);
    this.errorMessage.set('');
    try {
      const saved = await this.workersService.markAttendance(this.farmId, worker.id, date, status);
      if (this.selectedDate() === date) {
        this.attendance.update((rows) => [
          ...rows.filter((row) => !(row.workerId === worker.id && row.date === date)),
          saved,
        ]);
      }
      await this.refreshLedgerSafely();
    } catch (error) {
      this.attendance.update((rows) => [
        ...rows.filter((row) => !(row.workerId === worker.id && row.date === date)),
        ...(previous ? [previous] : []),
      ]);
      this.errorMessage.set(this.errorText(error, 'Could not save attendance.'));
    } finally {
      this.removePending(this.attendanceSavingIds, worker.id);
    }
  }

  async markAllPresent(): Promise<void> {
    if (this.markAllSaving()) {
      return;
    }
    const date = this.selectedDate();
    const active = this.activeWorkers();
    const previous = this.attendance();
    const presentRows = active.map((worker): WorkerAttendance => ({
      id: this.attendanceFor(worker.id)?.id ?? `optimistic-${worker.id}-${date}`,
      farmId: this.farmId,
      workerId: worker.id,
      date,
      status: 'PRESENT',
      wageEarned: worker.dailyWage,
      note: null,
    }));
    this.attendance.update((rows) => [
      ...rows.filter((row) => row.date !== date || !active.some((worker) => worker.id === row.workerId)),
      ...presentRows,
    ]);
    this.markAllSaving.set(true);
    this.errorMessage.set('');
    try {
      const savedRows = await this.workersService.markAllPresent(this.farmId, date);
      if (this.selectedDate() === date) {
        const activeIds = new Set(active.map((worker) => worker.id));
        this.attendance.update((rows) => [
          ...rows.filter((row) => row.date !== date || !activeIds.has(row.workerId)),
          ...savedRows,
        ]);
      }
      await this.refreshLedgerSafely();
    } catch (error) {
      this.attendance.set(previous);
      this.errorMessage.set(this.errorText(error, 'Could not mark all workers present.'));
    } finally {
      this.markAllSaving.set(false);
    }
  }

  openNewWorkerForm(): void {
    this.editingWorker.set(null);
    this.workerForm.reset({
      name: '',
      paymentCycle: 'WEEKLY',
      dailyWage: null,
      mobile: '',
      roleTag: '',
    });
    this.workerFormOpen.set(true);
  }

  openEditWorkerForm(worker: FarmWorker): void {
    this.editingWorker.set(worker);
    this.workerForm.reset({
      name: worker.name,
      paymentCycle: worker.paymentCycle,
      dailyWage: worker.dailyWage,
      mobile: worker.mobile ?? '',
      roleTag: worker.roleTag ?? '',
    });
    this.workerFormOpen.set(true);
  }

  closeWorkerForm(): void {
    if (!this.workerSaving()) {
      this.workerFormOpen.set(false);
      this.editingWorker.set(null);
    }
  }

  async saveWorker(): Promise<void> {
    if (this.workerForm.invalid || this.workerSaving()) {
      this.workerForm.markAllAsTouched();
      return;
    }
    const form = this.workerForm.getRawValue();
    const current = this.editingWorker();
    this.workerSaving.set(true);
    this.errorMessage.set('');
    try {
      const saved = await this.workersService.upsertWorker(this.farmId, {
        ...(current ? { id: current.id } : {}),
        name: form.name,
        mobile: form.mobile.trim() || null,
        roleTag: form.roleTag || null,
        paymentCycle: form.paymentCycle,
        dailyWage: Number(form.dailyWage),
      });
      this.workers.update((rows) => [
        ...rows.filter((worker) => worker.id !== saved.id),
        saved,
      ].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name)));
      this.workerFormOpen.set(false);
      this.editingWorker.set(null);
      await this.refreshLedger();
      this.notifications.success(current ? 'Worker details updated.' : 'Worker added.');
    } catch (error) {
      this.errorMessage.set(this.errorText(error, 'Could not save worker details.'));
    } finally {
      this.workerSaving.set(false);
    }
  }

  async toggleWorkerActive(worker: FarmWorker, event: Event): Promise<void> {
    if (this.activeSavingIds().has(worker.id)) {
      return;
    }
    const isActive = (event.target as HTMLInputElement).checked;
    const previous = worker.isActive;
    this.workers.update((rows) => rows.map((row) =>
      row.id === worker.id ? { ...row, isActive } : row,
    ));
    this.addPending(this.activeSavingIds, worker.id);
    this.errorMessage.set('');
    try {
      const saved = await this.workersService.setWorkerActive(this.farmId, worker.id, isActive);
      this.workers.update((rows) => rows.map((row) =>
        row.id === worker.id ? saved : row,
      ));
    } catch (error) {
      this.workers.update((rows) => rows.map((row) =>
        row.id === worker.id ? { ...row, isActive: previous } : row,
      ));
      this.errorMessage.set(this.errorText(error, 'Could not update worker status.'));
    } finally {
      this.removePending(this.activeSavingIds, worker.id);
    }
  }

  openPaymentForm(type: WorkerPaymentType, worker?: WorkerLedgerEntry, amount?: number): void {
    this.selectedPaymentType.set(type);
    this.paymentForm.reset({
      workerId: worker?.workerId ?? this.workers()[0]?.id ?? '',
      amount: amount ?? null,
      paymentMode: 'CASH',
      date: getTodayDate(),
      note: '',
    });
    this.paymentFormOpen.set(true);
  }

  closePaymentForm(): void {
    if (!this.paymentSaving()) {
      this.paymentFormOpen.set(false);
    }
  }

  async savePayment(): Promise<void> {
    if (this.paymentForm.invalid || this.paymentSaving()) {
      this.paymentForm.markAllAsTouched();
      return;
    }
    const form = this.paymentForm.getRawValue();
    const amount = Number(form.amount);
    this.paymentSaving.set(true);
    this.errorMessage.set('');
    try {
      await this.workersService.recordPayment(this.farmId, {
        workerId: form.workerId,
        date: form.date,
        amount,
        paymentType: this.selectedPaymentType(),
        paymentMode: form.paymentMode,
        note: form.note.trim() || null,
      });
      this.applyPaidAmount(form.workerId, amount);
      this.paymentFormOpen.set(false);
      this.notifications.success(this.selectedPaymentType() === 'ADVANCE' ? 'Advance recorded.' : 'Settlement recorded.');
    } catch (error) {
      this.errorMessage.set(this.errorText(error, 'Could not record worker payment.'));
    } finally {
      this.paymentSaving.set(false);
    }
  }

  async settleDue(entry: WorkerLedgerEntry): Promise<void> {
    if (entry.due <= 0 || this.paymentSaving()) {
      return;
    }
    this.paymentSaving.set(true);
    this.errorMessage.set('');
    try {
      await this.workersService.recordPayment(this.farmId, {
        workerId: entry.workerId,
        date: getTodayDate(),
        amount: entry.due,
        paymentType: 'SETTLEMENT',
        paymentMode: 'CASH',
        note: null,
      });
      this.applyPaidAmount(entry.workerId, entry.due);
      this.notifications.success('Due settled in cash.');
    } catch (error) {
      this.errorMessage.set(this.errorText(error, 'Could not settle worker due.'));
    } finally {
      this.paymentSaving.set(false);
    }
  }

  formatMoney(value: number): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);
  }

  private applyPaidAmount(workerId: string, amount: number): void {
    this.ledger.update((entries) => entries.map((entry) => {
      if (entry.workerId !== workerId) {
        return entry;
      }
      const paid = entry.paid + amount;
      return { ...entry, paid, due: Math.max(0, entry.earned - paid) };
    }));
  }

  private async refreshLedger(): Promise<void> {
    const latest = await this.workersService.getLedger(this.farmId, 'ALL');
    this.ledger.set(latest);
  }

  private async refreshLedgerSafely(): Promise<void> {
    try {
      await this.refreshLedger();
    } catch (error) {
      this.errorMessage.set(this.errorText(error, 'Attendance saved, but the worker ledger could not be refreshed.'));
    }
  }

  private addPending(target: typeof this.attendanceSavingIds, id: string): void {
    target.update((ids) => new Set(ids).add(id));
  }

  private removePending(target: typeof this.attendanceSavingIds, id: string): void {
    target.update((ids) => {
      const updated = new Set(ids);
      updated.delete(id);
      return updated;
    });
  }

  private errorText(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
  }
}
