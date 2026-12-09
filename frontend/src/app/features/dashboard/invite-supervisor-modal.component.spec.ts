import { TestBed } from '@angular/core/testing';
import { Farm } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { DashboardService } from './dashboard.service';
import { InviteSupervisorModalComponent } from './invite-supervisor-modal.component';

const farm: Farm = {
  id: 'farm-1',
  farm_name: 'North Farm',
  location: null,
};

describe('InviteSupervisorModalComponent', () => {
  let dashboard: {
    inviteSupervisor: ReturnType<typeof vi.fn>;
    getFarmChunks: ReturnType<typeof vi.fn>;
  };
  let notifications: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    dashboard = {
      inviteSupervisor: vi.fn(),
      getFarmChunks: vi.fn().mockResolvedValue([
        { id: 'chunk-1', chunkCode: 'C1', areaSize: 1.5 },
      ]),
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
    dashboard.inviteSupervisor.mockResolvedValue({});
    const fixture = await createComponent();
    const component = fixture.componentInstance;
    const invitationSent = vi.fn();
    component.invitationSent.subscribe(invitationSent);
    component['form'].controls.contact.setValue('supervisor@example.test');
    component['selectedChunkIds'].set(new Set(['chunk-1']));

    await component['submit']();

    expect(dashboard.inviteSupervisor).toHaveBeenCalledWith(farm.id, {
      email: 'supervisor@example.test',
      mobile: null,
      name: null,
      chunkIds: ['chunk-1'],
    });
    expect(invitationSent).toHaveBeenCalledWith('supervisor@example.test');
    expect(notifications.success).toHaveBeenCalledWith(
      'Supervisor invited! They can accept it from the Invitations tab.',
    );
    expect(fixture.nativeElement.textContent).not.toContain('Existing invitations');
    expect(component['busy']()).toBe(false);
    expect(component['form'].controls.contact.value).toBe('');
  });

  it('shows an inline error and clears the sending state after failure', async () => {
    dashboard.inviteSupervisor.mockRejectedValue(new Error('Could not create invitation.'));
    const fixture = await createComponent();
    const component = fixture.componentInstance;
    component['form'].controls.contact.setValue('supervisor@example.test');
    component['selectedChunkIds'].set(new Set(['chunk-1']));

    await component['submit']();
    fixture.detectChanges();

    expect(component['busy']()).toBe(false);
    expect(notifications.error).toHaveBeenCalledWith('Could not create invitation.');
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent)
      .toContain('Could not create invitation.');
  });
});
