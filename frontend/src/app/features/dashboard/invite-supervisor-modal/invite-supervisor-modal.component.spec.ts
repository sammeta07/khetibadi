import { TestBed } from '@angular/core/testing';
import { Farm } from '../../../shared/models/farm.models';
import { NotificationService } from '../../../core/notifications/notification.service';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import { InviteSupervisorModalComponent } from './invite-supervisor-modal.component';

const farm: Farm = {
  id: 'farm-1',
  farm_name: 'North Farm',
  location: null,
};

describe('InviteSupervisorModalComponent', () => {
  let dashboard: {
    inviteSupervisor: ReturnType<typeof vi.fn>;
  };
  let notifications: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    dashboard = {
      inviteSupervisor: vi.fn(),
    };
    notifications = { success: vi.fn(), error: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [InviteSupervisorModalComponent],
      providers: [
        { provide: FarmsDataService, useValue: dashboard },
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

  it('invites a supervisor with farm-wide access and clears the sending state', async () => {
    dashboard.inviteSupervisor.mockResolvedValue({});
    const fixture = await createComponent();
    const component = fixture.componentInstance;
    const invitationSent = vi.fn();
    component.invitationSent.subscribe(invitationSent);
    component['form'].controls.contact.setValue('supervisor@example.test');

    await component['submit']();

    expect(dashboard.inviteSupervisor).toHaveBeenCalledWith(farm.id, {
      email: 'supervisor@example.test',
      mobile: null,
      name: null,
    });
    expect(invitationSent).toHaveBeenCalledWith('supervisor@example.test');
    expect(notifications.success).toHaveBeenCalledWith(
      'Supervisor invited! They can accept it from the Invitations tab.',
    );
    expect(fixture.nativeElement.textContent).not.toContain('Existing invitations');
    expect(component['busy']()).toBe(false);
    expect(component['form'].controls.contact.value).toBe('');
    expect(fixture.nativeElement.textContent).toContain('full farm-level operational access');
    expect(fixture.nativeElement.textContent).not.toContain('Assign active chunks');
  });

  it('shows an inline error and clears the sending state after failure', async () => {
    dashboard.inviteSupervisor.mockRejectedValue(new Error('Could not create invitation.'));
    const fixture = await createComponent();
    const component = fixture.componentInstance;
    component['form'].controls.contact.setValue('supervisor@example.test');

    await component['submit']();
    fixture.detectChanges();

    expect(component['busy']()).toBe(false);
    expect(notifications.error).toHaveBeenCalledWith('Could not create invitation.');
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent)
      .toContain('Could not create invitation.');
  });

  it('rejects invalid email or mobile contacts before sending', async () => {
    const fixture = await createComponent();
    const component = fixture.componentInstance;
    component['form'].controls.contact.setValue('not a contact');

    await component['submit']();
    fixture.detectChanges();

    expect(dashboard.inviteSupervisor).not.toHaveBeenCalled();
    expect(component['submitError']()).toBe('Enter a valid email address or mobile number.');
    expect(component['busy']()).toBe(false);
  });
});
