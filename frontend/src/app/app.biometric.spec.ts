import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { appRoutes } from './app.routes';
import { AuthStateService } from './core/auth/auth-state.service';
import { BiometricAuthService } from './core/auth/biometric-auth.service';
import { apiErrorInterceptor } from './core/interceptors/api-error.interceptor';
import { authHeaderInterceptor } from './core/interceptors/auth-header.interceptor';
import { graphqlEndpointInterceptor } from './core/interceptors/graphql-endpoint.interceptor';
import { DashboardService } from './features/dashboard/dashboard.service';
import { AppUser } from './shared/models/domain.models';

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

describe('App biometric startup', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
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
    vi.spyOn(TestBed.inject(DashboardService), 'refreshCurrentUser').mockResolvedValue(user);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    await app['initializeStoredSession']();

    expect(navigate).toHaveBeenCalledWith(['/farms', 'managed'], { replaceUrl: true });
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
    expect(navigate).toHaveBeenCalledWith(['/login'], { replaceUrl: true });
  });
});

function createAppFixture(): {
  app: App;
  biometric: BiometricAuthService;
  router: Router;
} {
  const fixture = TestBed.createComponent(App);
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
