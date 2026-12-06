import { Location } from '@angular/common';
import { App as CapacitorApp } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewEncapsulation, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthStateService } from './core/auth/auth-state.service';
import { BiometricAuthService } from './core/auth/biometric-auth.service';
import { NotificationService } from './core/notifications/notification.service';
import { FarmRoleLabelPipe } from './shared/pipes/farm-role-label.pipe';
import { SmartTitleCasePipe } from './shared/pipes/smart-title-case.pipe';
import { ToastNotificationsComponent } from './shared/notifications/toast-notifications.component';
import { EnvironmentBadgeComponent } from './shared/components/environment-badge.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    FarmRoleLabelPipe,
    SmartTitleCasePipe,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    ToastNotificationsComponent,
    EnvironmentBadgeComponent,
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
  private readonly router = inject(Router);
  private backButtonListener: PluginListenerHandle | null = null;
  private destroyed = false;
  protected profileMenuOpen = false;
  protected biometricBusy = false;

  ngOnInit(): void {
    void this.biometricAuth.refreshAvailability().catch((error: unknown) => {
      console.warn('Could not check fingerprint availability.', error);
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

  @HostListener('document:click', ['$event'])
  protected closeProfileMenuOnOutsideClick(event: MouseEvent): void {
    if (!this.profileMenuOpen || !(event.target instanceof Node)) {
      return;
    }
    const wrapper = this.elementRef.nativeElement.querySelector('.profile-menu-container');
    if (wrapper && !wrapper.contains(event.target)) {
      this.profileMenuOpen = false;
    }
  }

  @HostListener('document:keydown.escape')
  protected closeProfileMenuOnEscape(): void {
    this.profileMenuOpen = false;
  }

  protected signOut(): void {
    this.profileMenuOpen = false;
    this.notifications.dismissAll();
    this.authState.clear();
    void this.router.navigate(['/login']);
  }

  protected async setBiometricLogin(event: Event): Promise<void> {
    const enabled = (event.target as HTMLInputElement).checked;
    this.biometricBusy = true;
    try {
      if (enabled) {
        const user = this.authState.user();
        const token = this.authState.accessToken;
        if (!user || !token) {
          throw new Error('Sign in before enabling Fingerprint Login.');
        }
        await this.biometricAuth.enableForSession(token, user);
        this.profileMenuOpen = false;
        this.notifications.success('Fingerprint Login enabled.');
      } else {
        await this.biometricAuth.disable();
        this.notifications.success('Fingerprint Login disabled.');
      }
    } catch (error) {
      console.warn('Could not update Fingerprint Login.', error);
      this.notifications.error(
        error instanceof Error ? error.message : 'Could not update Fingerprint Login. Try again.',
      );
    } finally {
      this.biometricBusy = false;
    }
  }

  protected get isDashboardRoute(): boolean {
    return this.router.url.startsWith('/dashboard');
  }

  protected get isFarmRoute(): boolean {
    return this.router.url.startsWith('/farms/');
  }

  private handleBackButton(canGoBack: boolean): void {
    if (this.closeOpenOverlay()) {
      return;
    }

    const currentPath = this.router.url.split(/[?#]/, 1)[0] || '/';
    const normalizedPath = currentPath.replace(/\/+$/, '') || '/';
    const isHomeRoute = normalizedPath === '/' ||
      normalizedPath === '/login' ||
      normalizedPath === '/dashboard';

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

    void this.router.navigateByUrl(this.authState.user() ? '/dashboard' : '/login');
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

    if (this.profileMenuOpen) {
      this.profileMenuOpen = false;
      return true;
    }
    return false;
  }
}
