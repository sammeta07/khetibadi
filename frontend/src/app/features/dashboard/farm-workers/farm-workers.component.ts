import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges, SimpleChanges, computed, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NotificationService } from '../../../core/notifications/notification.service';
import { DigitsOnlyDirective } from '../../../shared/directives/digits-only.directive';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';
import { getTodayDate } from '../../../shared/utils/local-date.util';
import type {
  AttendanceRegisterDay,
  WorkerMonthlySummary,
  WorkerRoleDropdownPosition,
  WorkersSection,
} from './farm-workers.models';
import { FarmWorkersService } from './farm-workers.service';
import type {
  FarmWorker,
  WorkerAttendance,
  WorkerAttendanceRecord,
  WorkerAttendanceStatus,
  WorkerCycleFilter,
  WorkerLedgerEntry,
  WorkerPaymentCycle,
  WorkerPaymentMode,
  WorkerPaymentType,
  WorkerRoleTag,
} from './farm-workers.service';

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
export class FarmWorkersComponent implements OnChanges {
  private readonly workersService = inject(FarmWorkersService);
  private readonly notifications = inject(NotificationService);

  @Input({ required: true }) farmId = '';
  // eslint-disable-next-line @angular-eslint/no-input-rename
  @Input({ alias: 'readonly' }) readOnly = false;

