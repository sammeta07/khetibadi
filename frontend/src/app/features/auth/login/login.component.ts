import { Component, inject, OnInit } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { AutofocusDirective } from '../../../shared/directives/autofocus.directive';
import { DigitsOnlyDirective } from '../../../shared/directives/digits-only.directive';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
import { AppUser } from '../../../shared/models/domain.models';
import { LoginService } from './login.service';

interface PasswordCredentialValue extends Credential {
  readonly password: string;
}

interface PasswordCredentialConstructor {
  new (data: { id: string; password: string }): PasswordCredentialValue;
}

interface PasswordCredentialRequest extends CredentialRequestOptions {
  password: boolean;
}

const isPasswordCredential = (
  credential: Credential | null,
): credential is PasswordCredentialValue =>
  credential !== null &&
  'password' in credential &&
  typeof (credential as Credential & { password?: unknown }).password === 'string';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, AutofocusDirective, DigitsOnlyDirective, NormalizeTextDirective],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent implements OnInit {
  private readonly graphql = inject(GraphqlService);
  private readonly loginService = inject(LoginService);
  private readonly authState = inject(AuthStateService);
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
    rememberMe: new FormControl(this.authState.rememberMe, { nonNullable: true }),
    endpoint: new FormControl(this.graphql.endpoint, { nonNullable: true }),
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
  protected busy = false;
  protected errorMessage = '';
  protected successMessage = '';

  ngOnInit(): void {
    if (this.form.controls.rememberMe.value) {
      void this.restorePasswordCredential();
    }
  }

  protected async signIn(): Promise<void> {
    this.errorMessage = '';
    this.successMessage = '';
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorMessage = 'Enter your email/mobile and password.';
      return;
    }

    this.busy = true;
    try {
      const value = this.form.getRawValue();
      const loginIdentifier = value.emailOrMobile.trim();
      const { login } = await this.loginService.login(
        loginIdentifier,
        value.password,
      );
      if (value.rememberMe) {
        this.authState.rememberLogin(loginIdentifier);
        await this.storePasswordCredential(loginIdentifier, value.password);
      } else {
        this.authState.clearRememberedLogin();
        await this.preventCredentialAutofill();
      }
      await this.applyAuthenticatedUser(login.token, login.user, value.rememberMe);
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not connect to the server.';
    } finally {
      this.busy = false;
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
    this.busy = true;
    try {
      const { registerAccount } = await this.loginService.registerAccount({
        name: value.name.trim(),
        email: value.email.trim(),
        mobile: value.mobile.trim(),
        password: value.password,
      });
      this.authState.clearRememberedLogin();
      await this.applyAuthenticatedUser(registerAccount.token, registerAccount.user);
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not create account.';
    } finally {
      this.busy = false;
    }
  }

  protected setMode(mode: 'login' | 'register'): void {
    this.mode = mode;
    this.errorMessage = '';
    this.successMessage = '';
  }

  protected rememberMeChanged(event: Event): void {
    if (!(event.target as HTMLInputElement).checked) {
      this.authState.clearRememberedLogin();
      this.form.controls.password.reset('');
      void this.preventCredentialAutofill();
    }
  }

  private async applyAuthenticatedUser(
    token: string,
    user: AppUser,
    remember = false,
  ): Promise<void> {
    this.authState.setAccessToken(token, remember);
    this.authState.setUser(user, remember);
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

  private async restorePasswordCredential(): Promise<void> {
    if (!navigator.credentials) {
      return;
    }
    try {
      const credential = await (
        navigator.credentials as CredentialsContainer & {
          get(options: PasswordCredentialRequest): Promise<Credential | null>;
        }
      ).get({ password: true, mediation: 'optional' });
      if (!isPasswordCredential(credential)) {
        return;
      }
      const expectedLogin = this.invitationEmail || this.authState.rememberedLogin;
      if (
        expectedLogin &&
        credential.id.trim().toLowerCase() !== expectedLogin.trim().toLowerCase()
      ) {
        return;
      }
      if (!this.invitationEmail) {
        this.form.controls.emailOrMobile.setValue(credential.id);
      }
      this.form.controls.password.setValue(credential.password);
    } catch (error) {
      console.warn('Could not restore saved login credentials from the browser.', error);
      this.errorMessage = 'Could not load saved credentials. Enter your password to continue.';
    }
  }

  private async storePasswordCredential(loginIdentifier: string, password: string): Promise<void> {
    const PasswordCredential = (
      window as Window & { PasswordCredential?: PasswordCredentialConstructor }
    ).PasswordCredential;
    if (!navigator.credentials || !PasswordCredential) {
      console.warn('This browser does not support saved password autofill.');
      return;
    }
    try {
      const credential = new PasswordCredential({ id: loginIdentifier, password });
      await navigator.credentials.store(credential);
    } catch (error) {
      console.warn('Could not save login credentials in the browser password manager.', error);
      this.errorMessage = 'Signed in, but the browser could not save your password.';
    }
  }

  private async preventCredentialAutofill(): Promise<void> {
    if (!navigator.credentials) {
      return;
    }
    try {
      await navigator.credentials.preventSilentAccess();
    } catch (error) {
      console.warn('Could not update browser credential autofill settings.', error);
    }
  }

  protected saveEndpoint(): void {
    const endpoint = this.form.controls.endpoint.value.trim();
    try {
      const url = new URL(endpoint);
      if (!['http:', 'https:'].includes(url.protocol) || !url.pathname.endsWith('/graphql')) {
        throw new Error('Use an HTTP(S) URL ending in /graphql.');
      }
      this.graphql.saveEndpoint(endpoint);
      this.successMessage = 'Server address saved.';
      this.errorMessage = '';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Invalid server address.';
    }
  }
}
