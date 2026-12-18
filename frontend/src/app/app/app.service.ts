import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthStateService } from '../core/auth/auth-state.service';
import { BiometricAuthService, isJwtExpired } from '../core/auth/biometric-auth.service';
import { NotificationService } from '../core/notifications/notification.service';
import { FarmsDataService } from '../features/farms/data-access/farms-data.service';
import { defaultMyFarmsTab } from '../shared/utils/my-farms-tab.util';

function safeReturnUrl(value: unknown): string | null {
  return typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.startsWith('/login')
    ? value
    : null;
}

@Injectable({ providedIn: 'root' })
export class AppService {
  private readonly authState = inject(AuthStateService);
  private readonly biometricAuth = inject(BiometricAuthService);
  private readonly notifications = inject(NotificationService);
  private readonly farmsDataService = inject(FarmsDataService);
  private readonly router = inject(Router);

  async initializeStoredSession(): Promise<void> {
    const user = this.authState.user();
    const token = this.authState.accessToken;
    try {
      await this.biometricAuth.refreshAvailability();
    } catch (error) {
      console.warn('Could not check fingerprint availability.', error);
      if (this.biometricAuth.enabled()) {
        await this.navigateToLoginPreservingReturnUrl();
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
      const verifiedUser = await this.farmsDataService.refreshCurrentUser();
      if (this.authState.accessToken !== token || this.authState.user()?.id !== user.id) {
        return;
      }
      if (verifiedUser.id !== user.id || isJwtExpired(token)) {
        throw new Error('The saved session is no longer valid. Please sign in again.');
      }
      this.authState.markAuthenticatedSessionReady();
      if (this.router.url.startsWith('/login')) {
        await this.router.navigateByUrl(this.getPostLoginUrl(), { replaceUrl: true });
      }
    } catch (error) {
      if (this.authState.accessToken !== token || this.authState.user()?.id !== user.id) {
        return;
      }
      this.notifications.dismissAll();
      this.authState.clear();
      this.biometricAuth.clearBiometricPending();
      console.warn('Could not verify the saved session; sign-in is required.', error);
      await this.navigateToLoginPreservingReturnUrl();
    }
  }

  private async unlockBiometricSession(): Promise<void> {
    const postLoginUrl = this.getPostLoginUrl();
    this.biometricAuth.requireBiometricUnlock();
    await this.navigateToLoginPreservingReturnUrl();

    try {
      const session = await this.biometricAuth.unlockSession();
      if (isJwtExpired(session.token)) {
        throw new Error('The saved fingerprint session is no longer valid. Please sign in again.');
      }

      this.authState.setAccessToken(session.token);
      this.authState.setUser(session.user);
      const verifiedUser = await this.farmsDataService.refreshCurrentUser();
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
      await this.router.navigateByUrl(postLoginUrl, { replaceUrl: true });
    } catch (error) {
      this.biometricAuth.clearBiometricPending();
      console.info('Fingerprint unlock was not completed; showing the sign-in form.', error);
      await this.navigateToLoginPreservingReturnUrl();
    }
  }

  private async navigateToLoginPreservingReturnUrl(): Promise<void> {
    if (this.router.url.startsWith('/login')) {
      return;
    }
    await this.router.navigate(['/login'], {
      replaceUrl: true,
      queryParams: { returnUrl: this.getPostLoginUrl() },
    });
  }

  private getPostLoginUrl(): string {
    const currentUrl = this.router.url || '/';
    const currentTree = this.router.parseUrl(currentUrl);
    const returnUrl = safeReturnUrl(currentTree.queryParams['returnUrl']);
    if (returnUrl) {
      return returnUrl;
    }

    const currentPath = currentUrl.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
    if (currentPath !== '/' && currentPath !== '/login') {
      return currentUrl;
    }

    const queryParams = { ...currentTree.queryParams };
    delete queryParams['returnUrl'];
    return this.router.serializeUrl(
      this.router.createUrlTree(
        ['/farms', 'my-farms', defaultMyFarmsTab(this.authState.user())],
        { queryParams },
      ),
    );
  }
}
