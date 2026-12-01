import { TestBed } from '@angular/core/testing';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { AppUser, Farm } from '../../shared/models/domain.models';
import { ReportService } from './report.service';
import { ReportComponent } from './report.component';

describe('ReportComponent', () => {
  it('disables report actions and ignores action handlers when both reports are empty', async () => {
    const farm: Farm = { id: '1', farm_name: 'North Farm', location: null, owner_id: '2' };
    const user: AppUser = {
      id: '2',
      name: 'Owner',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [farm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [{ farm, role: 'OWNER' }],
    };
    const authState = new AuthStateService();
    authState.setUser(user);
    authState.setActiveFarmId(farm.id);
    const reportService = {
      getFarmPlots: vi.fn().mockResolvedValue([]),
      getFarmReport: vi.fn().mockResolvedValue({ dailyEntries: [], plantations: [] }),
    };

    await TestBed.configureTestingModule({
      imports: [ReportComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: ReportService, useValue: reportService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ReportComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.report-card-actions button'),
    );
    expect(buttons).toHaveLength(6);
    expect(buttons.every((button) => button.disabled)).toBe(true);

    await fixture.componentInstance['downloadReport']('plantation');
    await fixture.componentInstance['shareReport']('plantation');
    fixture.componentInstance['openReportViewer']('plantation');
    await fixture.componentInstance['downloadReport']('fertilizer');
    await fixture.componentInstance['shareReport']('fertilizer');
    fixture.componentInstance['openReportViewer']('fertilizer');

    expect(fixture.componentInstance['activeReport']()).toBeNull();
    expect(fixture.componentInstance['activeActions']().size).toBe(0);
  });
});
