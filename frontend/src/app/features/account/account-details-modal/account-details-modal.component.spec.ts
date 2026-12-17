import { TestBed } from '@angular/core/testing';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { BiometricAuthService } from '../../../core/auth/biometric-auth.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import type { AppUser } from '../../../shared/models/domain.models';
import { AccountDetailsModalService } from './account-details-modal.service';
import { AccountDetailsModalComponent } from './account-details-modal.component';

const user: AppUser = {
  id: '7',
  name: 'Asha Rao',
  mobile: '+919876543210',
  email: 'asha@example.test',
  ownedFarms: [],
  managedFarms: [],
  workerFarms: [],
  farmMemberships: [],
};

describe('AccountDetailsModalComponent', () => {
  it('keeps email disabled and updates the editable profile fields', async () => {
    const updatedUser = { ...user, name: 'Asha Devi', mobile: '+919999999999' };
    const account = {
      updateProfile: vi.fn().mockResolvedValue(updatedUser),
      changePassword: vi.fn(),
    };
    const authState = { setUser: vi.fn(), activeFarm: () => null };
    const notifications = {
      success: vi.fn(),
      error: vi.fn(),
      successNotificationsEnabled: () => true,
      setSuccessNotificationsEnabled: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [AccountDetailsModalComponent],
      providers: [
        { provide: AccountDetailsModalService, useValue: account },
        { provide: AuthStateService, useValue: authState },
        {
          provide: BiometricAuthService,
          useValue: {
            available: () => false,
            enabled: () => false,
          },
        },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AccountDetailsModalComponent);
    fixture.componentRef.setInput('user', user);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.account-eyebrow')).toBeNull();
    expect(fixture.nativeElement.querySelector('.account-dialog-header h2')?.textContent?.trim())
      .toBe('Account Settings');
    expect(fixture.nativeElement.querySelectorAll('.account-fields-grid')).toHaveLength(2);
    const email = fixture.nativeElement.querySelector('input[type="email"]') as HTMLInputElement;
    expect(email.disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Email cannot be changed');

    const component = fixture.componentInstance;
    component['profileForm'].setValue({ name: 'Asha Devi', mobile: '+919999999999' });
    await component['saveProfile']();

    expect(account.updateProfile).toHaveBeenCalledWith({
      name: 'Asha Devi',
      mobile: '+919999999999',
    });
    expect(authState.setUser).toHaveBeenCalledWith(updatedUser);
    expect(component['profileBusy']()).toBe(false);
    expect(notifications.success).toHaveBeenCalledWith('Profile updated.');
  });

  it('always clears the password submission state after a failed update', async () => {
    const account = {
      updateProfile: vi.fn(),
      changePassword: vi.fn().mockRejectedValue(new Error('Current password is incorrect.')),
    };
    await TestBed.configureTestingModule({
      imports: [AccountDetailsModalComponent],
      providers: [
        { provide: AccountDetailsModalService, useValue: account },
        { provide: AuthStateService, useValue: { setUser: vi.fn(), activeFarm: () => null } },
        {
          provide: BiometricAuthService,
          useValue: { available: () => false, enabled: () => false },
        },
        {
          provide: NotificationService,
          useValue: {
            success: vi.fn(),
            error: vi.fn(),
            successNotificationsEnabled: () => true,
            setSuccessNotificationsEnabled: vi.fn(),
          },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AccountDetailsModalComponent);
    fixture.componentRef.setInput('user', user);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component['passwordForm'].setValue({
      currentPassword: 'wrong-password',
      newPassword: 'new-password',
      confirmPassword: 'new-password',
    });

    await component['updatePassword']();
    fixture.detectChanges();

    expect(component['passwordBusy']()).toBe(false);
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent)
      .toContain('Current password is incorrect.');
  });
});
