import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { Farm } from '../../../shared/models/farm.models';
import { FarmInvitation } from '../../../shared/models/invitation.models';
import { AppUser } from '../../../shared/models/user.models';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import { FarmsHubComponent } from './farms-hub.component';
import { FarmWorkspaceService } from '../../farm-workspace/shell/farm-workspace.service';
import { ChunkActionsService } from '../../farm-workspace/chunk-actions.service';

describe('FarmsHubComponent', () => {
  it('shows farm list tabs only when the user has both owner and supervisor farms', async () => {
    const ownedFarm: Farm = { id: '1', farm_name: 'Owned Farm', location: null };
    const supervisedFarm: Farm = { id: '2', farm_name: 'Supervised Farm', location: null };
    let user: AppUser = {
      id: 'owner-1',
      name: 'Owner',
      mobile: null,
      email: null,
      ownedFarms: [ownedFarm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };

    TestBed.configureTestingModule({
      imports: [FarmsHubComponent],
      providers: [
        { provide: AuthStateService, useValue: { user: () => user, accessToken: 'signed-token' } },
        { provide: FarmsDataService, useValue: {} },
        { provide: FarmWorkspaceService, useValue: {} },
        { provide: ChunkActionsService, useValue: {} },
        { provide: Router, useValue: { url: '/farms/my-farms/owned', navigate: vi.fn() } },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({})),
            snapshot: { queryParamMap: convertToParamMap({}) },
          },
        },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    });
    TestBed.overrideComponent(FarmsHubComponent, { set: { template: '' } });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(FarmsHubComponent);
    const component = fixture.componentInstance;

    expect(component.showFarmListTabs).toBe(false);
    user = { ...user, managedFarms: [supervisedFarm] };
    expect(component.showFarmListTabs).toBe(true);
    user = { ...user, ownedFarms: [] };
    expect(component.showFarmListTabs).toBe(false);

    fixture.destroy();
  });

  it('manages farm chunk actions while respecting recorded history', async () => {
    const farm: Farm = { id: '1', farm_name: 'Owned Farm', location: null };
    const user: AppUser = {
      id: 'owner-1',
      name: 'Owner',
      mobile: null,
      email: null,
      ownedFarms: [farm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    const chunk = {
      id: '10',
      chunkCode: 'C1',
    };
    const dashboardService = {
      getFarmCardStats: vi.fn().mockResolvedValue({
        chunksCount: 1,
        activeSupervisorCount: 0,
        workersCount: 0,
        godownStockValue: 0,
        chunks: [chunk],
        effectiveActions: [],
        actionUsageCounts: [],
      }),
    };
    const farmWorkspaceService = {
      syncFarmChunkActions: vi.fn().mockResolvedValue([]),
    };
    const authState = {
      user: () => user,
      accessToken: 'signed-token',
      setUser: vi.fn(),
      setPendingInvitationCount: vi.fn(),
    };
    const notifications = { success: vi.fn(), error: vi.fn() };

    TestBed.configureTestingModule({
      imports: [FarmsHubComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: FarmsDataService, useValue: dashboardService },
        { provide: FarmWorkspaceService, useValue: farmWorkspaceService },
        { provide: ChunkActionsService, useValue: { getActive: vi.fn().mockResolvedValue([]) } },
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
    });
    TestBed.overrideComponent(FarmsHubComponent, { set: { template: '' } });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(FarmsHubComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const plantationAction = {
      id: '1',
      code: 'PLANTATION' as const,
      label: 'Plantation',
      sortOrder: 1,
      isActive: true,
    };
    const irrigationAction = {
      id: '2',
      code: 'IRRIGATION' as const,
      label: 'Irrigation',
      sortOrder: 2,
      isActive: true,
    };
    fixture.componentInstance.chunkActions.set([plantationAction, irrigationAction]);
    fixture.componentInstance.farmStats.set({
      [farm.id]: {
        chunksCount: 1,
        activeSupervisorCount: 0,
        workersCount: 0,
        godownStockValue: 0,
        chunks: [chunk],
        effectiveActions: [plantationAction, irrigationAction],
        actionUsageCounts: [{ code: 'PLANTATION', recordedEntryCount: 2 }],
      },
    });

    expect(fixture.componentInstance.selectedChunkActionCodesForFarm(farm.id)).toEqual([
      'PLANTATION',
      'IRRIGATION',
    ]);
    expect(fixture.componentInstance.isChunkActionLockedForFarm(farm.id, 'PLANTATION')).toBe(true);
    await fixture.componentInstance.selectAllChunkActionsForFarm(farm.id, false);
    expect(farmWorkspaceService.syncFarmChunkActions).toHaveBeenCalledWith(
      farm.id,
      ['PLANTATION'],
    );
  });

  it('refreshes the farm summary after adding chunks', async () => {
    const farm: Farm = { id: '1', farm_name: 'Managed Farm', location: null };
    const existingChunk = {
      id: '10',
      chunkCode: 'C1',
    };
    const plantationAction = {
      id: '1',
      code: 'PLANTATION' as const,
      label: 'Plantation',
      sortOrder: 2,
      isActive: true,
    };
    const currentStats = {
      chunksCount: 1,
      activeSupervisorCount: 1,
      workersCount: 0,
      godownStockValue: 0,
      chunks: [existingChunk],
      effectiveActions: [plantationAction],
      actionUsageCounts: [],
    };
    const user: AppUser = {
      id: 'owner-1',
      name: 'Owner',
      mobile: null,
      email: null,
      ownedFarms: [farm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    const getOwnedFarms = vi.fn().mockResolvedValue([{
      id: farm.id,
      name: farm.farm_name,
      location: farm.location,
      role: 'OWNER' as const,
      acres: null,
      chunksCount: 2,
      supervisorsCount: 1,
      workersCount: 0,
      godownStockValue: 0,
    }]);
    const dashboardService = {
      getOwnedFarms,
    };
    const farmWorkspaceService = {
      addChunks: vi.fn().mockResolvedValue(undefined),
    };
    const notifications = { success: vi.fn(), error: vi.fn() };
    const authState = {
      user: () => user,
      accessToken: 'signed-token',
      setUser: vi.fn(),
      setPendingInvitationCount: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [FarmsHubComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: FarmsDataService, useValue: dashboardService },
        { provide: FarmWorkspaceService, useValue: farmWorkspaceService },
        { provide: ChunkActionsService, useValue: { getActive: vi.fn().mockResolvedValue([plantationAction]) } },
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
    });
    TestBed.overrideComponent(FarmsHubComponent, { set: { template: '' } });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(FarmsHubComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.farmStats.set({ [farm.id]: currentStats });
    fixture.componentInstance.chunkActions.set([plantationAction]);
    fixture.componentInstance.setChunkCodesForFarm(farm.id, 'C2');

    const event = {
      currentTarget: null,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as SubmitEvent;
    await fixture.componentInstance.addChunksToFarm(farm, event);

    expect(farmWorkspaceService.addChunks).toHaveBeenCalledWith(farm.id, ['C2'], ['PLANTATION']);
    expect(getOwnedFarms).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.ownedFarmCards()[0].chunksCount).toBe(2);

    fixture.componentInstance.setChunkCodesForFarm(farm.id, 'c1');
    await fixture.componentInstance.addChunksToFarm(farm, event);

    expect(farmWorkspaceService.addChunks).toHaveBeenCalledOnce();
    expect(notifications.error).toHaveBeenCalledWith('Chunk C1 already added.');
  });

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
      invitee_mobile: null,
      invitee_name: 'Ravi',
      assigned_chunks: [],
      role: 'SUPERVISOR',
      status: 'PENDING',
      created_at: '2026-12-02',
      responded_at: null,
      token: null,
    };
    const dashboardService = {
      getDashboardInvitations: vi.fn().mockResolvedValue({
        receivedInvitations: [],
        sentInvitations: [invitation],
      }),
      revokeInvitation: vi.fn().mockResolvedValue(undefined),
    };
    const authState = {
      user: () => user,
      accessToken: 'signed-token',
      setUser: vi.fn(),
      setPendingInvitationCount: vi.fn(),
    };
    const router = { navigate: vi.fn().mockResolvedValue(true) };

    TestBed.configureTestingModule({
      imports: [FarmsHubComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: FarmsDataService, useValue: dashboardService },
        { provide: ChunkActionsService, useValue: { getActive: vi.fn().mockResolvedValue([]) } },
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
    });
    TestBed.overrideComponent(FarmsHubComponent, { set: { template: '' } });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(FarmsHubComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    await component.loadInvitations();
    expect(component.invitationSubTab).toBe('received');
    component['selectInvitationSubTab']('sent');
    fixture.detectChanges();

    expect(component.invitationSubTab).toBe('sent');

    await component['revokeSentInvitation'](invitation);
    expect(dashboardService.revokeInvitation).toHaveBeenCalledWith(invitation.id);
    expect(component['sentInvitations'][0].status).toBe('CANCELLED');
  });

  it('shows farm tabs and invalidates invitation data after a supervisor invitation succeeds', async () => {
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
      selectFarm: vi.fn(),
    };
    const router = { navigate: vi.fn().mockResolvedValue(true) };
    const authState = {
      user: () => currentUser,
      accessToken: 'signed-token',
      setPendingInvitationCount: vi.fn(),
      setUser: vi.fn((updatedUser: AppUser) => {
        currentUser = updatedUser;
      }),
    };

    TestBed.configureTestingModule({
      imports: [FarmsHubComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: FarmsDataService, useValue: dashboardService },
        { provide: ChunkActionsService, useValue: { getActive: vi.fn().mockResolvedValue([]) } },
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
    });
    TestBed.overrideComponent(FarmsHubComponent, { set: { template: '' } });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(FarmsHubComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.openFarm(managedFarm);
    expect(router.navigate).toHaveBeenLastCalledWith([
      '/farms',
      managedFarm.id,
      'chunks',
    ]);

    fixture.componentInstance['invitationsLoaded'] = true;
    fixture.componentInstance['openInviteModal'](ownedFarm);
    fixture.componentInstance['onSupervisorInvitationSent']();
    expect(fixture.componentInstance['inviteFarm']).toBeNull();
    expect(fixture.componentInstance['invitationsLoaded']).toBe(false);
  });

  it('loads each farm list tab independently and caches its summary response', async () => {
    const ownedFarms: Farm[] = [
      { id: '1', farm_name: 'Owned One', location: null },
      { id: '2', farm_name: 'Owned Two', location: null },
    ];
    const supervisedFarm: Farm = { id: '3', farm_name: 'Supervised', location: null };
    const user: AppUser = {
      id: 'owner-1',
      name: 'Owner',
      mobile: null,
      email: null,
      ownedFarms,
      managedFarms: [supervisedFarm],
      workerFarms: [],
      farmMemberships: [],
    };
    const ownedSummary = {
      id: '1',
      name: 'Owned One',
      location: null,
      role: 'OWNER' as const,
      acres: null,
      chunksCount: 0,
      supervisorsCount: 0,
      workersCount: 0,
      godownStockValue: 0,
    };
    const supervisedSummary = {
      ...ownedSummary,
      id: '3',
      name: 'Supervised',
      role: 'SUPERVISOR' as const,
    };
    const getOwnedFarms = vi.fn().mockResolvedValue([ownedSummary]);
    const getSupervisedFarms = vi.fn().mockResolvedValue([supervisedSummary]);
    const getDashboardInvitations = vi.fn().mockResolvedValue({
      receivedInvitations: [],
      sentInvitations: [],
    });
    const getActiveChunkActions = vi.fn().mockResolvedValue([]);
    const authState = {
      user: () => user,
      accessToken: 'signed-token',
      setPendingInvitationCount: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [FarmsHubComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        {
          provide: FarmsDataService,
          useValue: {
            getOwnedFarms,
            getSupervisedFarms,
            getDashboardInvitations,
          },
        },
        { provide: FarmWorkspaceService, useValue: {} },
        { provide: ChunkActionsService, useValue: { getActive: getActiveChunkActions } },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({})),
            snapshot: { queryParamMap: convertToParamMap({}) },
          },
        },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    });
    TestBed.overrideComponent(FarmsHubComponent, { set: { template: '' } });
    await TestBed.compileComponents();

    const component = TestBed.createComponent(FarmsHubComponent).componentInstance;
    await component.loadDashboard();
    expect(getOwnedFarms).toHaveBeenCalledOnce();
    expect(getSupervisedFarms).not.toHaveBeenCalled();
    expect(getDashboardInvitations).not.toHaveBeenCalled();
    expect(getActiveChunkActions).not.toHaveBeenCalled();

    component.selectFarmListTab('supervised');
    await component.loadDashboard(false, 'supervised');
    expect(getSupervisedFarms).toHaveBeenCalledOnce();
    expect(component.farmCardsForSelectedTab[0].farm_name).toBe('Supervised');

    component.selectFarmListTab('owned');
    await component.loadDashboard(false, 'owned');
    expect(getOwnedFarms).toHaveBeenCalledOnce();
    await component.ensureChunkActionsLoaded();
    expect(getActiveChunkActions).toHaveBeenCalledOnce();
  });

  it('does not apply farm summaries or show errors after the dashboard session ends', async () => {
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
    type FarmSummary = {
      id: string;
      name: string;
      location: string | null;
      role: 'OWNER';
      acres: number | null;
      chunksCount: number;
      supervisorsCount: number;
      workersCount: number;
      godownStockValue: number;
    };
    let resolveOwnedFarms!: (value: FarmSummary[]) => void;
    const ownedFarmsResponse = new Promise<FarmSummary[]>((resolve) => {
      resolveOwnedFarms = resolve;
    });
    const dashboardService = {
      getOwnedFarms: vi.fn(() => ownedFarmsResponse),
    };
    const notifications = { success: vi.fn(), error: vi.fn() };
    const authState = {
      user: () => currentUser,
      get accessToken(): string {
        return currentToken;
      },
      setPendingInvitationCount: vi.fn(),
      setUser: vi.fn((updatedUser: AppUser) => {
        currentUser = updatedUser;
      }),
    };

    TestBed.configureTestingModule({
      imports: [FarmsHubComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: FarmsDataService, useValue: dashboardService },
        { provide: ChunkActionsService, useValue: { getActive: vi.fn().mockResolvedValue([]) } },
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
    });
    TestBed.overrideComponent(FarmsHubComponent, { set: { template: '' } });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(FarmsHubComponent);
    const loadPromise = fixture.componentInstance.loadDashboard();
    await vi.waitFor(() => expect(dashboardService.getOwnedFarms).toHaveBeenCalledOnce());

    currentUser = null;
    currentToken = '';
    resolveOwnedFarms([]);
    await loadPromise;

    expect(authState.setUser).not.toHaveBeenCalled();
    expect(fixture.componentInstance.ownedFarmCards()).toEqual([]);
    expect(fixture.componentInstance['loading']()).toBe(false);
    expect(notifications.error).not.toHaveBeenCalled();
  });
});
