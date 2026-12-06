import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { BiometricAuthService } from '../../../core/auth/biometric-auth.service';
import { CredentialStorageService } from '../../../core/auth/credential-storage.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { LoginService } from './login.service';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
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
    const createAccountTab = fixture.nativeElement.querySelectorAll(
      '[role="tab"]',
    )[1] as HTMLButtonElement;
    createAccountTab.click();
    fixture.detectChanges();
    expect(component['mode']).toBe('register');

    await component['registerAccount']();
    fixture.detectChanges();

    const submitButton = fixture.nativeElement.querySelector(
      'form button[type="submit"]',
    ) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(false);
    expect(submitButton.textContent).toContain('Create Account');
  });
});

async function createFixture(loginService: {
  login: ReturnType<typeof vi.fn>;
  registerAccount: ReturnType<typeof vi.fn>;
}) {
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
        },
      },
      {
        provide: BiometricAuthService,
        useValue: {
          available: () => false,
          hasSavedSession: () => false,
          refreshAvailability: vi.fn().mockResolvedValue(undefined),
        },
      },
      {
        provide: CredentialStorageService,
        useValue: {
          load: vi.fn().mockResolvedValue(null),
          save: vi.fn(),
          clear: vi.fn(),
        },
      },
      { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(LoginComponent);
  fixture.detectChanges();
  return fixture;
}
