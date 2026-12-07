import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { AuthStateService } from '../auth/auth-state.service';
import { BiometricAuthService } from '../auth/biometric-auth.service';
import { normalizeFarmId } from '../../shared/utils/farm-id.util';

export const validFarmIdGuard: CanMatchFn = (_route, segments) =>
  normalizeFarmId(segments[1]?.path) !== null;

export const signedInGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const biometric = inject(BiometricAuthService);
  const router = inject(Router);
  return auth.isAuthenticatedSessionReady() && !biometric.isBiometricPending()
    ? true
    : router.createUrlTree(['/login']);
};

export const ownerGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  return auth.isOwner() ? true : router.createUrlTree(['/farms', 'managed']);
};

export const managedFarmGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  return auth.activeFarm()?.role === 'Owner' || auth.activeFarm()?.role === 'Supervisor'
    ? true
    : router.createUrlTree(['/farms', 'managed']);
};

export const guestGuard: CanActivateFn = (route) => {
  const auth = inject(AuthStateService);
  const biometric = inject(BiometricAuthService);
  const router = inject(Router);
  if (!auth.isAuthenticatedSessionReady() || biometric.isBiometricPending()) {
    return true;
  }
  return router.createUrlTree(['/farms', 'managed'], { queryParams: route.queryParams });
};
