import { Location } from '@angular/common';
import { App as CapacitorApp } from '@capacitor/app';
import { DestroyRef, Component, ElementRef, OnDestroy, OnInit, ViewEncapsulation, effect, inject, untracked } from '@angular/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AuthStateService } from '../core/auth/auth-state.service';
import { BiometricAuthService } from '../core/auth/biometric-auth.service';
import { NotificationService } from '../core/notifications/notification.service';
import { ToastNotificationsComponent } from '../shared/notifications/toast-notifications/toast-notifications.component';
import { EnvironmentBadgeComponent } from '../shared/components/environment-badge/environment-badge.component';
import { AccountDetailsModalComponent } from '../features/account/account-details-modal/account-details-modal.component';
import { FarmAnalyticsAvailabilityService } from '../features/dashboard/farm-analytics/farm-analytics.service';
import { AppService } from './app.service';
import type { FarmNavigationSection } from './app.models';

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
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class AppComponent implements OnInit, OnDestroy {
  protected readonly authState = inject(AuthStateService);
  protected readonly biometricAuth = inject(BiometricAuthService);
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  private readonly location = inject(Location);
  private readonly notifications = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly analyticsAvailability = inject(FarmAnalyticsAvailabilityService);
  private readonly appService = inject(AppService);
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

  private initializeStoredSession(): Promise<void> {
    return this.appService.initializeStoredSession();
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
    void this.router.navigate([
      '/farms',
      farm.id,
      ...(farm.role === 'Owner' ? ['reports'] : ['workspace', 'entry']),
    ]);
  }

  protected get isFarmRoute(): boolean {
    return this.router.url.startsWith('/farms/');
  }

  protected activeFarmLink(section: FarmNavigationSection): string[] {
    const farm = this.authState.activeFarm();
    if (!farm) {
      return ['/farms', 'my-farms'];
    }
    return ['/farms', farm.id, ...section.split('/')];
  }

  protected hasAnalyticsData(): boolean {
    const farmId = this.authState.activeFarm()?.id;
    return Boolean(farmId && this.analyticsAvailability.hasData(farmId));
  }

  protected isFarmSectionRoute(section: FarmNavigationSection): boolean {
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
