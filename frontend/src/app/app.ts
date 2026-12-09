import { Location } from '@angular/common';
import { App as CapacitorApp } from '@capacitor/app';
import { DestroyRef, Component, ElementRef, OnDestroy, OnInit, ViewEncapsulation, effect, inject, untracked } from '@angular/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AuthStateService } from './core/auth/auth-state.service';
import { BiometricAuthService, isJwtExpired } from './core/auth/biometric-auth.service';
import { NotificationService } from './core/notifications/notification.service';
import { DashboardService } from './features/dashboard/dashboard.service';
import { ToastNotificationsComponent } from './shared/notifications/toast-notifications.component';
import { EnvironmentBadgeComponent } from './shared/components/environment-badge.component';
import { AccountDetailsModalComponent } from './features/account/account-details-modal.component';
import { normalizeFarmId } from './shared/utils/farm-id.util';
import { FarmAnalyticsAvailabilityService } from './features/dashboard/farm-analytics-availability.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    ToastNotificationsComponent,
    EnvironmentBadgeComponent,
    AccountDetailsModalComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  encapsulation: ViewEncapsulation.None,
})
export class App implements OnInit, OnDestroy {
  protected readonly authState = inject(AuthStateService);
  protected readonly biometricAuth = inject(BiometricAuthService);
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  private readonly location = inject(Location);
  private readonly notifications = inject(NotificationService);
  private readonly dashboardService = inject(DashboardService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly analyticsAvailability = inject(FarmAnalyticsAvailabilityService);
  private readonly analyticsAvailabilityEffect = effect(() => {
    if (!this.authState.isAuthenticatedSessionReady()) {
      return;
    }
    const farmId = this.authState.activeFarm()?.id;
    if (farmId) {
      untracked(() => void this.refreshAnalyticsAvailability(farmId));
    }
  });
  private backButtonListener: PluginListenerHandle | null = null;
  private destroyed = false;
  protected accountDetailsOpen = false;

  ngOnInit(): void {
    void this.initializeStoredSession();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        const farmId = this.authState.activeFarm()?.id;
        if (farmId && this.authState.isAuthenticatedSessionReady()) {
          void this.refreshAnalyticsAvailability(farmId, true);
        }
      });
    void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      this.handleBackButton(canGoBack);
    }).then((listener) => {
      if (this.destroyed) {
        void listener.remove().catch((error: unknown) => {
          console.warn('Could not remove the Android back button listener.', error);
        });
        return;
      }
      this.backButtonListener = listener;
    }).catch((error: unknown) => {
      console.warn('Could not register the Android back button listener.', error);
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    const listener = this.backButtonListener;
    this.backButtonListener = null;
    if (listener) {
      void listener.remove().catch((error: unknown) => {
        console.warn('Could not remove the Android back button listener.', error);
      });
    }
  }

  protected signOut(): void {
    this.notifications.dismissAll();
    this.authState.clear();
    void this.router.navigate(['/login']);
  }

  protected openAccountDetails(): void {
    this.accountDetailsOpen = true;
  }

  protected openActiveWorkspace(): void {
    this.accountDetailsOpen = false;
    const farm = this.authState.activeFarm();
    if (!farm) {
      void this.router.navigate(['/farms', 'my-farms']);
      return;
    }
    void this.router.navigate(['/farms', farm.id, farm.role === 'Owner' ? 'reports' : 'entry']);
  }

  protected get isFarmRoute(): boolean {
    return this.router.url.startsWith('/farms/');
  }

  protected get isWorkspaceRoute(): boolean {
    const path = this.router.url.split(/[?#]/, 1)[0].replace(/\/+$/, '');
    return normalizeFarmId(path.split('/')[2]) !== null;
  }

  protected get isCoreWorkspaceRoute(): boolean {
    return this.isWorkspaceRoute && !this.isFarmSectionRoute('workers') &&
      !this.isFarmSectionRoute('analytics');
  }

  protected activeFarmLink(section: string): string[] {
    const farm = this.authState.activeFarm();
    if (!farm) {
      return ['/farms', 'my-farms'];
    }
    const targetSection = section === 'entry' && farm.role === 'Owner' ? 'reports' : section;
    return ['/farms', farm.id, targetSection];
  }

  protected hasAnalyticsData(): boolean {
    const farmId = this.authState.activeFarm()?.id;
    return Boolean(farmId && this.analyticsAvailability.hasData(farmId));
  }

  protected isFarmSectionRoute(section: string): boolean {
    const path = this.router.url.split(/[?#]/, 1)[0].replace(/\/+$/, '');
    return path.endsWith(`/${section}`);
  }

  protected get isLoginRoute(): boolean {
    const path = this.router.url.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
    return path === '/login';
  }

  private handleBackButton(canGoBack: boolean): void {
    if (this.closeOpenOverlay()) {
      return;
    }

    const currentPath = this.router.url.split(/[?#]/, 1)[0] || '/';
    const normalizedPath = currentPath.replace(/\/+$/, '') || '/';
    const isHomeRoute = normalizedPath === '/' ||
      normalizedPath === '/login' ||
      normalizedPath === '/farms' ||
      normalizedPath === '/farms/managed' ||
      normalizedPath === '/farms/my-farms';

    if (isHomeRoute) {
      void CapacitorApp.exitApp().catch((error: unknown) => {
        console.warn('Could not exit the app.', error);
      });
      return;
    }

    if (canGoBack || (typeof window !== 'undefined' && window.history.length > 1)) {
      this.location.back();
      return;
    }

    void this.router.navigateByUrl(
      this.authState.isAuthenticatedSessionReady() ? '/farms/my-farms' : '/login',
    );
  }

  private async initializeStoredSession(): Promise<void> {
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
      if (
        verifiedUser.id !== user.id ||
        isJwtExpired(token)
      ) {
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

  private async refreshAnalyticsAvailability(farmId: string, force = false): Promise<void> {
    try {
      const hasData = await this.analyticsAvailability.refresh(farmId, force);
      if (
        !hasData &&
        this.authState.activeFarm()?.id === farmId &&
        this.router.url.split(/[?#]/, 1)[0] === `/farms/${farmId}/analytics`
      ) {
        const user = this.authState.user();
        const defaultTab = user?.managedFarms.some((farm) => farm.id === farmId)
          ? 'entry'
          : user?.ownedFarms.some((farm) => farm.id === farmId)
            ? 'reports'
            : 'entry';
        await this.router.navigate(['/farms', farmId, defaultTab], { replaceUrl: true });
      }
    } catch (error) {
      console.error(`Could not check analytics activity for farm ${farmId}.`, error);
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

  private closeOpenOverlay(): boolean {
    const root = this.elementRef.nativeElement as HTMLElement;
    const dialog = root.querySelector('[role="dialog"], [role="alertdialog"]') as HTMLElement | null;
    if (dialog) {
      const closeButton = dialog.querySelector(
        '[aria-label^="Close"], .plantation-dialog .panel-heading button',
      ) as HTMLButtonElement | null;
      if (closeButton) {
        closeButton.click();
      } else {
        const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        if (dialog.getAttribute('role') === 'alertdialog') {
          document.dispatchEvent(escapeEvent);
        } else {
          dialog.dispatchEvent(escapeEvent);
        }
      }
      return true;
    }

    return false;
  }
}
