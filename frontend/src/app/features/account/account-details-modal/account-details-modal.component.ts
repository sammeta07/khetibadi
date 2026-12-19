import { Component, EventEmitter, HostListener, Input, Output, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { BiometricAuthService } from '../../../core/auth/biometric-auth.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import type { AppUser } from '../../../shared/models/user.models';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
import { AccountDetailsModalService } from './account-details-modal.service';
import type { ChangeAccountPasswordInput, UpdateAccountProfileInput } from './account-details-modal.models';

@Component({
  selector: 'app-account-details-modal',
  standalone: true,
  imports: [ReactiveFormsModule, NormalizeTextDirective],
  templateUrl: './account-details-modal.component.html',
  styleUrl: './account-details-modal.component.scss',
})
export class AccountDetailsModalComponent implements OnInit {
  @Input({ required: true }) user!: AppUser;
  @Output() closed = new EventEmitter<void>();
  @Output() workspaceRequested = new EventEmitter<void>();
  @Output() signOutRequested = new EventEmitter<void>();

  private readonly account = inject(AccountDetailsModalService);
  protected readonly authState = inject(AuthStateService);
  protected readonly biometricAuth = inject(BiometricAuthService);
  protected readonly notifications = inject(NotificationService);

  protected readonly profileBusy = signal(false);
  protected readonly passwordBusy = signal(false);
  protected readonly biometricBusy = signal(false);
  protected readonly profileError = signal('');
  protected readonly passwordError = signal('');
  protected readonly showCurrentPassword = signal(false);
  protected readonly showNewPassword = signal(false);
  protected readonly showConfirmPassword = signal(false);

  protected readonly profileForm = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] }),
    mobile: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\+?[\d\s()-]{8,20}$/)],
    }),
  });

  protected readonly passwordForm = new FormGroup({
    currentPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    newPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    confirmPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  ngOnInit(): void {
    this.profileForm.setValue({
      name: this.user.name,
      mobile: this.user.mobile ?? '',
    });
  }

  protected userInitials(): string {
    const parts = (this.user?.name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) {
      return 'KB';
    }
    return parts
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('');
  }

  protected activeRole(): string {
    return this.authState.activeFarm()?.role.toUpperCase() ?? 'ACCOUNT';
  }

  protected setSuccessNotifications(event: Event): void {
    this.notifications.setSuccessNotificationsEnabled((event.target as HTMLInputElement).checked);
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close();
  }

  protected close(): void {
    this.profileError.set('');
    this.passwordError.set('');
    this.showCurrentPassword.set(false);
    this.showNewPassword.set(false);
    this.showConfirmPassword.set(false);
    this.closed.emit();
  }

  protected toggleCurrentPassword(): void {
    this.showCurrentPassword.update((visible) => !visible);
  }

  protected toggleNewPassword(): void {
    this.showNewPassword.update((visible) => !visible);
  }

  protected toggleConfirmPassword(): void {
    this.showConfirmPassword.update((visible) => !visible);
  }

  protected async saveProfile(): Promise<void> {
    this.profileError.set('');
    if (this.profileBusy()) {
      return;
    }
    const { name, mobile } = this.profileForm.getRawValue();
    const trimmedName = name.trim();
    const trimmedMobile = mobile.trim();
    if (this.profileForm.invalid || !trimmedName || !trimmedMobile) {
      this.profileForm.markAllAsTouched();
      this.profileError.set('Enter a valid name and mobile number.');
      return;
    }

    this.profileBusy.set(true);
    try {
      const input: UpdateAccountProfileInput = { name: trimmedName, mobile: trimmedMobile };
      const updatedUser = await this.account.updateProfile(input);
      this.authState.setUser(updatedUser);
      this.notifications.success('Profile updated.');
    } catch (error) {
      this.profileError.set(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally {
      this.profileBusy.set(false);
    }
  }

  protected async updatePassword(): Promise<void> {
    this.passwordError.set('');
    if (this.passwordBusy()) {
      return;
    }
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      this.passwordError.set('Complete all password fields.');
      return;
    }
    const { currentPassword, newPassword, confirmPassword } = this.passwordForm.getRawValue();
    if (newPassword !== confirmPassword) {
      this.passwordError.set('New passwords do not match.');
      this.passwordForm.controls.confirmPassword.markAsTouched();
      return;
    }

    this.passwordBusy.set(true);
    try {
      const input: ChangeAccountPasswordInput = { currentPassword, newPassword };
      await this.account.changePassword(input);
      this.passwordForm.reset();
      this.showCurrentPassword.set(false);
      this.showNewPassword.set(false);
      this.showConfirmPassword.set(false);
      this.notifications.success('Password updated.');
    } catch (error) {
      this.passwordError.set(error instanceof Error ? error.message : 'Could not update your password.');
    } finally {
      this.passwordBusy.set(false);
    }
  }

  protected async setBiometricLogin(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const enabled = input.checked;
    this.biometricBusy.set(true);
    try {
      if (enabled) {
        const user = this.authState.user();
        const token = this.authState.accessToken;
        if (!user || !token) {
          throw new Error('Sign in before enabling Fingerprint Login.');
        }
        await this.biometricAuth.enableForSession(token, user);
        this.notifications.success('Fingerprint Login enabled.');
      } else {
        await this.biometricAuth.disable();
        this.notifications.success('Fingerprint Login disabled.');
      }
    } catch (error) {
      input.checked = this.biometricAuth.enabled();
      this.notifications.error(
        error instanceof Error ? error.message : 'Could not update Fingerprint Login. Try again.',
      );
    } finally {
      this.biometricBusy.set(false);
    }
  }
}