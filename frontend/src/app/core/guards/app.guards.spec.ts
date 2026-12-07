import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthStateService } from '../auth/auth-state.service';
import { BiometricAuthService } from '../auth/biometric-auth.service';
import { guestGuard, signedInGuard } from './app.guards';

describe('app authentication guards', () => {
  let sessionReady: boolean;
  let biometricPending: boolean;

  beforeEach(async () => {
    sessionReady = false;
    biometricPending = false;
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthStateService,
          useValue: { isAuthenticatedSessionReady: () => sessionReady },
        },
        {
          provide: BiometricAuthService,
          useValue: { isBiometricPending: () => biometricPending },
        },
      ],
    }).compileComponents();
  });

  it('blocks protected routes until the restored session is verified', () => {
    const result = TestBed.runInInjectionContext(() =>
      signedInGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );

    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/login');
  });

  it('blocks protected routes while biometric verification is pending', () => {
    sessionReady = true;
    biometricPending = true;

    const result = TestBed.runInInjectionContext(() =>
      signedInGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );

    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/login');
  });

  it('allows the login route to remain active during biometric verification', () => {
    sessionReady = true;
    biometricPending = true;
    const route = { queryParams: {} } as ActivatedRouteSnapshot;

    const result = TestBed.runInInjectionContext(() => guestGuard(route, {} as RouterStateSnapshot));

    expect(result).toBe(true);
  });
});
