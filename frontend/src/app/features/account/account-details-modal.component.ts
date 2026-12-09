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
          <h2 id="account-dialog-title">Account Settings</h2>
          <button class="account-close" type="button" aria-label="Close" title="Close" (click)="close()">×</button>
        </header>

        <div class="account-dialog-body">
          <!-- User Identity Summary Card -->
          <div class="account-identity-card">
            <div class="account-avatar" aria-hidden="true">{{ userInitials() }}</div>
            <div class="account-identity-info">
              <strong>{{ user.name }}</strong>
              <span>{{ user.mobile ? user.mobile + ' · ' : '' }}{{ user.email }}</span>
              <span class="account-role-badge">{{ activeRole() }}</span>
            </div>
          </div>

          <!-- Profile Section -->
          <section class="account-section">
            <h3>Profile Details</h3>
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
                  <span>Full Name *</span>
                  <input type="text" formControlName="name" appNormalizeText autocomplete="name" />
                </label>
                <label class="account-field">
                  <span>Mobile Number *</span>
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

          <!-- Security & Biometrics Section -->
          @if (biometricAuth.available() || biometricAuth.enabled()) {
            <section class="account-section">
              <h3>Security &amp; Biometrics</h3>
              <label class="account-biometric">
                <div class="biometric-label-group">
                  <span class="fingerprint-badge" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                      <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
                      <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
                      <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
                      <path d="M2 12a10 10 0 0 1 18-6" />
                      <path d="M2 16h.01" />
                      <path d="M21.8 16c.2-2 .131-5.354 0-6" />
                      <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
                      <path d="M8.65 22c.21-.66.45-1.32.57-2" />
                      <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
                    </svg>
                  </span>
                  <span>
                    <strong>Fingerprint Quick-Unlock</strong>
                    <small>Unlock KhetiBadi quickly using device biometrics</small>
                  </span>
                </div>
                <input
                  type="checkbox"
                  role="switch"
                  [checked]="biometricAuth.enabled()"
                  [disabled]="biometricBusy()"
                  (change)="setBiometricLogin($event)"
                />
              </label>
            </section>
          }

          <section class="account-section account-preferences">
            <h3>Account Preferences</h3>
            <button class="account-preference-row" type="button" (click)="workspaceRequested.emit()">
              <span>
                <strong>Manage Farm Workspace</strong>
                <small>Open your farm records and daily operations</small>
              </span>
              <span class="preference-chevron" aria-hidden="true">›</span>
            </button>
            <label class="account-notification-row">
              <span>
                <strong>Notifications</strong>
                <small>Show in-app success messages</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                [checked]="notifications.successNotificationsEnabled()"
                (change)="setSuccessNotifications($event)"
              />
            </label>
          </section>

          <!-- Change Password Section -->
          <section class="account-section account-section-last">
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
                  <span>Confirm Password</span>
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
              <button class="account-submit secondary" type="submit" [disabled]="passwordBusy()">
                {{ passwordBusy() ? 'Updating…' : 'Update Password' }}
              </button>
            </form>
          </section>

          <button class="account-signout-button" type="button" (click)="signOutRequested.emit()">
            <span aria-hidden="true">↪</span>
            Sign Out
          </button>
        </div>
      </section>
    </div>
  `,
  styleUrl: './account-details-modal.component.scss',
})
export class AccountDetailsModalComponent implements OnInit {
  @Input({ required: true }) user!: AppUser;
  @Output() closed = new EventEmitter<void>();
  @Output() workspaceRequested = new EventEmitter<void>();
  @Output() signOutRequested = new EventEmitter<void>();

  private readonly account = inject(AccountService);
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
    const parts = (this.user?.name || 'KB').trim().split(/\s+/);
    return parts
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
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