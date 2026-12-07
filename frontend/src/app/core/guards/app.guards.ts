import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStateService } from '../auth/auth-state.service';
import { BiometricAuthService } from '../auth/biometric-auth.service';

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
  return auth.isOwner() ? true : router.createUrlTree(['/dashboard']);
};

export const managedFarmGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  return auth.activeFarm()?.role === 'Owner' || auth.activeFarm()?.role === 'Supervisor'
    ? true
    : router.createUrlTree(['/dashboard']);
};

export const guestGuard: CanActivateFn = (route) => {
  const auth = inject(AuthStateService);
  const biometric = inject(BiometricAuthService);
  const router = inject(Router);
  if (!auth.isAuthenticatedSessionReady() || biometric.isBiometricPending()) {
    return true;
  }
  return router.createUrlTree(['/dashboard'], { queryParams: route.queryParams });
};
