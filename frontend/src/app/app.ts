import { Location } from '@angular/common';
import { App as CapacitorApp } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { Component, ElementRef, OnDestroy, OnInit, ViewEncapsulation, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthStateService } from './core/auth/auth-state.service';
import { BiometricAuthService, isJwtExpired } from './core/auth/biometric-auth.service';
import { NotificationService } from './core/notifications/notification.service';
import { DashboardService } from './features/dashboard/dashboard.service';
import { ToastNotificationsComponent } from './shared/notifications/toast-notifications.component';
import { EnvironmentBadgeComponent } from './shared/components/environment-badge.component';
import { AccountDetailsModalComponent } from './features/account/account-details-modal.component';
import { normalizeFarmId } from './shared/utils/farm-id.util';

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
  private backButtonListener: PluginListenerHandle | null = null;
  private destroyed = false;
  protected accountDetailsOpen = false;

  ngOnInit(): void {
    void this.initializeStoredSession();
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
    return farm ? ['/farms', farm.id, section] : ['/farms', 'my-farms'];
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
    if (!user || !token) {
      return;
    }

    if (isJwtExpired(token)) {
      this.authState.clear();
      return;
    }

    try {
      await this.biometricAuth.refreshAvailability();
    } catch (error) {
      console.warn('Could not check fingerprint availability; keeping the session locked.', error);
      return;
    }

    if (this.authState.accessToken !== token || this.authState.user()?.id !== user.id) {
      return;
    }

    if (this.biometricAuth.available() && this.biometricAuth.hasSavedSession()) {
      this.biometricAuth.requireBiometricUnlock();
      if (!this.router.url.startsWith('/login')) {
        await this.router.navigate(['/login']);
      }
      return;
    }

    this.biometricAuth.clearBiometricPending();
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
