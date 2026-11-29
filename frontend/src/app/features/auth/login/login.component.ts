import { Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { AutofocusDirective } from '../../../shared/directives/autofocus.directive';
import { AppUser } from '../../../shared/models/domain.models';
import { LoginService } from './login.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, AutofocusDirective],
  templateUrl: './login.component.html',
})
export class LoginComponent {
  private readonly graphql = inject(GraphqlService);
  private readonly loginService = inject(LoginService);
  private readonly authState = inject(AuthStateService);
  private readonly router = inject(Router);

  protected readonly form = new FormGroup({
    emailOrMobile: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(10), Validators.maxLength(72)],
    }),
    endpoint: new FormControl(this.graphql.endpoint, { nonNullable: true }),
  });
  protected readonly registerForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email, Validators.maxLength(150)],
    }),
    mobile: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\+[1-9]\d{7,14}$/)],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(10), Validators.maxLength(72)],
    }),
    confirmPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });
  protected mode: 'login' | 'register' = 'login';
  protected busy = false;
  protected errorMessage = '';
  protected successMessage = '';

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
      const { login } = await this.loginService.login(
        value.emailOrMobile.trim(),
        value.password,
      );
      await this.applyAuthenticatedUser(login.token, login.user);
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
      await this.applyAuthenticatedUser(registerAccount.token, registerAccount.user);
      await this.router.navigate(['/owner/register']);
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

  private async applyAuthenticatedUser(token: string, user: AppUser): Promise<void> {
    this.authState.setAccessToken(token);
    this.authState.setUser(user);
    const activeFarmId =
      user.ownedFarms[0]?.id ??
      user.managedFarms[0]?.id ??
      user.workerFarms[0]?.id ??
      '';
    this.authState.setActiveFarmId(activeFarmId);
    await this.router.navigate([
      user.ownedFarms.length
        ? '/dashboard'
        : user.managedFarms.length || user.workerFarms.length
          ? '/entries'
          : '/owner/register',
    ]);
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
