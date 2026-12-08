import { TestBed } from '@angular/core/testing';
import { NotificationService } from '../../core/notifications/notification.service';
import {
  FarmWorker,
  FarmWorkersService,
  WorkerAttendance,
  WorkerAttendanceRecord,
} from './farm-workers.service';
import { FarmWorkersComponent } from './farm-workers.component';

describe('FarmWorkersComponent', () => {
  const worker: FarmWorker = {
    id: 'c0a80123-4567-489a-8abc-123456789012',
    farmId: '24',
    name: 'Shyam Lala',
    mobile: null,
    roleTag: 'Harvesting',
    paymentCycle: 'WEEKLY',
    dailyWage: 350,
    isActive: true,
    createdAt: '2026-12-07T10:00:00Z',
  };

  function rateInput(value: string): HTMLInputElement {
    const input = document.createElement('input');
    input.value = value;
    return input;
  }

  function rateInputEvent(input: HTMLInputElement): Event {
    const event = new Event('input');
    Object.defineProperty(event, 'target', { value: input });
    return event;
  }

  async function createComponent(
    markAttendance: () => Promise<WorkerAttendance>,
    monthlyAttendance: WorkerAttendanceRecord[] = [],
    readOnly = false,
  ) {
    const workersService = {
      getFarmWorkers: vi.fn().mockResolvedValue([worker]),
      getAttendance: vi.fn().mockResolvedValue([]),
      getAttendanceMonth: vi.fn().mockResolvedValue(monthlyAttendance),
      getLedger: vi.fn().mockResolvedValue([]),
      markAttendance: vi.fn(markAttendance),
      markAllPresent: vi.fn().mockResolvedValue([]),
      upsertWorker: vi.fn(),
      setWorkerActive: vi.fn(),
      recordPayment: vi.fn(),
    };
    const notifications = { success: vi.fn(), error: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [FarmWorkersComponent],
      providers: [
        { provide: FarmWorkersService, useValue: workersService },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmWorkersComponent);
    fixture.componentRef.setInput('farmId', '24');
    fixture.componentRef.setInput('readonly', readOnly);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, workersService };
  }

  it('updates attendance and wage immediately before reconciling the server response', async () => {
    let resolveAttendance!: (value: WorkerAttendance) => void;
    const pending = new Promise<WorkerAttendance>((resolve) => {
      resolveAttendance = resolve;
    });
    const { fixture } = await createComponent(() => pending);
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.mark-all-button')).toBeNull();
    expect(fixture.nativeElement.querySelector('.attendance-identity-row .attendance-worker-name').textContent.trim()).toBe('Shyam Lala');
    expect(fixture.nativeElement.querySelector('.attendance-base-rate').textContent).toMatch(/Base:.*350.*\/day/);
    expect(fixture.nativeElement.querySelector('.attendance-action-row')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.attendance-rate-field input').disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('.edit-rate')).not.toBeNull();

    const saving = component.setAttendance(worker, 'HALF_DAY');
    expect(component.attendanceFor(worker.id)?.status).toBe('HALF_DAY');
    expect(component.todaysWage()).toBe(175);

    const saved: WorkerAttendance = {
      id: 'saved-attendance-id',
      farmId: '24',
      workerId: worker.id,
      date: component.selectedDate(),
      status: 'HALF_DAY',
      wageEarned: 175,
      note: null,
    };
    resolveAttendance(saved);
    await saving;
    expect(component.attendanceFor(worker.id)?.id).toBe('saved-attendance-id');
  });

  it('uses the edited rate for marking attendance and recalculates wages optimistically', async () => {
    let saved!: WorkerAttendance;
    const { fixture, workersService } = await createComponent(() => Promise.resolve(saved));
    const component = fixture.componentInstance;
    saved = {
      id: 'saved-custom-rate',
      farmId: '24',
      workerId: worker.id,
      date: component.selectedDate(),
      status: 'HALF_DAY',
      wageEarned: 125,
      appliedDailyRate: 250,
      note: null,
    };
    component.ledger.set([{
      workerId: worker.id,
      name: worker.name,
      mobile: null,
      roleTag: worker.roleTag,
      paymentCycle: 'WEEKLY',
      earned: 0,
      paid: 0,
      due: 0,
    }]);
    const input = rateInput('350');
    component.editAttendanceRate(worker, input);
    input.value = '250';
    component.onAttendanceRateInput(worker, rateInputEvent(input));
    await component.saveAttendanceRate(worker, input);

    const saving = component.setAttendance(worker, 'HALF_DAY');
    expect(component.attendanceFor(worker.id)?.wageEarned).toBe(125);
    expect(component.todaysWage()).toBe(125);
    expect(component.pendingDue()).toBe(125);
    expect(workersService.markAttendance).toHaveBeenCalledWith(
      '24',
      worker.id,
      component.selectedDate(),
      'HALF_DAY',
      250,
    );
    await saving;
  });

  it('saves an edited rate for existing present attendance and updates wages optimistically', async () => {
    let saved!: WorkerAttendance;
    const { fixture, workersService } = await createComponent(() => Promise.resolve(saved));
    const component = fixture.componentInstance;
    saved = {
      id: 'saved-rate-edit',
      farmId: '24',
      workerId: worker.id,
      date: component.selectedDate(),
      status: 'PRESENT',
      wageEarned: 500,
      appliedDailyRate: 500,
      note: null,
    };
    component.attendance.set([{
      ...saved,
      wageEarned: 350,
      appliedDailyRate: 350,
    }]);
    component.ledger.set([{
      workerId: worker.id,
      name: worker.name,
      mobile: null,
      roleTag: worker.roleTag,
      paymentCycle: 'WEEKLY',
      earned: 350,
      paid: 100,
      due: 250,
    }]);
    const input = rateInput('350');
    component.editAttendanceRate(worker, input);
    input.value = '500';
    component.onAttendanceRateInput(worker, rateInputEvent(input));

    const saving = component.saveAttendanceRate(worker, input);
    expect(component.attendanceFor(worker.id)?.wageEarned).toBe(500);
    expect(component.todaysWage()).toBe(500);
    expect(component.pendingDue()).toBe(400);
    expect(workersService.markAttendance).toHaveBeenCalledWith(
      '24',
      worker.id,
      component.selectedDate(),
      'PRESENT',
      500,
    );
    await saving;
  });

  it('cancels a wage edit and restores the effective rate', async () => {
    const { fixture, workersService } = await createComponent(() => Promise.reject(new Error('unexpected')));
    const component = fixture.componentInstance;
    const input = rateInput('350');
    component.editAttendanceRate(worker, input);
    input.value = '500';
    component.onAttendanceRateInput(worker, rateInputEvent(input));

    component.cancelAttendanceRateEdit(worker, input);

    expect(component.isEditingWage(worker.id)).toBe(false);
    expect(component.attendanceRateInputValue(worker)).toBe('350');
    expect(input.value).toBe('350');
    expect(workersService.markAttendance).not.toHaveBeenCalled();
  });

  it('loads the monthly register and optimistically updates its summary and due KPI', async () => {
    let resolveAttendance!: (value: WorkerAttendance) => void;
    const pending = new Promise<WorkerAttendance>((resolve) => {
      resolveAttendance = resolve;
    });
    const { fixture, workersService } = await createComponent(() => pending);
    const component = fixture.componentInstance;
    component.selectedMonth.set('2026-12');
    const date = component.todayDate;
    workersService.getAttendanceMonth.mockResolvedValue([{
      id: 'existing-month-row',
      workerId: worker.id,
      date,
      status: 'HALF_DAY',
      wageEarned: 175,
    }]);
    component.ledger.set([{
      workerId: worker.id,
      name: worker.name,
      mobile: null,
      roleTag: worker.roleTag,
      paymentCycle: 'WEEKLY',
      earned: 175,
      paid: 0,
      due: 175,
    }]);

    await component.loadAttendanceMonth();
    expect(component.registerDays()[0]).toEqual({
      date: '2026-12-01',
      number: '01',
      name: 'Tue',
      dayOfWeek: 1,
    });
    expect(component.registerDays()).toHaveLength(31);
    expect(component.registerDays()[4].dayOfWeek).toBe(5);
    expect(component.registerDays()[5].dayOfWeek).toBe(6);
    expect(component.registerMonthSummary(worker.id)).toBe('0P • 1H • 0A');

    const saving = component.cycleRegisterAttendance(worker, date);
    expect(component.registerAttendanceFor(worker.id, date)?.status).toBe('ABSENT');
    expect(component.registerMonthSummary(worker.id)).toBe('0P • 0H • 1A');
    expect(component.todaysWage()).toBe(0);
    expect(component.pendingDue()).toBe(0);

    resolveAttendance({
      id: 'saved-month-row',
      farmId: '24',
      workerId: worker.id,
      date,
      status: 'ABSENT',
      wageEarned: 0,
      appliedDailyRate: null,
      note: null,
    });
    await saving;
  });

  it('reverts only the failed worker attendance row', async () => {
    const { fixture } = await createComponent(() => Promise.reject(new Error('offline')));
    const component = fixture.componentInstance;
    const previous: WorkerAttendance = {
      id: 'existing-attendance-id',
      farmId: '24',
      workerId: worker.id,
      date: component.selectedDate(),
      status: 'ABSENT',
      wageEarned: 0,
      appliedDailyRate: null,
      note: null,
    };
    component.attendance.set([previous]);

    await component.setAttendance(worker, 'PRESENT');

    expect(component.attendanceFor(worker.id)).toEqual(previous);
    expect(component.todaysWage()).toBe(0);
    expect(component.errorMessage()).toBe('offline');
  });

  it('keeps OWNER worker views visible but blocks attendance and worker mutations', async () => {
    const { fixture, workersService } = await createComponent(
      () => Promise.resolve({
        id: 'readonly-attendance',
        farmId: '24',
        workerId: worker.id,
        date: '2026-12-07',
        status: 'PRESENT',
        wageEarned: 350,
        note: null,
      }),
      [],
      true,
    );
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.loading()).toBe(false));
    fixture.detectChanges();

    const sectionTabs = fixture.nativeElement.querySelector('.worker-section-tabs').textContent;
    expect(sectionTabs).toContain('Attendance');
    expect(sectionTabs).toContain('Payments');
    expect(sectionTabs).toContain('Workers');
    expect(fixture.nativeElement.querySelector('.mark-all-button')).toBeNull();
    expect(fixture.nativeElement.querySelector('.attendance-choice').disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('.attendance-rate-icon')).toBeNull();
    expect(fixture.nativeElement.querySelector('.attendance-rate-readonly')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.attendance-rate-readonly').textContent.replace(/\s+/g, '')).toContain('₹350/day');

    component.ledger.set([{
      workerId: worker.id,
      name: worker.name,
      mobile: null,
      roleTag: worker.roleTag,
      paymentCycle: 'WEEKLY',
      earned: 175,
      paid: 350,
      due: 0,
    }]);
    component.section.set('ledger');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('+ Advance / Pay');
    expect(fixture.nativeElement.querySelector('.ledger-row-top')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.ledger-row-bottom').textContent).toContain('Earned');
    expect(fixture.nativeElement.querySelector('.ledger-row-bottom').textContent).toContain('Paid');
    expect(fixture.nativeElement.querySelector('.ledger-actions')).toBeNull();

    component.section.set('workers');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('+ Add Worker');
    expect(fixture.nativeElement.querySelector('.worker-edit-button')).toBeNull();
    expect(fixture.nativeElement.querySelector('.worker-active-toggle')).toBeNull();

    await component.markAllPresent();
    await component.setAttendance(worker, 'PRESENT');
    component.openNewWorkerForm();
    component.openPaymentForm('ADVANCE');
    await component.savePayment();

    expect(workersService.markAllPresent).not.toHaveBeenCalled();
    expect(workersService.markAttendance).not.toHaveBeenCalled();
    expect(workersService.upsertWorker).not.toHaveBeenCalled();
    expect(workersService.recordPayment).not.toHaveBeenCalled();
  });
});
