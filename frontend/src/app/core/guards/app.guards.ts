import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, RedirectCommand, Router } from '@angular/router';
import { AuthStateService } from '../auth/auth-state.service';
import { BiometricAuthService, isJwtExpired } from '../auth/biometric-auth.service';
import { normalizeFarmId } from '../../shared/utils/farm-id.util';

function safeReturnUrl(value: unknown): string | null {
  return typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.startsWith('/login')
    ? value
    : null;
}

export const validFarmIdGuard: CanMatchFn = (_route, segments) =>
  normalizeFarmId(segments[1]?.path) !== null;

export const signedInGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthStateService);
  const biometric = inject(BiometricAuthService);
  const router = inject(Router);
  const token = auth.accessToken;
  const restoredSessionIsValid = Boolean(
    auth.user() &&
    token &&
    !isJwtExpired(token) &&
    !biometric.isStartupUnlockRequired(),
  );
  return (auth.isAuthenticatedSessionReady() || restoredSessionIsValid) &&
    !biometric.isBiometricPending()
    ? true
    : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

export const ownerGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  return auth.isOwner() ? true : router.createUrlTree(['/farms', 'my-farms']);
};

export const managedFarmGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  return auth.activeFarm()?.role === 'Owner' || auth.activeFarm()?.role === 'Supervisor'
    ? true
    : router.createUrlTree(['/farms', 'my-farms']);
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
  const returnUrl = safeReturnUrl(route.queryParams['returnUrl']);
  if (returnUrl) {
    try {
      return router.parseUrl(returnUrl);
    } catch {
      // Fall back to default route if returnUrl is malformed
    }
  }
  const queryParams = { ...route.queryParams };
  delete queryParams['returnUrl'];
  return router.createUrlTree(['/farms', 'my-farms'], { queryParams });
};