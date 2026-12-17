import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthStateService } from '../core/auth/auth-state.service';
import { BiometricAuthService, isJwtExpired } from '../core/auth/biometric-auth.service';
import { NotificationService } from '../core/notifications/notification.service';
import { DashboardService } from '../features/dashboard/farms-hub/dashboard.service';

@Injectable({ providedIn: 'root' })
export class AppService {
  private readonly authState = inject(AuthStateService);
  private readonly biometricAuth = inject(BiometricAuthService);
  private readonly notifications = inject(NotificationService);
  private readonly dashboardService = inject(DashboardService);
  private readonly router = inject(Router);

  async initializeStoredSession(): Promise<void> {
    const user = this.authState.user();
    const token = this.authState.accessToken;
    try {
      await this.biometricAuth.refreshAvailability();
    } catch (error) {
      console.warn('Could not check fingerprint availability.', error);
      if (this.biometricAuth.enabled()) {
        await this.router.navigate(['/login'], { replaceUrl: true });
        return;
      }
    }

    if (this.biometricAuth.enabled() && this.biometricAuth.hasSavedSession()) {
      await this.unlockBiometricSession();
      return;
    }

    if (!user || !token) {
      return;
    }

    if (isJwtExpired(token)) {
      this.authState.clear();
      return;
    }

    try {
      const verifiedUser = await this.dashboardService.refreshCurrentUser();
      if (this.authState.accessToken !== token || this.authState.user()?.id !== user.id) {
        return;
      }
      if (verifiedUser.id !== user.id || isJwtExpired(token)) {
        throw new Error('The saved session is no longer valid. Please sign in again.');
      }
      this.authState.markAuthenticatedSessionReady();
      if (this.router.url.startsWith('/login') || this.router.url === '/') {
        await this.router.navigate(['/farms', 'my-farms'], {
          queryParams: this.router.parseUrl(this.router.url).queryParams,
        });
      }
    } catch (error) {
      if (this.authState.accessToken !== token || this.authState.user()?.id !== user.id) {
        return;
      }
      this.notifications.dismissAll();
      this.authState.clear();
      this.biometricAuth.clearBiometricPending();
      console.warn('Could not verify the saved session; sign-in is required.', error);
      if (!this.router.url.startsWith('/login')) {
        await this.router.navigate(['/login']);
      }
    }
  }

  private async unlockBiometricSession(): Promise<void> {
    this.biometricAuth.requireBiometricUnlock();
    if (!this.router.url.startsWith('/login')) {
      await this.router.navigate(['/login'], { replaceUrl: true });
    }

    try {
      const session = await this.biometricAuth.unlockSession();
      if (isJwtExpired(session.token)) {
        throw new Error('The saved fingerprint session is no longer valid. Please sign in again.');
      }

      this.authState.setAccessToken(session.token);
      this.authState.setUser(session.user);
      const verifiedUser = await this.dashboardService.refreshCurrentUser();
      if (
        this.authState.accessToken !== session.token ||
        this.authState.user()?.id !== session.user.id ||
        verifiedUser.id !== session.user.id ||
        isJwtExpired(session.token)
      ) {
        throw new Error('The saved fingerprint session could not be verified. Please sign in again.');
      }

      this.authState.setUser(verifiedUser);
      const activeFarmId =
        verifiedUser.ownedFarms[0]?.id ??
        verifiedUser.managedFarms[0]?.id ??
        verifiedUser.workerFarms[0]?.id ??
        '';
      this.authState.setActiveFarmId(activeFarmId);
      this.authState.markAuthenticatedSessionReady();
      await this.router.navigate(['/farms', 'managed'], { replaceUrl: true });
    } catch (error) {
      this.biometricAuth.clearBiometricPending();
      console.info('Fingerprint unlock was not completed; showing the sign-in form.', error);
      if (!this.router.url.startsWith('/login')) {
        await this.router.navigate(['/login'], { replaceUrl: true });
      }
    }
  }
}
