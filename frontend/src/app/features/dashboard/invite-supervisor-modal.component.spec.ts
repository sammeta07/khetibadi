import { TestBed } from '@angular/core/testing';
import { Farm, FarmInvitation } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { DashboardService } from './dashboard.service';
import { InviteSupervisorModalComponent } from './invite-supervisor-modal.component';

const farm: Farm = {
  id: 'farm-1',
  farm_name: 'North Farm',
  location: null,
};

const invitation: FarmInvitation = {
  id: 'invitation-1',
  farm_id: farm.id,
  farm_name: farm.farm_name,
  location: farm.location,
  owner_name: 'Owner',
  owner_email: 'owner@example.test',
  owner_mobile: null,
  invited_by_name: 'Owner',
  invitee_email: 'supervisor@example.test',
  role: 'SUPERVISOR',
  status: 'PENDING',
  created_at: '2026-12-02',
  responded_at: null,
  token: null,
};

describe('InviteSupervisorModalComponent', () => {
  let dashboard: {
    getFarmInvitations: ReturnType<typeof vi.fn>;
    inviteSupervisor: ReturnType<typeof vi.fn>;
    revokeInvitation: ReturnType<typeof vi.fn>;
  };
  let notifications: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    dashboard = {
      getFarmInvitations: vi.fn().mockResolvedValue([]),
      inviteSupervisor: vi.fn(),
      revokeInvitation: vi.fn().mockResolvedValue(undefined),
    };
    notifications = { success: vi.fn(), error: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [InviteSupervisorModalComponent],
      providers: [
        { provide: DashboardService, useValue: dashboard },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();
  });

  async function createComponent() {
    const fixture = TestBed.createComponent(InviteSupervisorModalComponent);
    fixture.componentRef.setInput('farm', farm);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  it('emits success immediately and always clears the sending state', async () => {
    dashboard.inviteSupervisor.mockResolvedValue(invitation);
    const fixture = await createComponent();
    const component = fixture.componentInstance;
    const invitationSent = vi.fn();
    component.invitationSent.subscribe(invitationSent);
    component['form'].controls.email.setValue('supervisor@example.test');

    await component['submit']();

    expect(dashboard.inviteSupervisor).toHaveBeenCalledWith(farm.id, 'supervisor@example.test');
    expect(invitationSent).toHaveBeenCalledWith('supervisor@example.test');
    expect(notifications.success).toHaveBeenCalledWith(
      'Supervisor invited! They can accept it from their Invites tab.',
    );
    expect(component['busy']()).toBe(false);
    expect(component['form'].controls.email.value).toBe('');
  });

  it('shows an inline error and clears the sending state after failure', async () => {
    dashboard.inviteSupervisor.mockRejectedValue(new Error('Could not create invitation.'));
    const fixture = await createComponent();
    const component = fixture.componentInstance;
    component['form'].controls.email.setValue('supervisor@example.test');

    await component['submit']();
    fixture.detectChanges();

    expect(component['busy']()).toBe(false);
    expect(notifications.error).toHaveBeenCalledWith('Could not create invitation.');
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent)
      .toContain('Could not create invitation.');
  });
});
