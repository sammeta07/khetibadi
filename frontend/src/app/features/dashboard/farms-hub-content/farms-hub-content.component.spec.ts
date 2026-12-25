import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import type { FarmInvitation } from '../../../shared/models/invitation.models';
import { FarmsHubComponent } from '../farms-hub/farms-hub.component';
import { FarmsHubContentComponent } from './farms-hub-content.component';

describe('FarmsHubContentComponent', () => {
  it('loads owned farm summaries immediately on the owned route', async () => {
    const routeData = new BehaviorSubject({ hubTab: 'owned' });
    const hub = {
      loading: signal(false),
      chunkActions: signal([]),
      farmListTab: signal<'owned' | 'supervised'>('owned'),
      loadDashboard: vi.fn(),
      loadInvitations: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [FarmsHubContentComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            data: routeData.asObservable(),
            snapshot: {
              data: { hubTab: 'owned' },
              url: [{ path: 'owned' }],
            },
          },
        },
        { provide: FarmsHubComponent, useValue: hub },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmsHubContentComponent);
    const component = fixture.componentInstance;
    component.ngOnInit();

    expect(component['activeTab']()).toBe('owned');
    expect(hub.loadDashboard).toHaveBeenCalledOnce();
    expect(hub.loadDashboard).toHaveBeenCalledWith(false, 'owned');
    expect(hub.loadInvitations).not.toHaveBeenCalled();

    fixture.destroy();
  });

  it('updates the active tab from route data and formats assigned chunk labels', async () => {
    const routeData = new BehaviorSubject({ hubTab: 'supervised' });
    const hub = {
      loading: signal(false),
      chunkActions: signal([]),
      farmListTab: signal<'owned' | 'supervised'>('owned'),
      loadDashboard: vi.fn(),
      loadInvitations: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [FarmsHubContentComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            data: routeData.asObservable(),
            snapshot: {
              data: { hubTab: 'supervised' },
              url: [{ path: 'supervised' }],
            },
          },
        },
        { provide: FarmsHubComponent, useValue: hub },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmsHubContentComponent);
    const component = fixture.componentInstance;
    component.ngOnInit();

    expect(component['activeTab']()).toBe('supervised');
    expect(hub.loadDashboard).toHaveBeenCalledOnce();
    expect(hub.loadDashboard).toHaveBeenCalledWith(false, 'supervised');
    routeData.next({ hubTab: 'owned' });
    expect(component['activeTab']()).toBe('owned');
    expect(hub.loadDashboard).toHaveBeenLastCalledWith(false, 'owned');
    routeData.next({ hubTab: 'supervised' });
    expect(component['activeTab']()).toBe('supervised');
    expect(hub.loadDashboard).toHaveBeenLastCalledWith(false, 'supervised');
    routeData.next({ hubTab: 'invitations' });
    expect(component['activeTab']()).toBe('invitations');
    expect(hub.loadInvitations).toHaveBeenCalledOnce();
    const invitation: FarmInvitation = {
      id: 'invitation-1',
      farm_id: 'farm-1',
      farm_name: 'Farm',
      location: null,
      owner_name: 'Owner',
      owner_email: null,
      owner_mobile: null,
      invited_by_name: 'Owner',
      invitee_email: null,
      invitee_mobile: null,
      invitee_name: null,
      assigned_chunks: [
        { id: 'chunk-1', chunk_code: 'C1', area_size: 1 },
        { id: 'chunk-2', chunk_code: 'C2', area_size: 2 },
      ],
      role: 'SUPERVISOR',
      status: 'PENDING',
      created_at: '2026-12-17T00:00:00Z',
      responded_at: null,
      token: null,
    };
    expect(component['assignedChunkLabel'](invitation)).toBe('C1, C2');

    fixture.destroy();
  });
});
