import { TestBed } from '@angular/core/testing';
import { NotificationService } from '../../core/notifications/notification.service';
import { FarmWorker, FarmWorkersService, WorkerAttendance } from './farm-workers.service';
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

  async function createComponent(markAttendance: () => Promise<WorkerAttendance>) {
    const workersService = {
      getFarmWorkers: vi.fn().mockResolvedValue([worker]),
      getAttendance: vi.fn().mockResolvedValue([]),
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
      note: null,
    };
    component.attendance.set([previous]);

    await component.setAttendance(worker, 'PRESENT');

    expect(component.attendanceFor(worker.id)).toEqual(previous);
    expect(component.todaysWage()).toBe(0);
    expect(component.errorMessage()).toBe('offline');
  });
});
