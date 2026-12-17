import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Route, Router, RouterStateSnapshot, UrlSegment, UrlTree, provideRouter } from '@angular/router';
import { AuthStateService } from '../auth/auth-state.service';
import { BiometricAuthService } from '../auth/biometric-auth.service';
import { guestGuard, signedInGuard, validFarmIdGuard } from './app.guards';

describe('app authentication guards', () => {
  let sessionReady: boolean;
  let biometricPending: boolean;
  let startupUnlockRequired: boolean;
  let restoredUser: object | null;
  let restoredToken: string;

  beforeEach(async () => {
    sessionReady = false;
    biometricPending = false;
    startupUnlockRequired = false;
    restoredUser = null;
    restoredToken = '';
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthStateService,
          useValue: {
            isAuthenticatedSessionReady: () => sessionReady,
            user: () => restoredUser,
            get accessToken() { return restoredToken; },
          },
        },
        {
          provide: BiometricAuthService,
          useValue: {
            isBiometricPending: () => biometricPending,
            isStartupUnlockRequired: () => startupUnlockRequired,
          },
        },
      ],
    }).compileComponents();
  });

  it('blocks protected routes when there is no restored session', () => {
    const targetUrl = '/farms/my-farms/supervised';
    const result = TestBed.runInInjectionContext(() =>
      signedInGuard(
        {} as ActivatedRouteSnapshot,
        { url: targetUrl } as RouterStateSnapshot,
      ),
    );

    expect((result as UrlTree).queryParams['returnUrl']).toBe(targetUrl);
  });

  it('allows a valid restored session while server verification is pending', () => {
    restoredUser = {};
    restoredToken = 'header.eyJleHAiOjQxMDI0NDQ4MDB9.signature';

    const result = TestBed.runInInjectionContext(() =>
      signedInGuard(
        {} as ActivatedRouteSnapshot,
        { url: '/farms/my-farms/supervised' } as RouterStateSnapshot,
      ),
    );

    expect(result).toBe(true);
  });

  it('requires startup biometric unlock before accepting a restored session', () => {
    restoredUser = {};
    restoredToken = 'header.eyJleHAiOjQxMDI0NDQ4MDB9.signature';
    startupUnlockRequired = true;

    const result = TestBed.runInInjectionContext(() =>
      signedInGuard(
        {} as ActivatedRouteSnapshot,
        { url: '/farms/my-farms/supervised' } as RouterStateSnapshot,
      ),
    );

    expect((result as UrlTree).queryParams['returnUrl']).toBe('/farms/my-farms/supervised');
  });

  it('blocks protected routes while biometric verification is pending', () => {
    sessionReady = true;
    biometricPending = true;
    const targetUrl = '/farms/my-farms/supervised';

    const result = TestBed.runInInjectionContext(() =>
      signedInGuard(
        {} as ActivatedRouteSnapshot,
        { url: targetUrl } as RouterStateSnapshot,
      ),
    );

    expect((result as UrlTree).queryParams['returnUrl']).toBe(targetUrl);
  });

  it('allows the login route to remain active during biometric verification', () => {
    sessionReady = true;
    biometricPending = true;
    const route = { queryParams: {} } as ActivatedRouteSnapshot;

    const result = TestBed.runInInjectionContext(() => guestGuard(route, {} as RouterStateSnapshot));

    expect(result).toBe(true);
  });

  it('returns an authenticated user to the requested internal route', () => {
    sessionReady = true;
    const route = {
      queryParams: { returnUrl: '/farms/my-farms/supervised' },
    } as unknown as ActivatedRouteSnapshot;

    const result = TestBed.runInInjectionContext(() =>
      guestGuard(route, {} as RouterStateSnapshot),
    );

    expect(TestBed.inject(Router).serializeUrl(result as UrlTree))
      .toBe('/farms/my-farms/supervised');
  });

  it('only matches numeric farm IDs and rejects hub tab names', () => {
    const route = {} as Route;
    const currentSnapshot = {} as Parameters<typeof validFarmIdGuard>[2];
    const segments = (farmId: string): UrlSegment[] => [
      new UrlSegment('farms', {}),
      new UrlSegment(farmId, {}),
      new UrlSegment('entry', {}),
    ];

    expect(validFarmIdGuard(route, segments('42'), currentSnapshot)).toBe(true);
    expect(validFarmIdGuard(route, segments('managed'), currentSnapshot)).toBe(false);
    expect(validFarmIdGuard(route, segments('undefined'), currentSnapshot)).toBe(false);
  });
});
