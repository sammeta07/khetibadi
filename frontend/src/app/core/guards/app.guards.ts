import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStateService } from '../auth/auth-state.service';

export const signedInGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  if (!auth.user()) {
    return router.createUrlTree(['/login']);
  }
  if (auth.farms().length === 0) {
    return router.createUrlTree(['/owner/register']);
  }
  return true;
};

export const ownerGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  return auth.isOwner() ? true : router.createUrlTree(['/entries']);
};

export const managedFarmGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  return auth.activeFarm()?.role === 'Owner' || auth.activeFarm()?.role === 'Leader'
    ? true
    : router.createUrlTree(['/dashboard']);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  if (!auth.user()) {
    return true;
  }
  return router.createUrlTree([
    auth.farms().length === 0
      ? '/owner/register'
      : auth.isOwner()
        ? '/dashboard'
        : '/entries',
  ]);
};