  readonly initialSection = input<WorkersSection>('attendance');
  readonly showSectionNav = input(true);
  readonly section = signal<WorkersSection>('attendance');
  readonly ledgerFilter = signal<WorkerCycleFilter>('WEEKLY');
  readonly monthlyNameSortDirection = signal<'asc' | 'desc'>('asc');
  readonly todayDate = getTodayDate();
  readonly selectedDate = signal(this.todayDate);
  readonly selectedMonth = signal(this.todayDate.slice(0, 7));
  readonly workers = signal<FarmWorker[]>([]);
  readonly attendance = signal<WorkerAttendance[]>([]);
  readonly attendanceRateDrafts = signal<Record<string, string>>({});
  readonly attendanceRateOverrides = signal<Record<string, string>>({});
  readonly editingAttendanceRateIds = signal<ReadonlySet<string>>(new Set());
  readonly monthAttendance = signal<WorkerAttendanceRecord[]>([]);
  readonly loadedAttendanceMonth = signal('');
  readonly ledger = signal<WorkerLedgerEntry[]>([]);
  readonly loading = signal(true);
  readonly attendanceLoading = signal(false);
  readonly monthAttendanceLoading = signal(false);
  readonly markAllSaving = signal(false);
  readonly workerSaving = signal(false);
  readonly paymentSaving = signal(false);
  readonly attendanceSavingIds = signal<ReadonlySet<string>>(new Set());
  readonly activeSavingIds = signal<ReadonlySet<string>>(new Set());
  readonly errorMessage = signal('');
  readonly workerFormOpen = signal(false);
  readonly paymentFormOpen = signal(false);
  readonly registerGridOpen = signal(false);
  readonly monthlyPaymentConfirmOpen = signal(false);
  readonly editingWorker = signal<FarmWorker | null>(null);
  readonly selectedPaymentType = signal<WorkerPaymentType>('ADVANCE');
  readonly workerRoleTagOptions: WorkerRoleTag[] = ['General', 'Harvesting', 'Spraying', 'Plucking'];
  readonly workerRoleDropdownOpen = signal(false);
  readonly workerRoleDropdownPosition = signal<WorkerRoleDropdownPosition | null>(null);
  private initialDataRequestId = 0;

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
  readonly registerDays = computed<AttendanceRegisterDay[]>(() => {
    const [year, month] = this.selectedMonth().split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return Array.from({ length: daysInMonth }, (_, index) => {
      const dayNumber = index + 1;
      const date = `${this.selectedMonth()}-${String(dayNumber).padStart(2, '0')}`;
      const dateValue = new Date(Date.UTC(year, month - 1, dayNumber));
      return {
        date,
        number: String(dayNumber).padStart(2, '0'),
        name: new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(dateValue),
        dayOfWeek: (dateValue.getUTCDay() + 6) % 7,
      };
    });
  });
  readonly registerAttendanceByWorker = computed(() => {
    const byWorker = new Map<string, Map<string, WorkerAttendanceRecord>>();
    for (const row of this.monthAttendance()) {
      let byDate = byWorker.get(row.workerId);
      if (!byDate) {
        byDate = new Map<string, WorkerAttendanceRecord>();
        byWorker.set(row.workerId, byDate);
      }
      byDate.set(row.date, row);
    }
    return byWorker;
  });
  readonly monthlyWorkerSummaries = computed<WorkerMonthlySummary[]>(() => {
    const recordsByWorker = this.registerAttendanceByWorker();
    return this.workers().map((worker) => {
      const records = recordsByWorker.get(worker.id)?.values() ?? [];
      let daysWorked = 0;
      let payout = 0;
      for (const record of records) {
        if (record.status === 'PRESENT') daysWorked += 1;
        else if (record.status === 'HALF_DAY') daysWorked += 0.5;
        payout += record.wageEarned;
      }
      const ledger = this.ledger().find((entry) => entry.workerId === worker.id);
      return {
        worker,
        daysWorked,
        payout,
        status: ledger?.due === 0 ? 'Paid' : 'Pending',
      };
    });
  });
  readonly sortedMonthlyWorkerSummaries = computed(() => {
    const direction = this.monthlyNameSortDirection() === 'asc' ? 1 : -1;
    return [...this.monthlyWorkerSummaries()].sort(
      (first, second) =>
        direction * first.worker.name.localeCompare(second.worker.name, undefined, { sensitivity: 'base' }),
    );
  });
  readonly monthlyTotalDays = computed(() =>
    this.monthlyWorkerSummaries().reduce((total, worker) => total + worker.daysWorked, 0),
  );
  readonly monthlyTotalPayout = computed(() =>
    this.monthlyWorkerSummaries().reduce((total, worker) => total + worker.payout, 0),
  );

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
    roleTag: new FormControl<WorkerRoleTag>('General', { nonNullable: true }),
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

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['initialSection']) {
      this.section.set(this.initialSection());
    }
    const farmChanged = Boolean(changes['farmId'] && this.farmId);
    if (farmChanged) {
      void this.loadInitialData();
    }
    if ((changes['initialSection'] || farmChanged) && this.section() === 'register' && this.farmId) {
      void this.loadAttendanceMonth();
    }
  }

  openRegister(): void {
    this.section.set('register');
    void this.loadAttendanceMonth();
  }

  async loadAttendanceMonth(): Promise<void> {
    const farmId = this.farmId;
    const month = this.selectedMonth();
    if (!farmId || this.loadedAttendanceMonth() === month || this.monthAttendanceLoading()) {
      return;
    }
    this.monthAttendanceLoading.set(true);
    this.errorMessage.set('');
    try {
      const rows = await this.workersService.getAttendanceMonth(farmId, month);
      if (this.farmId !== farmId || this.selectedMonth() !== month) {
        return;
      }
      this.monthAttendance.set(rows);
      this.loadedAttendanceMonth.set(month);
      if (month === this.todayDate.slice(0, 7)) {
        this.attendance.update((current) => [
          ...current.filter((row) => !row.date.startsWith(`${month}-`)),
          ...rows.map((row) => this.toWorkerAttendance(row)),
        ]);
      }
    } catch (error) {
      if (this.farmId === farmId && this.selectedMonth() === month) {
        this.errorMessage.set(this.errorText(error, 'Could not load the monthly attendance register.'));
      }
    } finally {
      if (this.farmId === farmId && this.selectedMonth() === month) {
        this.monthAttendanceLoading.set(false);
      }
    }
  }

  changeAttendanceMonth(offset: -1 | 1): void {
    if (this.monthAttendanceLoading()) {
      return;
    }
    const [year, month] = this.selectedMonth().split('-').map(Number);
    const nextMonth = new Date(Date.UTC(year, month - 1 + offset, 1));
    const monthValue = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}`;
    if (monthValue > this.todayDate.slice(0, 7)) {
      return;
    }
    this.selectedMonth.set(monthValue);
    this.monthAttendance.set([]);
    this.loadedAttendanceMonth.set('');
    void this.loadAttendanceMonth();
  }

  attendanceMonthLabel(): string {
    const [year, month] = this.selectedMonth().split('-').map(Number);
    return new Intl.DateTimeFormat('en', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, month - 1, 1)));
  }

  nextAttendanceMonthDisabled(): boolean {
    return this.monthAttendanceLoading() || this.selectedMonth() >= this.todayDate.slice(0, 7);
  }

  openRegisterGrid(): void {
    if (this.monthAttendanceLoading()) {
      return;
    }
    const currentMonth = this.todayDate.slice(0, 7);
    if (this.selectedMonth() !== currentMonth) {
      this.selectedMonth.set(currentMonth);
      this.monthAttendance.set([]);
      this.loadedAttendanceMonth.set('');
    }
    this.registerGridOpen.set(true);
    void this.loadAttendanceMonth();
    requestAnimationFrame(() => {
      document
        .getElementById(`attendance-register-day-${this.todayDate}`)
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    });
  }

  monthlyPaymentCount(): number {
    return this.ledger().filter((entry) => entry.paymentCycle === 'MONTHLY' && entry.due > 0).length;
  }

  monthlyPaymentTotal(): number {
    return this.ledger()
      .filter((entry) => entry.paymentCycle === 'MONTHLY' && entry.due > 0)
      .reduce((total, entry) => total + entry.due, 0);
  }

  async processMonthlyPayments(): Promise<void> {
    if (this.readOnly || this.paymentSaving()) {
      return;
    }
    const farmId = this.farmId;
    const pending = this.ledger().filter((entry) =>
      entry.paymentCycle === 'MONTHLY' && entry.due > 0,
    );
    if (!pending.length) {
      this.monthlyPaymentConfirmOpen.set(false);
      return;
    }
    this.paymentSaving.set(true);
    this.errorMessage.set('');
    let processed = 0;
    try {
      for (const entry of pending) {
        await this.workersService.recordPayment(farmId, {
          workerId: entry.workerId,
          date: this.todayDate,
          amount: entry.due,
          paymentType: 'SETTLEMENT',
          paymentMode: 'CASH',
          note: `Monthly payment for ${this.attendanceMonthLabel()}`,
        });
        if (this.farmId === farmId) {
          this.applyPaidAmount(entry.workerId, entry.due);
        }
        processed += 1;
      }
      if (this.farmId === farmId) {
        this.monthlyPaymentConfirmOpen.set(false);
        await this.refreshLedgerSafely(farmId);
      }
      this.notifications.success(`Monthly payments recorded for ${processed} workers.`);
    } catch (error) {
      if (this.farmId === farmId) {
        this.errorMessage.set(this.errorText(
          error,
          `Recorded payments for ${processed} of ${pending.length} workers. Retry the remaining balances.`,
        ));
      }
    } finally {
      this.paymentSaving.set(false);
    }
  }

  isRegisterDateFuture(date: string): boolean {
    return date > this.todayDate;
  }

  registerAttendanceFor(workerId: string, date: string): WorkerAttendanceRecord | undefined {
    return this.registerAttendanceByWorker().get(workerId)?.get(date);
  }

  toggleMonthlyNameSort(): void {
    this.monthlyNameSortDirection.update((direction) => direction === 'asc' ? 'desc' : 'asc');
  }

  registerMonthSummary(workerId: string): string {
    const counts = this.registerMonthBreakdown(workerId);
    return `${counts.present}P • ${counts.halfDay}H • ${counts.absent}A`;
  }

  registerMonthBreakdown(workerId: string): { present: number; halfDay: number; absent: number } {
    const records = this.registerAttendanceByWorker().get(workerId)?.values() ?? [];
    let present = 0;
    let halfDay = 0;
    let absent = 0;
    for (const row of records) {
      if (row.status === 'PRESENT') present += 1;
      else if (row.status === 'HALF_DAY') halfDay += 1;
      else absent += 1;
    }
    return { present, halfDay, absent };
  }

  async cycleRegisterAttendance(worker: FarmWorker, date: string): Promise<void> {
    if (this.readOnly || this.registerGridOpen() || this.isRegisterDateFuture(date)) {
      return;
    }
    const current = this.registerAttendanceFor(worker.id, date)?.status;
    const next: WorkerAttendanceStatus = current === 'PRESENT'
      ? 'HALF_DAY'
      : current === 'HALF_DAY'
        ? 'ABSENT'
        : 'PRESENT';
    await this.saveAttendance(worker, next, date, true);
  }

  async loadInitialData(): Promise<void> {
    const farmId = this.farmId;
    if (!farmId) {
      return;
    }
    const requestId = ++this.initialDataRequestId;
    this.loading.set(true);
    this.errorMessage.set('');
    this.workers.set([]);
    this.attendance.set([]);
    this.ledger.set([]);
    this.monthAttendance.set([]);
    this.loadedAttendanceMonth.set('');
    this.monthAttendanceLoading.set(false);
    this.attendanceRateDrafts.set({});
    this.attendanceRateOverrides.set({});
    this.editingAttendanceRateIds.set(new Set());
    this.attendanceSavingIds.set(new Set());
    this.activeSavingIds.set(new Set());
    const date = this.selectedDate();
    try {
      const [workers, attendance, ledger] = await Promise.all([
        this.workersService.getFarmWorkers(farmId),
        this.workersService.getAttendance(farmId, date),
        this.workersService.getLedger(farmId, 'ALL'),
      ]);
      if (requestId !== this.initialDataRequestId || farmId !== this.farmId) {
        return;
      }
      this.workers.set(workers);
      this.attendance.set(attendance);
      this.ledger.set(ledger);
    } catch (error) {
      if (requestId === this.initialDataRequestId && farmId === this.farmId) {
        this.errorMessage.set(this.errorText(error, 'Could not load farm workers.'));
      }
    } finally {
      if (requestId === this.initialDataRequestId && farmId === this.farmId) {
        this.loading.set(false);
      }
    }
  }

  attendanceFor(workerId: string): WorkerAttendance | undefined {
    return this.attendance().find(
      (row) => row.workerId === workerId && row.date === this.selectedDate(),
    );
  }

  isEditingWage(workerId: string): boolean {
    return this.editingAttendanceRateIds().has(workerId);
  }

  attendanceRateInputValue(worker: FarmWorker): string {
    const key = this.attendanceRateDraftKey(worker.id, this.selectedDate());
    if (this.isEditingWage(worker.id)) {
      const draft = this.attendanceRateDrafts()[key];
      if (draft !== undefined) {
        return draft;
      }
    }
    return String(Math.round(this.attendanceRateForDisplay(worker)));
  }

  attendanceRateValue(worker: FarmWorker): number | null {
    const value = this.attendanceRateInputValue(worker);
    if (!/^\d+$/.test(value)) {
      return null;
    }
    const rate = Number(value);
    return Number.isSafeInteger(rate) && rate <= 99999999 ? rate : null;
  }

  attendanceRateForDisplay(worker: FarmWorker): number {
    const attendance = this.attendanceFor(worker.id);
    const localOverride = this.attendanceRateOverrides()[
      this.attendanceRateDraftKey(worker.id, this.selectedDate())
    ];
    if (attendance?.status === 'ABSENT' && localOverride !== undefined) {
      return Number(localOverride);
    }
    return attendance?.appliedDailyRate ??
      (localOverride === undefined ? worker.dailyWage : Number(localOverride));
  }

  editAttendanceRate(worker: FarmWorker, input: HTMLInputElement): void {
    if (this.readOnly || this.attendanceLoading() || this.attendanceSavingIds().has(worker.id)) {
      return;
    }
    const key = this.attendanceRateDraftKey(worker.id, this.selectedDate());
    this.attendanceRateDrafts.update((drafts) => ({
      ...drafts,
      [key]: String(Math.round(this.attendanceRateForDisplay(worker))),
    }));
    this.editingAttendanceRateIds.update((ids) => new Set(ids).add(worker.id));
    input.disabled = false;
    input.focus();
    input.select();
  }

  onAttendanceRateInput(worker: FarmWorker, event: Event): void {
    if (!this.isEditingWage(worker.id)) {
      return;
    }
    const input = event.target as HTMLInputElement;
    const value = input.value.replace(/[^0-9]/g, '');
    if (input.value !== value) {
      input.value = value;
    }
    const key = this.attendanceRateDraftKey(worker.id, this.selectedDate());
    this.attendanceRateDrafts.update((drafts) => ({ ...drafts, [key]: value }));
  }

  cancelAttendanceRateEdit(worker: FarmWorker, input: HTMLInputElement): void {
    const key = this.attendanceRateDraftKey(worker.id, this.selectedDate());
    this.attendanceRateDrafts.update((drafts) => {
      const updated = { ...drafts };
      delete updated[key];
      return updated;
    });
    this.editingAttendanceRateIds.update((ids) => {
      const updated = new Set(ids);
      updated.delete(worker.id);
      return updated;
    });
    input.value = String(Math.round(this.attendanceRateForDisplay(worker)));
  }

  async saveAttendanceRate(worker: FarmWorker, input: HTMLInputElement): Promise<void> {
    if (this.readOnly || !this.isEditingWage(worker.id)) {
      return;
    }
    const value = input.value.replace(/[^0-9]/g, '');
    input.value = value;
    const key = this.attendanceRateDraftKey(worker.id, this.selectedDate());
    this.attendanceRateDrafts.update((drafts) => ({ ...drafts, [key]: value }));
    if (value.length === 0) {
      this.errorMessage.set('Enter a whole-number daily wage before saving.');
      return;
    }
    const rate = Number(value);
    if (!Number.isSafeInteger(rate) || rate > 99999999) {
      this.errorMessage.set('Daily wage must be a whole number between 0 and 99999999.');
      return;
    }

    const date = this.selectedDate();
    const current = this.attendance().find((row) => row.workerId === worker.id && row.date === date);
    if (current && current.status !== 'ABSENT') {
      const saved = await this.saveAttendance(worker, current.status, date, false, rate);
      if (!saved) {
        return;
      }
      this.attendanceRateOverrides.update((overrides) => {
        const updated = { ...overrides };
        delete updated[key];
        return updated;
      });
    } else {
      this.attendanceRateOverrides.update((overrides) => ({ ...overrides, [key]: value }));
    }
    this.attendanceRateDrafts.update((drafts) => {
      const updated = { ...drafts };
      delete updated[key];
      return updated;
    });
    this.editingAttendanceRateIds.update((ids) => {
      const updated = new Set(ids);
      updated.delete(worker.id);
      return updated;
    });
  }

  async changeDate(event: Event): Promise<void> {
    const date = (event.target as HTMLInputElement).value;
    if (!date || date === this.selectedDate()) {
      return;
    }
    const farmId = this.farmId;
    const previousDate = this.selectedDate();
    this.editingAttendanceRateIds.set(new Set());
    this.attendanceRateDrafts.update((drafts) => {
      const updated = { ...drafts };
      for (const key of Object.keys(updated)) {
        if (key.endsWith(`:${previousDate}`)) {
          delete updated[key];
        }
      }
      return updated;
    });
    this.selectedDate.set(date);
    this.attendanceLoading.set(true);
    this.errorMessage.set('');
    try {
      const rows = await this.workersService.getAttendance(farmId, date);
      if (this.farmId === farmId && this.selectedDate() === date) {
        this.attendance.update((current) => [
          ...current.filter((row) => row.date !== date),
          ...rows,
        ]);
        if (this.loadedAttendanceMonth() === date.slice(0, 7)) {
          this.monthAttendance.update((current) => [
            ...current.filter((row) => row.date !== date),
            ...rows.map((row) => this.toAttendanceRecord(row)),
          ]);
        }
      }
    } catch (error) {
      if (this.farmId === farmId && this.selectedDate() === date) {
        this.errorMessage.set(this.errorText(error, 'Could not load attendance for this date.'));
      }
    } finally {
      if (this.farmId === farmId && this.selectedDate() === date) {
        this.attendanceLoading.set(false);
      }
    }
  }

  async setAttendance(worker: FarmWorker, status: WorkerAttendanceStatus): Promise<void> {
    if (this.readOnly || this.isEditingWage(worker.id)) {
      return;
    }
    const dailyWage = this.attendanceRateValue(worker);
    if (dailyWage === null) {
      this.errorMessage.set('Enter a whole-number daily wage before marking attendance.');
      return;
    }
    await this.saveAttendance(worker, status, this.selectedDate(), false, dailyWage);
  }

  private async saveAttendance(
    worker: FarmWorker,
    status: WorkerAttendanceStatus,
    date: string,
    fromRegister: boolean,
    dailyWage?: number,
  ): Promise<boolean> {
    if (this.readOnly || this.attendanceSavingIds().has(worker.id)) {
      return false;
    }
    const farmId = this.farmId;
    const previousRecord = fromRegister
      ? this.registerAttendanceFor(worker.id, date)
      : this.attendance().find((row) => row.workerId === worker.id && row.date === date);
    const previous = previousRecord
      ? this.toWorkerAttendance(previousRecord)
      : undefined;
    const appliedDailyRate = dailyWage ?? previous?.appliedDailyRate ?? worker.dailyWage;
    const optimistic: WorkerAttendance = {
      id: previous?.id ?? `optimistic-${worker.id}-${date}`,
      farmId,
      workerId: worker.id,
      date,
      status,
      wageEarned: status === 'PRESENT' ? appliedDailyRate : status === 'HALF_DAY' ? appliedDailyRate / 2 : 0,
      appliedDailyRate,
      note: previous?.note ?? null,
    };
    const previousLedgerEntry = this.ledger().find((entry) => entry.workerId === worker.id);
    this.updateAttendanceRecord(optimistic, worker.id, date);
    this.applyAttendanceWageChange(
      worker.id,
      date,
      optimistic.wageEarned - (previous?.wageEarned ?? 0),
    );
    this.addPending(this.attendanceSavingIds, worker.id);
    this.errorMessage.set('');
    try {
      const saved = await this.workersService.markAttendance(
        farmId,
        worker.id,
        date,
        status,
        appliedDailyRate,
      );
      if (this.farmId === farmId) {
        this.updateAttendanceRecord(saved, worker.id, date);
        await this.refreshLedgerSafely(farmId);
      }
      return true;
    } catch (error) {
      if (this.farmId === farmId) {
        this.updateAttendanceRecord(previous, worker.id, date);
        this.restoreLedgerEntry(worker.id, previousLedgerEntry);
        this.errorMessage.set(this.errorText(error, 'Could not save attendance.'));
      }
      return false;
    } finally {
      this.removePending(this.attendanceSavingIds, worker.id);
    }
  }

  async markAllPresent(): Promise<void> {
    if (this.readOnly || this.markAllSaving()) {
      return;
    }
    const farmId = this.farmId;
    const date = this.selectedDate();
    const active = this.activeWorkers();
    const previous = this.attendance();
    const presentRows = active.map((worker): WorkerAttendance => ({
      id: this.attendanceFor(worker.id)?.id ?? `optimistic-${worker.id}-${date}`,
      farmId,
      workerId: worker.id,
      date,
      status: 'PRESENT',
      wageEarned: worker.dailyWage,
      appliedDailyRate: worker.dailyWage,
      note: null,
    }));
    this.attendance.update((rows) => [
      ...rows.filter((row) => row.date !== date || !active.some((worker) => worker.id === row.workerId)),
      ...presentRows,
    ]);
    this.markAllSaving.set(true);
    this.errorMessage.set('');
    try {
      const savedRows = await this.workersService.markAllPresent(farmId, date);
      if (this.farmId === farmId && this.selectedDate() === date) {
        const activeIds = new Set(active.map((worker) => worker.id));
        this.attendance.update((rows) => [
          ...rows.filter((row) => row.date !== date || !activeIds.has(row.workerId)),
          ...savedRows,
        ]);
        await this.refreshLedgerSafely(farmId);
      }
    } catch (error) {
      if (this.farmId === farmId) {
        this.attendance.set(previous);
        this.errorMessage.set(this.errorText(error, 'Could not mark all workers present.'));
      }
    } finally {
      this.markAllSaving.set(false);
    }
  }

  openNewWorkerForm(): void {
    if (this.readOnly) {
      return;
    }
    this.closeWorkerRoleDropdown();
    this.editingWorker.set(null);
    this.workerForm.reset({
      name: '',
      paymentCycle: 'WEEKLY',
      dailyWage: null,
      mobile: '',
      roleTag: 'General',
    });
    this.workerFormOpen.set(true);
  }

  openEditWorkerForm(worker: FarmWorker): void {
    if (this.readOnly) {
      return;
    }
    this.closeWorkerRoleDropdown();
    this.editingWorker.set(worker);
    this.workerForm.reset({
      name: worker.name,
      paymentCycle: worker.paymentCycle,
      dailyWage: worker.dailyWage,
      mobile: worker.mobile ?? '',
      roleTag: worker.roleTag ?? 'General',
    });
    this.workerFormOpen.set(true);
  }

  closeWorkerForm(): void {
    if (!this.workerSaving()) {
      this.closeWorkerRoleDropdown();
      this.workerFormOpen.set(false);
      this.editingWorker.set(null);
    }
  }

  selectedWorkerRoleTagLabel(): WorkerRoleTag {
    return this.workerForm.controls.roleTag.value;
  }

  toggleWorkerRoleDropdown(event: Event): void {
    if (this.workerRoleDropdownOpen()) {
      this.closeWorkerRoleDropdown();
      return;
    }

    const trigger = event.currentTarget as HTMLElement;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 12;
    const desiredHeight = Math.min(
      this.workerRoleTagOptions.length * 48 + 8,
      window.innerHeight * 0.55,
      340,
    );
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

    this.workerRoleDropdownPosition.set({ top, left, width, maxHeight });
    this.workerRoleDropdownOpen.set(true);
  }

  closeWorkerRoleDropdown(): void {
    this.workerRoleDropdownOpen.set(false);
    this.workerRoleDropdownPosition.set(null);
  }

  selectWorkerRoleTag(roleTag: WorkerRoleTag): void {
    const control = this.workerForm.controls.roleTag;
    control.setValue(roleTag);
    control.markAsDirty();
    control.markAsTouched();
    this.closeWorkerRoleDropdown();
  }

  async saveWorker(): Promise<void> {
    if (this.readOnly || this.workerForm.invalid || this.workerSaving()) {
      this.workerForm.markAllAsTouched();
      return;
    }
    const farmId = this.farmId;
    const form = this.workerForm.getRawValue();
    const current = this.editingWorker();
    this.workerSaving.set(true);
    this.errorMessage.set('');
    try {
      const saved = await this.workersService.upsertWorker(farmId, {
        ...(current ? { id: current.id } : {}),
        name: form.name.trim(),
        mobile: form.mobile.trim() || null,
        roleTag: form.roleTag,
        paymentCycle: form.paymentCycle,
        dailyWage: Number(form.dailyWage),
      });
      if (this.farmId === farmId) {
        this.workers.update((rows) => [
          ...rows.filter((worker) => worker.id !== saved.id),
          saved,
        ].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name)));
        this.workerFormOpen.set(false);
        this.editingWorker.set(null);
        await this.refreshLedgerSafely(farmId);
      }
      this.notifications.success(current ? 'Worker details updated.' : 'Worker added.');
    } catch (error) {
      if (this.farmId === farmId) {
        this.errorMessage.set(this.errorText(error, 'Could not save worker details.'));
      }
    } finally {
      this.workerSaving.set(false);
    }
  }

  async toggleWorkerActive(worker: FarmWorker, event: Event): Promise<void> {
    if (this.readOnly || this.activeSavingIds().has(worker.id)) {
      return;
    }
    const farmId = this.farmId;
    const isActive = (event.target as HTMLInputElement).checked;
    const previous = worker.isActive;
    this.workers.update((rows) => rows.map((row) =>
      row.id === worker.id ? { ...row, isActive } : row,
    ));
    this.addPending(this.activeSavingIds, worker.id);
    this.errorMessage.set('');
    try {
      const saved = await this.workersService.setWorkerActive(farmId, worker.id, isActive);
      if (this.farmId === farmId) {
        this.workers.update((rows) => rows.map((row) =>
          row.id === worker.id ? saved : row,
        ));
      }
    } catch (error) {
      if (this.farmId === farmId) {
        this.workers.update((rows) => rows.map((row) =>
          row.id === worker.id ? { ...row, isActive: previous } : row,
        ));
        this.errorMessage.set(this.errorText(error, 'Could not update worker status.'));
      }
    } finally {
      this.removePending(this.activeSavingIds, worker.id);
    }
  }

  openPaymentForm(type: WorkerPaymentType, worker?: WorkerLedgerEntry, amount?: number): void {
    if (this.readOnly) {
      return;
    }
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
    if (this.readOnly || this.paymentForm.invalid || this.paymentSaving()) {
      this.paymentForm.markAllAsTouched();
      return;
    }
    const farmId = this.farmId;
    const form = this.paymentForm.getRawValue();
    const amount = Number(form.amount);
    this.paymentSaving.set(true);
    this.errorMessage.set('');
    try {
      await this.workersService.recordPayment(farmId, {
        workerId: form.workerId,
        date: form.date,
        amount,
        paymentType: this.selectedPaymentType(),
        paymentMode: form.paymentMode,
        note: form.note.trim() || null,
      });
      if (this.farmId === farmId) {
        this.applyPaidAmount(form.workerId, amount);
        this.paymentFormOpen.set(false);
      }
      this.notifications.success(this.selectedPaymentType() === 'ADVANCE' ? 'Advance recorded.' : 'Settlement recorded.');
    } catch (error) {
      if (this.farmId === farmId) {
        this.errorMessage.set(this.errorText(error, 'Could not record worker payment.'));
      }
    } finally {
      this.paymentSaving.set(false);
    }
  }

  async settleDue(entry: WorkerLedgerEntry): Promise<void> {
    if (this.readOnly || entry.due <= 0 || this.paymentSaving()) {
      return;
    }
    const farmId = this.farmId;
    this.paymentSaving.set(true);
    this.errorMessage.set('');
    try {
      await this.workersService.recordPayment(farmId, {
        workerId: entry.workerId,
        date: this.todayDate,
        amount: entry.due,
        paymentType: 'SETTLEMENT',
        paymentMode: 'CASH',
        note: null,
      });
      if (this.farmId === farmId) {
        this.applyPaidAmount(entry.workerId, entry.due);
      }
      this.notifications.success('Due settled in cash.');
    } catch (error) {
      if (this.farmId === farmId) {
        this.errorMessage.set(this.errorText(error, 'Could not settle worker due.'));
      }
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

  private updateAttendanceRecord(
    record: WorkerAttendance | undefined,
    workerId: string,
    date: string,
  ): void {
    this.attendance.update((rows) => [
      ...rows.filter((row) => row.workerId !== workerId || row.date !== date),
      ...(record ? [record] : []),
    ]);

    const month = date.slice(0, 7);
    if (this.selectedMonth() === month && (
      this.loadedAttendanceMonth() === month ||
      this.section() === 'register'
    )) {
      this.monthAttendance.update((rows) => [
        ...rows.filter((row) => row.workerId !== workerId || row.date !== date),
        ...(record ? [this.toAttendanceRecord(record)] : []),
      ]);
    }
  }

  private applyAttendanceWageChange(workerId: string, date: string, wageDelta: number): void {
    if (wageDelta === 0) {
      return;
    }
    this.ledger.update((entries) => entries.map((entry) => {
      if (entry.workerId !== workerId || !this.isInCurrentPaymentCycle(date, entry.paymentCycle)) {
        return entry;
      }
      const earned = Math.max(0, entry.earned + wageDelta);
      return { ...entry, earned, due: Math.max(0, earned - entry.paid) };
    }));
  }

  private isInCurrentPaymentCycle(date: string, cycle: WorkerPaymentCycle): boolean {
    if (date > this.todayDate) {
      return false;
    }
    if (cycle === 'MONTHLY') {
      return date.slice(0, 7) === this.todayDate.slice(0, 7);
    }
    const [year, month, day] = this.todayDate.split('-').map(Number);
    const weekStart = new Date(year, month - 1, day);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
    const startDate = [
      weekStart.getFullYear(),
      String(weekStart.getMonth() + 1).padStart(2, '0'),
      String(weekStart.getDate()).padStart(2, '0'),
    ].join('-');
    return date >= startDate;
  }

  private restoreLedgerEntry(workerId: string, previous: WorkerLedgerEntry | undefined): void {
    if (!previous) {
      return;
    }
    this.ledger.update((entries) => entries.map((entry) =>
      entry.workerId === workerId ? previous : entry,
    ));
  }

  private toWorkerAttendance(row: WorkerAttendance | WorkerAttendanceRecord): WorkerAttendance {
    return {
      id: row.id,
      farmId: 'farmId' in row ? row.farmId : this.farmId,
      workerId: row.workerId,
      date: row.date,
      status: row.status,
      wageEarned: row.wageEarned,
      appliedDailyRate: row.appliedDailyRate ?? null,
      note: 'note' in row ? row.note : null,
    };
  }

  private toAttendanceRecord(row: WorkerAttendance | WorkerAttendanceRecord): WorkerAttendanceRecord {
    return {
      id: row.id,
      workerId: row.workerId,
      date: row.date,
      status: row.status,
      wageEarned: row.wageEarned,
      appliedDailyRate: row.appliedDailyRate ?? null,
    };
  }

  private attendanceRateDraftKey(workerId: string, date: string): string {
    return `${workerId}:${date}`;
  }

  private async refreshLedger(farmId = this.farmId): Promise<void> {
    const farmIdSnapshot = this.farmId;
    if (!farmId || farmId !== farmIdSnapshot) {
      return;
    }
    const latest = await this.workersService.getLedger(farmId, 'ALL') ?? [];
    if (this.farmId === farmIdSnapshot) {
      this.ledger.set(latest);
    }
  }

  private async refreshLedgerSafely(farmId = this.farmId): Promise<void> {
    const farmIdSnapshot = this.farmId;
    if (!farmId || farmId !== farmIdSnapshot) {
      return;
    }
    try {
      await this.refreshLedger(farmId);
    } catch (error) {
      if (this.farmId === farmIdSnapshot) {
        this.errorMessage.set(this.errorText(error, 'Attendance saved, but the worker ledger could not be refreshed.'));
      }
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