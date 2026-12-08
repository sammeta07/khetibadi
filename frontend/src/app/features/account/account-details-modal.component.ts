import { Component, EventEmitter, HostListener, Input, Output, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { AccountService } from '../../core/auth/account.service';
import { BiometricAuthService } from '../../core/auth/biometric-auth.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { AppUser } from '../../shared/models/domain.models';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';

@Component({
  selector: 'app-account-details-modal',
  standalone: true,
  imports: [ReactiveFormsModule, NormalizeTextDirective],
  template: `
    <div class="account-backdrop" role="presentation" (click)="close()">
      <section
        class="account-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-dialog-title"
        (click)="$event.stopPropagation()"
      >
        <header class="account-dialog-header">
          <h2 id="account-dialog-title">Account Details</h2>
          <button class="account-close" type="button" aria-label="Close" title="Close" (click)="close()">×</button>
        </header>

        <div class="account-dialog-body">
          <section class="account-section">
            <h3>Profile</h3>
            <label class="account-field">
              <span class="account-email-label">
                <span>Email</span>
                <small>🔒 Email cannot be changed</small>
              </span>
              <input type="email" [value]="user.email ?? ''" disabled />
            </label>
            <form [formGroup]="profileForm" (ngSubmit)="saveProfile()" class="account-form">
              <div class="account-fields-grid">
                <label class="account-field">
                  <span>Name</span>
                  <input type="text" formControlName="name" appNormalizeText autocomplete="name" />
                </label>
                <label class="account-field">
                  <span>Mobile Number</span>
                  <input type="tel" formControlName="mobile" autocomplete="tel" />
                </label>
              </div>
              @if (profileError()) {
                <p class="account-error" role="alert">{{ profileError() }}</p>
              }
              <button class="account-submit" type="submit" [disabled]="profileBusy()">
                {{ profileBusy() ? 'Saving…' : 'Save Profile' }}
              </button>
            </form>
          </section>

          <section class="account-section">
            <h3>Change Password</h3>
            <form [formGroup]="passwordForm" (ngSubmit)="updatePassword()" class="account-form">
              <label class="account-field">
                <span>Current Password</span>
                <span class="account-password">
                  <input
                    formControlName="currentPassword"
                    [type]="showCurrentPassword() ? 'text' : 'password'"
                    autocomplete="current-password"
                  />
                  <button
                    type="button"
                    [attr.aria-label]="showCurrentPassword() ? 'Hide current password' : 'Show current password'"
                    [attr.aria-pressed]="showCurrentPassword()"
                    (click)="toggleCurrentPassword()"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                      @if (showCurrentPassword()) {
                        <path d="m3 3 18 18" />
                      }
                    </svg>
                  </button>
                </span>
              </label>
              <div class="account-fields-grid">
                <label class="account-field">
                  <span>New Password</span>
                  <span class="account-password">
                    <input
                      formControlName="newPassword"
                      [type]="showNewPassword() ? 'text' : 'password'"
                      autocomplete="new-password"
                    />
                    <button
                      type="button"
                      [attr.aria-label]="showNewPassword() ? 'Hide new password' : 'Show new password'"
                      [attr.aria-pressed]="showNewPassword()"
                      (click)="toggleNewPassword()"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
                        <circle cx="12" cy="12" r="3" />
                        @if (showNewPassword()) {
                          <path d="m3 3 18 18" />
                        }
                      </svg>
                    </button>
                  </span>
                </label>
                <label class="account-field">
                  <span>Confirm New Password</span>
                  <span class="account-password">
                    <input
                      formControlName="confirmPassword"
                      [type]="showConfirmPassword() ? 'text' : 'password'"
                      autocomplete="new-password"
                    />
                    <button
                      type="button"
                      [attr.aria-label]="showConfirmPassword() ? 'Hide confirm password' : 'Show confirm password'"
                      [attr.aria-pressed]="showConfirmPassword()"
                      (click)="toggleConfirmPassword()"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
                        <circle cx="12" cy="12" r="3" />
                        @if (showConfirmPassword()) {
                          <path d="m3 3 18 18" />
                        }
                      </svg>
                    </button>
                  </span>
                </label>
              </div>
              @if (passwordError()) {
                <p class="account-error" role="alert">{{ passwordError() }}</p>
              }
              <button class="account-submit" type="submit" [disabled]="passwordBusy()">
                {{ passwordBusy() ? 'Updating…' : 'Update Password' }}
              </button>
            </form>
          </section>

          @if (biometricAuth.available() || biometricAuth.enabled()) {
            <label class="account-biometric">
              <span>
                <strong>Enable Fingerprint Unlock</strong>
                <small>Unlock this device with biometrics</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                [checked]="biometricAuth.enabled()"
                [disabled]="biometricBusy()"
                (change)="setBiometricLogin($event)"
              />
            </label>
          }
        </div>
      </section>
    </div>
  `,
  styleUrl: './account-details-modal.component.scss',
})
export class AccountDetailsModalComponent implements OnInit {
  @Input({ required: true }) user!: AppUser;
  @Output() closed = new EventEmitter<void>();

  private readonly account = inject(AccountService);
  private readonly authState = inject(AuthStateService);
  protected readonly biometricAuth = inject(BiometricAuthService);
  private readonly notifications = inject(NotificationService);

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
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      this.profileError.set('Enter a valid name and mobile number.');
      return;
    }

    this.profileBusy.set(true);
    try {
      const { name, mobile } = this.profileForm.getRawValue();
      const updatedUser = await this.account.updateProfile(name.trim(), mobile.trim());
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
      await this.account.changePassword(currentPassword, newPassword);
      this.passwordForm.reset();
      this.notifications.success('Password updated.');
    } catch (error) {
      this.passwordError.set(error instanceof Error ? error.message : 'Could not update your password.');
    } finally {
      this.passwordBusy.set(false);
    }
  }

  protected async setBiometricLogin(event: Event): Promise<void> {
    const enabled = (event.target as HTMLInputElement).checked;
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
      this.notifications.error(
        error instanceof Error ? error.message : 'Could not update Fingerprint Login. Try again.',
      );
    } finally {
      this.biometricBusy.set(false);
    }
  }
}
