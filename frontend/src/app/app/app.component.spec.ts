import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AppComponent } from './app.component';
import { appRoutes } from '../app.routes';
import { AuthStateService } from '../core/auth/auth-state.service';
import { BiometricAuthService } from '../core/auth/biometric-auth.service';
import { NotificationService } from '../core/notifications/notification.service';
import { apiErrorInterceptor } from '../core/interceptors/api-error.interceptor';
import { authHeaderInterceptor } from '../core/interceptors/auth-header.interceptor';
import { graphqlEndpointInterceptor } from '../core/interceptors/graphql-endpoint.interceptor';
import { FarmsDataService } from '../features/farms/data-access/farms-data.service';
import { AppUser } from '../shared/models/user.models';

describe('AppComponent', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideHttpClient(withInterceptors([
          authHeaderInterceptor,
          graphqlEndpointInterceptor,
          apiErrorInterceptor,
        ])),
        provideRouter(appRoutes),
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('does not mount authenticated chrome while restored credentials are unverified', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const authState = TestBed.inject(AuthStateService);
    authState.setAccessToken('restored-token');
    authState.setUser({
      id: 'user-1',
      name: 'Supervisor',
      mobile: null,
      email: 'supervisor@example.com',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });
    vi.spyOn(fixture.componentInstance, 'ngOnInit').mockImplementation(() => undefined);

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.topbar')).toBeNull();
    expect(fixture.nativeElement.querySelector('.tabs')).toBeNull();
    expect(fixture.nativeElement.querySelector('.bottom-nav')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-toast-notifications')).not.toBeNull();
  });

  it('shows only minimal global navigation outside a selected farm workspace', () => {
    const fixture = TestBed.createComponent(AppComponent);
    vi.spyOn(fixture.componentInstance, 'ngOnInit').mockImplementation(() => undefined);
    const authState = TestBed.inject(AuthStateService);
    authState.setAccessToken('test-token');
    authState.setUser({
      id: 'user-1',
      name: 'Supervisor',
      mobile: null,
      email: 'supervisor@example.com',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });
    authState.markAuthenticatedSessionReady();

    fixture.detectChanges();

    const navigation = fixture.nativeElement.querySelector('.bottom-nav') as HTMLElement;
    expect(navigation.textContent).toContain('My Farms');
    expect(navigation.textContent).toContain('Invitations');
    expect(navigation.textContent).not.toContain('Godown');
    expect(navigation.textContent).not.toContain('Workers');
    expect(navigation.textContent).not.toContain('Reports');
    expect(navigation.textContent).not.toContain('Insights');
  });

  it('hides global navigation inside a selected farm workspace', () => {
    const fixture = TestBed.createComponent(AppComponent);
    vi.spyOn(fixture.componentInstance, 'ngOnInit').mockImplementation(() => undefined);
    const authState = TestBed.inject(AuthStateService);
    authState.setAccessToken('test-token');
    authState.setUser(user);
    authState.markAuthenticatedSessionReady();
    vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue('/farms/42/chunks');

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.bottom-nav')).toBeNull();
  });

  it('shows login error notifications without an authenticated session', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    await TestBed.inject(Router).navigateByUrl('/login');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.auth-layout')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.topbar')).toBeNull();
    expect(fixture.nativeElement.querySelector('.tabs')).toBeNull();
    expect(fixture.nativeElement.querySelector('.bottom-nav')).toBeNull();
    TestBed.inject(NotificationService).error('Email/mobile or password is incorrect.');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.toast-error .toast-message')?.textContent)
      .toContain('Email/mobile or password is incorrect.');
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    await TestBed.inject(Router).navigateByUrl('/login');
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent?.trim()).toBe('KhetiBadi');
  });

  it('should show password-based account registration after selecting create account', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    await TestBed.inject(Router).navigateByUrl('/login');
    fixture.detectChanges();
    const createAccountButton = [...fixture.nativeElement.querySelectorAll('button')]
      .find((button: HTMLButtonElement) => button.textContent?.trim() === 'Create New Account') as HTMLButtonElement;
    createAccountButton.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('#create-account-title')?.textContent?.trim())
      .toBe('Create Account');
    expect(fixture.nativeElement.querySelector('input[formControlName="name"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('input[formControlName="email"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('input[formControlName="mobile"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('input[formControlName="confirmPassword"]')).not.toBeNull();
  });
});

const user: AppUser = {
  id: 'user-1',
  name: 'Supervisor',
  mobile: null,
  email: 'supervisor@example.com',
  ownedFarms: [],
  managedFarms: [],
  workerFarms: [],
  farmMemberships: [],
};

describe('AppComponent biometric startup', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideHttpClient(withInterceptors([
          authHeaderInterceptor,
          graphqlEndpointInterceptor,
          apiErrorInterceptor,
        ])),
        provideRouter(appRoutes),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('automatically unlocks an opted-in biometric session and replaces the login route', async () => {
    const { app, biometric, router } = createAppFixture();
    vi.spyOn(biometric, 'refreshAvailability').mockResolvedValue();
    vi.spyOn(biometric, 'enabled').mockReturnValue(true);
    vi.spyOn(biometric, 'hasSavedSession').mockReturnValue(true);
    vi.spyOn(biometric, 'unlockSession').mockImplementation(async () => {
      biometric.clearBiometricPending();
      return { token: validTestToken(), user };
    });
    vi.spyOn(TestBed.inject(FarmsDataService), 'refreshCurrentUser').mockResolvedValue(user);
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    await app['initializeStoredSession']();

    expect(navigateByUrl).toHaveBeenCalledWith('/farms/my-farms/owned', { replaceUrl: true });
    expect(TestBed.inject(AuthStateService).isAuthenticatedSessionReady()).toBe(true);
  });

  it('stays on the login route when startup biometric unlock is cancelled', async () => {
    const { app, biometric, router } = createAppFixture();
    vi.spyOn(biometric, 'refreshAvailability').mockResolvedValue();
    vi.spyOn(biometric, 'enabled').mockReturnValue(true);
    vi.spyOn(biometric, 'hasSavedSession').mockReturnValue(true);
    vi.spyOn(biometric, 'unlockSession').mockRejectedValue(new Error('User cancelled.'));
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    await app['initializeStoredSession']();

    expect(TestBed.inject(AuthStateService).isAuthenticatedSessionReady()).toBe(false);
    expect(biometric.isBiometricPending()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      replaceUrl: true,
      queryParams: { returnUrl: '/farms/my-farms/owned' },
    });
  });
});

function createAppFixture(): {
  app: AppComponent;
  biometric: BiometricAuthService;
  router: Router;
} {
  const fixture = TestBed.createComponent(AppComponent);
  const app = fixture.componentInstance;
  vi.spyOn(app, 'ngOnInit').mockImplementation(() => undefined);
  fixture.detectChanges();
  return {
    app,
    biometric: TestBed.inject(BiometricAuthService),
    router: TestBed.inject(Router),
  };
}

function validTestToken(): string {
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `header.${payload}.signature`;
}
