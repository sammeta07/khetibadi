import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, RedirectCommand, Router } from '@angular/router';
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

export const ownerWorkspaceSectionGuard: CanActivateFn = (route) => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  const farmId = route.paramMap.get('farmId') ?? route.parent?.paramMap.get('farmId');
  const isOwner = Boolean(
    farmId && auth.user()?.ownedFarms.some((farm) => farm.id === farmId),
  );
  return isOwner && farmId
    ? new RedirectCommand(
      router.createUrlTree(['/farms', farmId, 'reports']),
      { replaceUrl: true },
    )
    : true;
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
