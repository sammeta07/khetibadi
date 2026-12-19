import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, defer, finalize, firstValueFrom, of, switchMap, tap } from 'rxjs';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { BiometricAuthService, isJwtExpired } from '../../../core/auth/biometric-auth.service';
import { CredentialStorageService } from '../../../core/auth/credential-storage.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { DigitsOnlyDirective } from '../../../shared/directives/digits-only.directive';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
import { AppUser } from '../../../shared/models/user.models';
import { defaultMyFarmsTab } from '../../../shared/utils/my-farms-tab.util';
import { EnvironmentBadgeComponent } from '../../../shared/components/environment-badge/environment-badge.component';
import type { LoginResponse } from './login.models';
import { LoginService } from './login.service';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';

const invalidCredentialsMessage = 'Email/mobile or password is incorrect.';

function safeReturnUrl(value: string | null): string | null {
  return value !== null &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.startsWith('/login')
    ? value
    : null;
}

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
  private readonly biometricAuth = inject(BiometricAuthService);
  private readonly farmsDataService = inject(FarmsDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
  private readonly invitationEmail = this.route.snapshot.queryParamMap.get('email') ?? '';
  private readonly invitationToken = this.route.snapshot.queryParamMap.get('inviteToken');
  private readonly invitationId = this.route.snapshot.queryParamMap.get('invitationId');
  private isRegisterRequestPending = false;

  protected readonly form = new FormGroup({
    emailOrMobile: new FormControl(this.invitationEmail || this.authState.rememberedLogin, {
      nonNullable: true,
      validators: [Validators.required],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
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
      validators: [Validators.required, Validators.minLength(6)],
    }),
    confirmPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });
  protected isCreateAccountOpen = false;
  protected showLoginPassword = false;
  protected showRegisterPassword = false;
  protected showConfirmPassword = false;
  protected isSubmitting = false;
  protected errorMessage = '';
  protected successMessage = '';

  protected get authInProgress(): boolean {
    return this.isSubmitting || this.isRegisterRequestPending;
  }

  ngOnInit(): void {
    void this.restoreRememberedCredentials().catch((error: unknown) => {
      console.error('Could not restore saved sign-in credentials.', error);
      this.notifications.error('Could not read saved sign-in details. Enter them manually.');
    });
  }

  protected async onLogin(): Promise<void> {
    if (this.authInProgress) {
      return;
    }
    this.errorMessage = '';
    this.successMessage = '';
    const value = this.form.getRawValue();
    const loginIdentifier = value.emailOrMobile.trim();
    if (this.form.invalid || !loginIdentifier) {
      this.form.markAllAsTouched();
      this.errorMessage = 'Enter your email/mobile and password.';
      return;
    }

    this.isSubmitting = true;
    this.authState.setRememberedLogin(loginIdentifier, value.rememberMe);

    await firstValueFrom(
      defer(() => this.loginService.login(loginIdentifier, value.password)).pipe(
        tap((response) => {
          if (!response?.login) {
            throw new Error(invalidCredentialsMessage);
          }
        }),
        switchMap(({ login }) =>
          this.finishLogin(login, loginIdentifier, value.password, value.rememberMe),
        ),
        catchError((error: unknown) => {
          this.isSubmitting = false;
          this.errorMessage = error instanceof Error
            ? error.message
            : 'Could not connect to the server.';
          if (this.errorMessage === invalidCredentialsMessage) {
            this.notifications.error(invalidCredentialsMessage);
          }
          this.changeDetector.detectChanges();
          return of(undefined);
        }),
        finalize(() => {
          this.isSubmitting = false;
          this.changeDetector.markForCheck();
        }),
      ),
    );
  }

  private async finishLogin(
    login: LoginResponse['login'],
    loginIdentifier: string,
    password: string,
    rememberMe: boolean,
  ): Promise<void> {
    if (rememberMe) {
      try {
        await this.credentialStorage.save({
          identifier: loginIdentifier,
          password,
          rememberMe: true,
        });
      } catch (error) {
        console.error('Could not securely save remembered sign-in credentials.', error);
      }
    } else {
      try {
        await this.credentialStorage.clear();
      } catch (error) {
        console.warn('Could not clear remembered sign-in credentials.', error);
      }
    }
    await this.applyAuthenticatedUser(login.token, login.user, rememberMe);
  }

  protected async registerAccount(): Promise<void> {
    if (this.authInProgress) {
      return;
    }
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
    this.isRegisterRequestPending = true;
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
      const message = error instanceof Error ? error.message : 'Could not create account.';
      if (this.isCreateAccountOpen) {
        this.errorMessage = message;
      } else {
        this.notifications.error(message);
      }
    } finally {
      this.isSubmitting = false;
      this.isRegisterRequestPending = false;
    }
  }

  protected openCreateAccount(): void {
    this.errorMessage = '';
    this.successMessage = '';
    this.isCreateAccountOpen = true;
  }

  protected closeCreateAccount(): void {
    this.isCreateAccountOpen = false;
    this.errorMessage = '';
    this.successMessage = '';
    this.isSubmitting = false;
    this.showRegisterPassword = false;
    this.showConfirmPassword = false;
    this.registerForm.reset({
      name: '',
      email: this.invitationEmail,
      mobile: '',
      password: '',
      confirmPassword: '',
    });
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
    verifyExistingSession = false,
  ): Promise<void> {
    if (isJwtExpired(token)) {
      throw new Error('The sign-in session is invalid or expired. Please sign in again.');
    }

    this.authState.setRememberMe(rememberMe);
    this.authState.setAccessToken(token);
    this.authState.setUser(user);
    this.biometricAuth.clearBiometricPending();
    if (verifyExistingSession) {
      try {
        const verifiedUser = await this.farmsDataService.refreshCurrentUser();
        if (verifiedUser.id !== user.id || this.authState.accessToken !== token) {
          throw new Error('The saved session could not be verified. Please sign in again.');
        }
      } catch (error) {
        this.authState.clear();
        throw error;
      }
    }
    if (saveBiometricSession) {
      try {
        await this.biometricAuth.saveSessionIfEnabled(token, user);
      } catch (error) {
        console.warn('Could not update the fingerprint-protected session.', error);
      }
    }
    const activeFarmId =
      user.ownedFarms[0]?.id ??
      user.managedFarms[0]?.id ??
      user.workerFarms[0]?.id ??
      '';
    this.authState.setActiveFarmId(activeFarmId);
    this.authState.markAuthenticatedSessionReady();
    const returnUrl = safeReturnUrl(this.returnUrl);
    if (returnUrl) {
      await this.router.navigateByUrl(returnUrl, { replaceUrl: true });
    } else {
      await this.router.navigate(['/farms', 'my-farms', defaultMyFarmsTab(user)], {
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
}