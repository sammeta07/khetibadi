import { Component, inject, OnInit } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { BiometricAuthService } from '../../../core/auth/biometric-auth.service';
import { CredentialStorageService } from '../../../core/auth/credential-storage.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { DigitsOnlyDirective } from '../../../shared/directives/digits-only.directive';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
import { AppUser } from '../../../shared/models/domain.models';
import { EnvironmentBadgeComponent } from '../../../shared/components/environment-badge.component';
import { LoginService } from './login.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    DigitsOnlyDirective,
    NormalizeTextDirective,
    EnvironmentBadgeComponent,
  ],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent implements OnInit {
  private readonly notifications = inject(NotificationService);
  private readonly loginService = inject(LoginService);
  private readonly authState = inject(AuthStateService);
  private readonly credentialStorage = inject(CredentialStorageService);
  protected readonly biometricAuth = inject(BiometricAuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly invitationEmail = this.route.snapshot.queryParamMap.get('email') ?? '';
  private readonly invitationToken = this.route.snapshot.queryParamMap.get('inviteToken');
  private readonly invitationId = this.route.snapshot.queryParamMap.get('invitationId');

  protected readonly form = new FormGroup({
    emailOrMobile: new FormControl(this.invitationEmail || this.authState.rememberedLogin, {
      nonNullable: true,
      validators: [Validators.required],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [],
    }),
    rememberMe: new FormControl(Boolean(this.authState.rememberedLogin), { nonNullable: true }),
  });
  protected readonly registerForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    email: new FormControl(this.invitationEmail, {
      nonNullable: true,
      validators: [Validators.required, Validators.email, Validators.maxLength(150)],
    }),
    mobile: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [],
    }),
    confirmPassword: new FormControl('', {
      nonNullable: true,
      validators: [],
    }),
  });
  protected mode: 'login' | 'register' = 'login';
  protected showLoginPassword = false;
  protected showRegisterPassword = false;
  protected showConfirmPassword = false;
  protected isSubmitting = false;
  protected isFingerprintLoading = false;
  protected errorMessage = '';
  protected successMessage = '';

  protected get authInProgress(): boolean {
    return this.isSubmitting || this.isFingerprintLoading;
  }

  ngOnInit(): void {
    void this.restoreRememberedCredentials().catch((error: unknown) => {
      console.error('Could not restore saved sign-in credentials.', error);
      this.notifications.error('Could not read saved sign-in details. Enter them manually.');
    });
    void this.biometricAuth.refreshAvailability().catch((error: unknown) => {
      console.warn('Could not check fingerprint availability.', error);
    });
  }

  protected async onLogin(): Promise<void> {
    this.errorMessage = '';
    this.successMessage = '';
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorMessage = 'Enter your email/mobile and password.';
      return;
    }

    this.isSubmitting = true;
    try {
      const value = this.form.getRawValue();
      const loginIdentifier = value.emailOrMobile.trim();
      this.authState.setRememberedLogin(loginIdentifier, value.rememberMe);
      const { login } = await this.loginService.login(
        loginIdentifier,
        value.password,
      );
      if (value.rememberMe) {
        try {
          await this.credentialStorage.save({
            identifier: loginIdentifier,
            password: value.password,
            rememberMe: true,
          });
        } catch (error) {
          console.error('Could not securely save remembered sign-in credentials.', error);
          this.notifications.error(
            'Signed in, but this device could not securely save the password for autofill.',
          );
        }
      } else {
        await this.credentialStorage.clear();
      }
      await this.applyAuthenticatedUser(login.token, login.user, value.rememberMe);
      this.notifications.success('Signed in successfully.');
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not connect to the server.';
    } finally {
      this.isSubmitting = false;
    }
  }

  protected async registerAccount(): Promise<void> {
    this.errorMessage = '';
    this.successMessage = '';
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      this.errorMessage = 'Complete all registration fields correctly.';
      return;
    }
    const value = this.registerForm.getRawValue();
    if (value.password !== value.confirmPassword) {
      this.errorMessage = 'Password and confirm password do not match.';
      this.registerForm.controls.confirmPassword.markAsTouched();
      return;
    }
    this.isSubmitting = true;
    try {
      const { registerAccount } = await this.loginService.registerAccount({
        name: value.name.trim(),
        email: value.email.trim(),
        mobile: value.mobile.trim(),
        password: value.password,
      });
      await this.applyAuthenticatedUser(registerAccount.token, registerAccount.user);
      this.notifications.success('Account created successfully.');
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not create account.';
    } finally {
      this.isSubmitting = false;
    }
  }

  protected async signInWithFingerprint(): Promise<void> {
    this.errorMessage = '';
    this.successMessage = '';
    this.isFingerprintLoading = true;
    try {
      const session = await this.biometricAuth.unlockSession();
      await this.applyAuthenticatedUser(session.token, session.user, false, false);
      this.notifications.success('Signed in with fingerprint.');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Fingerprint sign-in failed. Please try again.';
      this.errorMessage = /cancel|dismiss/i.test(message)
        ? 'Fingerprint sign-in was cancelled.'
        : message;
    } finally {
      this.isFingerprintLoading = false;
    }
  }

  protected setMode(mode: 'login' | 'register'): void {
    this.mode = mode;
    this.errorMessage = '';
    this.successMessage = '';
  }

  private async restoreRememberedCredentials(): Promise<void> {
    const credentials = await this.credentialStorage.load();
    if (!credentials) {
      return;
    }

    if (
      this.invitationEmail &&
      this.invitationEmail.trim().toLowerCase() !== credentials.identifier.trim().toLowerCase()
    ) {
      this.form.controls.rememberMe.setValue(false);
      return;
    }
    if (this.form.dirty) {
      return;
    }
    this.form.patchValue({
      emailOrMobile: credentials.identifier,
      password: credentials.password,
      rememberMe: credentials.rememberMe,
    });
  }

  private async applyAuthenticatedUser(
    token: string,
    user: AppUser,
    rememberMe = false,
    saveBiometricSession = true,
  ): Promise<void> {
    this.authState.setRememberMe(rememberMe);
    this.authState.setAccessToken(token);
    this.authState.setUser(user);
    if (saveBiometricSession) {
      try {
        await this.biometricAuth.saveSessionIfEnabled(token, user);
      } catch (error) {
        console.warn('Could not update the fingerprint-protected session.', error);
        this.notifications.error(
          'Signed in, but Fingerprint Login could not be updated. Check the setting in your profile.',
        );
      }
    }
    const activeFarmId =
      user.ownedFarms[0]?.id ??
      user.managedFarms[0]?.id ??
      user.workerFarms[0]?.id ??
      '';
    this.authState.setActiveFarmId(activeFarmId);
    await this.router.navigate(['/dashboard'], {
      queryParams: this.invitationToken
        ? {
            email: this.invitationEmail,
            inviteToken: this.invitationToken,
            invitationId: this.invitationId,
          }
        : undefined,
    });
  }

}
