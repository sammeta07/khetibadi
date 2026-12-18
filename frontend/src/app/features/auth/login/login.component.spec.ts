import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { BiometricAuthService } from '../../../core/auth/biometric-auth.service';
import { CredentialStorageService } from '../../../core/auth/credential-storage.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import { LoginService } from './login.service';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  it('shows sign-in by default and opens a registration dialog that only closes from its button', async () => {
    const fixture = await createFixture({
      login: vi.fn(),
      registerAccount: vi.fn(),
    });
    const component = fixture.componentInstance;

    expect(fixture.nativeElement.querySelector('[role="tab"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('.auth-card form')).not.toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Quick Unlock with Fingerprint');
    const rememberMe = fixture.nativeElement.querySelector(
      '.remember-me input',
    ) as HTMLInputElement;
    expect(rememberMe).not.toBeNull();
    rememberMe.click();
    fixture.detectChanges();
    expect(component['form'].controls.rememberMe.value).toBe(true);
    expect(component['isCreateAccountOpen']).toBe(false);

    const createAccountLink = fixture.nativeElement.querySelector(
      'button.button-secondary',
    ) as HTMLButtonElement;
    createAccountLink.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="dialog"]')).not.toBeNull();

    const backdrop = fixture.nativeElement.querySelector('.create-account-backdrop') as HTMLElement;
    backdrop.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(component['isCreateAccountOpen']).toBe(true);

    component['errorMessage'] = 'Registration failed.';
    component['successMessage'] = 'Account created.';
    component['showRegisterPassword'] = true;
    component['isSubmitting'] = true;
    component['registerForm'].controls.name.markAsTouched();
    fixture.detectChanges();
    const closeButton = fixture.nativeElement.querySelector(
      '.create-account-close',
    ) as HTMLButtonElement;
    closeButton.click();
    fixture.detectChanges();

    expect(component['isCreateAccountOpen']).toBe(false);
    expect(component['errorMessage']).toBe('');
    expect(component['successMessage']).toBe('');
    expect(component['isSubmitting']).toBe(false);
    expect(component['showRegisterPassword']).toBe(false);
    expect(component['registerForm'].pristine).toBe(true);
    expect(component['registerForm'].controls.name.untouched).toBe(true);
  });

  it('resets the sign-in button after an API error', async () => {
    const loginService = {
      login: vi.fn().mockRejectedValue(new Error('Could not connect to the server.')),
      registerAccount: vi.fn(),
    };
    const fixture = await createFixture(loginService);
    const component = fixture.componentInstance;
    component['form'].setValue({
      emailOrMobile: 'person@example.com',
      password: 'password',
      rememberMe: false,
    });

    await component['onLogin']();
    fixture.detectChanges();

    const submitButton = fixture.nativeElement.querySelector(
      'form button[type="submit"]',
    ) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(false);
    expect(submitButton.textContent).toContain('Sign In');
  });

  it('resets the sign-in button when the API returns no login payload', async () => {
    const loginService = {
      login: vi.fn().mockResolvedValue({ login: null }),
      registerAccount: vi.fn(),
    };
    const fixture = await createFixture(loginService);
    const component = fixture.componentInstance;
    component['form'].setValue({
      emailOrMobile: 'person@example.com',
      password: 'password',
      rememberMe: false,
    });

    await component['onLogin']();
    fixture.detectChanges();

    const submitButton = fixture.nativeElement.querySelector(
      'form button[type="submit"]',
    ) as HTMLButtonElement;
    expect(component['errorMessage']).toBe('Email/mobile or password is incorrect.');
    expect(component['isSubmitting']).toBe(false);
    expect(submitButton.disabled).toBe(false);
    expect(submitButton.textContent).toContain('Sign In');
  });

  it('shows an invalid-credentials notification when sign-in is rejected', async () => {
    const notifications = { success: vi.fn(), error: vi.fn() };
    const fixture = await createFixture({
      login: vi.fn().mockRejectedValue(new Error('Email/mobile or password is incorrect.')),
      registerAccount: vi.fn(),
    }, notifications);
    const component = fixture.componentInstance;
    component['form'].setValue({
      emailOrMobile: 'person@example.com',
      password: 'wrong-password',
      rememberMe: false,
    });

    await component['onLogin']();

    expect(component['errorMessage']).toBe('Email/mobile or password is incorrect.');
    expect(notifications.error).toHaveBeenCalledOnce();
    expect(notifications.error).toHaveBeenCalledWith('Email/mobile or password is incorrect.');
  });

  it('opens the owned farms tab after sign-in when there is no return URL', async () => {
    const notifications = { success: vi.fn(), error: vi.fn() };
    const fixture = await createFixture({
      login: vi.fn().mockResolvedValue({
        login: {
          token: validTestToken(),
          user: {
            id: '1',
            name: 'Test User',
            mobile: '1234567890',
            email: 'person@example.com',
            ownedFarms: [{ id: 'farm-1', farm_name: 'Owned Farm', location: null }],
            managedFarms: [],
            workerFarms: [],
          },
        },
      }),
      registerAccount: vi.fn(),
    }, notifications);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    fixture.componentInstance['form'].setValue({
      emailOrMobile: 'person@example.com',
      password: 'password',
      rememberMe: false,
    });

    await fixture.componentInstance['onLogin']();

    expect(navigate).toHaveBeenCalledWith(
      ['/farms', 'my-farms', 'owned'],
      { queryParams: undefined },
    );
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it('opens the supervised tab after sign-in when the user has no owned farms', async () => {
    const fixture = await createFixture({
      login: vi.fn().mockResolvedValue({
        login: {
          token: validTestToken(),
          user: {
            id: '1',
            name: 'Test Supervisor',
            mobile: '1234567890',
            email: 'person@example.com',
            ownedFarms: [],
            managedFarms: [{ id: 'farm-2', farm_name: 'Supervised Farm', location: null }],
            workerFarms: [],
          },
        },
      }),
      registerAccount: vi.fn(),
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    fixture.componentInstance['form'].setValue({
      emailOrMobile: 'person@example.com',
      password: 'password',
      rememberMe: false,
    });

    await fixture.componentInstance['onLogin']();

    expect(navigate).toHaveBeenCalledWith(
      ['/farms', 'my-farms', 'supervised'],
      { queryParams: undefined },
    );
  });

  it('resets the create-account button after an API error', async () => {
    const loginService = {
      login: vi.fn(),
      registerAccount: vi.fn().mockRejectedValue(new Error('Could not create account.')),
    };
    const fixture = await createFixture(loginService);
    const component = fixture.componentInstance;
    component['registerForm'].setValue({
      name: 'Test User',
      email: 'person@example.com',
      mobile: '1234567890',
      password: 'password',
      confirmPassword: 'password',
    });
    const createAccountLink = fixture.nativeElement.querySelector(
      'button.button-secondary',
    ) as HTMLButtonElement;
    createAccountLink.click();
    fixture.detectChanges();
    expect(component['isCreateAccountOpen']).toBe(true);

    await component['registerAccount']();
    fixture.detectChanges();

    const submitButton = fixture.nativeElement.querySelector(
      '.create-account-dialog form button[type="submit"]',
    ) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(false);
    expect(submitButton.textContent).toContain('Create Account');
  });
});

async function createFixture(loginService: {
  login: ReturnType<typeof vi.fn>;
  registerAccount: ReturnType<typeof vi.fn>;
}, notifications = { success: vi.fn(), error: vi.fn() }) {
  await TestBed.configureTestingModule({
    imports: [LoginComponent],
    providers: [
      { provide: LoginService, useValue: loginService },
      {
        provide: AuthStateService,
        useValue: {
          rememberedLogin: '',
          setRememberedLogin: vi.fn(),
          setRememberMe: vi.fn(),
          setAccessToken: vi.fn(),
          setUser: vi.fn(),
          setActiveFarmId: vi.fn(),
          markAuthenticatedSessionReady: vi.fn(),
          clear: vi.fn(),
        },
      },
      {
        provide: BiometricAuthService,
        useValue: {
          available: () => false,
          hasSavedSession: () => false,
          clearBiometricPending: vi.fn(),
          refreshAvailability: vi.fn().mockResolvedValue(undefined),
          saveSessionIfEnabled: vi.fn().mockResolvedValue(undefined),
        },
      },
      {
        provide: FarmsDataService,
        useValue: { refreshCurrentUser: vi.fn() },
      },
      {
        provide: CredentialStorageService,
        useValue: {
          load: vi.fn().mockResolvedValue(null),
          save: vi.fn(),
          clear: vi.fn(),
        },
      },
      { provide: NotificationService, useValue: notifications },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(LoginComponent);
  fixture.detectChanges();
  return fixture;
}

function validTestToken(): string {
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `header.${payload}.signature`;
}
