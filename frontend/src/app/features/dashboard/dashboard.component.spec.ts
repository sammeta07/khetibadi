import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { AppUser, Farm } from '../../shared/models/domain.models';
import { DashboardService } from './dashboard.service';
import { DashboardComponent } from './dashboard.component';

describe('DashboardComponent', () => {
  it('shows owned and managed farms on separate tabs', async () => {
    const ownedFarm: Farm = {
      id: '1',
      farm_name: 'Owned Farm',
      location: 'North',
      total_area: 10,
    };
    const managedFarm: Farm = {
      id: '2',
      farm_name: 'Managed Farm',
      location: 'South',
      total_area: 20,
    };
    const user: AppUser = {
      id: '3',
      name: 'Supervisor',
      mobile: '1234567890',
      email: null,
      ownedFarms: [ownedFarm],
      managedFarms: [managedFarm],
      workerFarms: [],
      farmMemberships: [],
    };
    const dashboardService = {
      getDashboardData: vi.fn().mockResolvedValue({
        user,
        pendingInvitations: [],
      }),
      getFarmCardStats: vi.fn().mockResolvedValue({
        chunksCount: 0,
        activeSupervisorCount: 0,
      }),
    };
    const router = { navigate: vi.fn().mockResolvedValue(true) };

    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        { provide: AuthStateService, useValue: { user: () => user } },
        { provide: DashboardService, useValue: dashboardService },
        { provide: Router, useValue: router },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({ tab: 'managed' })),
            snapshot: { queryParamMap: convertToParamMap({ tab: 'managed' }) },
          },
        },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    await fixture.componentInstance['loadDashboard']();
    fixture.detectChanges();

    const nativeElement = fixture.nativeElement as HTMLElement;
    const tabs = nativeElement.querySelectorAll<HTMLButtonElement>('.dashboard-tabs button');
    expect(tabs).toHaveLength(3);
    expect(nativeElement.querySelector('.farm-card h3')?.textContent?.trim()).toBe('Managed Farm');

    tabs[0].click();
    fixture.detectChanges();
    expect(nativeElement.querySelector('.farm-card h3')?.textContent?.trim()).toBe('Owned Farm');
    expect(router.navigate).toHaveBeenLastCalledWith([], {
      relativeTo: expect.anything(),
      queryParams: { tab: 'farms' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });
});
