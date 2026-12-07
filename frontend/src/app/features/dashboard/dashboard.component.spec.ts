import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { AppUser, Farm, FarmInvitation } from '../../shared/models/domain.models';
import { DashboardService } from './dashboard.service';
import { DashboardComponent } from './dashboard.component';

describe('DashboardComponent', () => {
  it('shows sent invitations and supports cancelling a pending outgoing invitation', async () => {
    const farm: Farm = { id: '1', farm_name: 'Owned Farm', location: null };
    const user: AppUser = {
      id: '3',
      name: 'Owner',
      mobile: '1234567890',
      email: 'owner@example.test',
      ownedFarms: [farm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    const invitation: FarmInvitation = {
      id: 'invitation-1',
      farm_id: farm.id,
      farm_name: farm.farm_name,
      location: farm.location,
      owner_name: user.name,
      owner_email: user.email,
      owner_mobile: user.mobile,
      invited_by_name: user.name,
      invitee_email: 'ravi@example.test',
      invitee_name: 'Ravi',
      role: 'SUPERVISOR',
      status: 'PENDING',
      created_at: '2026-12-02',
      responded_at: null,
      token: null,
    };
    const dashboardService = {
      getDashboardData: vi.fn().mockResolvedValue({
        user,
        pendingInvitations: [],
        sentInvitations: [invitation],
      }),
      getFarmCardStats: vi.fn().mockResolvedValue({ chunksCount: 0, activeSupervisorCount: 0 }),
      revokeInvitation: vi.fn().mockResolvedValue(undefined),
    };
    const authState = {
      user: () => user,
      accessToken: 'signed-token',
      setUser: vi.fn(),
    };
    const router = { navigate: vi.fn().mockResolvedValue(true) };

    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: DashboardService, useValue: dashboardService },
        { provide: Router, useValue: router },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({ tab: 'invitations' })),
            snapshot: { queryParamMap: convertToParamMap({ tab: 'invitations' }) },
          },
        },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    await component['loadDashboard']();
    expect(component['activeTab']).toBe('invitations');
    await component['selectTab']('invitations');
    expect(router.navigate).toHaveBeenLastCalledWith([], {
      relativeTo: expect.anything(),
      queryParams: { tab: 'invitations' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    component['selectInvitationSubTab']('sent');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Invitations');
    expect(fixture.nativeElement.textContent).toContain('Ravi');
    expect(fixture.nativeElement.textContent).toContain('ravi@example.test');
    expect(fixture.nativeElement.textContent).toContain('PENDING');

    await component['revokeSentInvitation'](invitation);
    fixture.detectChanges();
    expect(dashboardService.revokeInvitation).toHaveBeenCalledWith(invitation.id);
    expect(component['sentInvitations'][0].status).toBe('CANCELLED');
  });

  it('shows farm tabs and refreshes after a supervisor invitation succeeds', async () => {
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
    let currentUser: AppUser | null = user;
    const dashboardService = {
      getDashboardData: vi.fn().mockResolvedValue({
        user,
        pendingInvitations: [],
        sentInvitations: [],
      }),
      getFarmCardStats: vi.fn().mockResolvedValue({
        chunksCount: 0,
        activeSupervisorCount: 0,
      }),
    };
    const router = { navigate: vi.fn().mockResolvedValue(true) };
    const authState = {
      user: () => currentUser,
      accessToken: 'signed-token',
      setUser: vi.fn((updatedUser: AppUser) => {
        currentUser = updatedUser;
      }),
    };

    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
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

    const refreshCount = dashboardService.getDashboardData.mock.calls.length;
    fixture.componentInstance['openInviteModal'](ownedFarm);
    fixture.componentInstance['onSupervisorInvitationSent']();
    expect(fixture.componentInstance['inviteFarm']).toBeNull();
    expect(dashboardService.getDashboardData).toHaveBeenCalledTimes(refreshCount + 1);
  });

  it('does not load farm stats or show errors after the dashboard session ends', async () => {
    const farm: Farm = {
      id: '1',
      farm_name: 'Owned Farm',
      location: null,
      total_area: null,
    };
    const user: AppUser = {
      id: '3',
      name: 'Owner',
      mobile: '1234567890',
      email: null,
      ownedFarms: [farm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    let currentUser: AppUser | null = user;
    let currentToken = 'signed-token';
    let resolveDashboard!: (value: { user: AppUser; pendingInvitations: []; sentInvitations: [] }) => void;
    const dashboardResponse = new Promise<{ user: AppUser; pendingInvitations: []; sentInvitations: [] }>((resolve) => {
      resolveDashboard = resolve;
    });
    const dashboardService = {
      getDashboardData: vi.fn(() => dashboardResponse),
      getFarmCardStats: vi.fn(),
    };
    const notifications = { success: vi.fn(), error: vi.fn() };
    const authState = {
      user: () => currentUser,
      get accessToken(): string {
        return currentToken;
      },
      setUser: vi.fn((updatedUser: AppUser) => {
        currentUser = updatedUser;
      }),
    };

    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: DashboardService, useValue: dashboardService },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({ tab: 'farms' })),
            snapshot: { queryParamMap: convertToParamMap({ tab: 'farms' }) },
          },
        },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    expect(dashboardService.getDashboardData).toHaveBeenCalledOnce();

    currentUser = null;
    currentToken = '';
    resolveDashboard({ user, pendingInvitations: [], sentInvitations: [] });
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));

    expect(authState.setUser).not.toHaveBeenCalled();
    expect(dashboardService.getFarmCardStats).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
  });
});
