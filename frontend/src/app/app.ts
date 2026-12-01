import { Component, ElementRef, HostListener, OnInit, ViewEncapsulation, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthStateService } from './core/auth/auth-state.service';
import { BiometricAuthService } from './core/auth/biometric-auth.service';
import { NotificationService } from './core/notifications/notification.service';
import { FarmRoleLabelPipe } from './shared/pipes/farm-role-label.pipe';
import { SmartTitleCasePipe } from './shared/pipes/smart-title-case.pipe';
import { ToastNotificationsComponent } from './shared/notifications/toast-notifications.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FarmRoleLabelPipe, SmartTitleCasePipe, RouterLink, RouterLinkActive, RouterOutlet, ToastNotificationsComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  encapsulation: ViewEncapsulation.None,
})
export class App implements OnInit {
  protected readonly authState = inject(AuthStateService);
  protected readonly biometricAuth = inject(BiometricAuthService);
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  private readonly notifications = inject(NotificationService);
  private readonly router = inject(Router);
  protected profileMenuOpen = false;
  protected biometricBusy = false;

  ngOnInit(): void {
    void this.biometricAuth.refreshAvailability().catch((error: unknown) => {
      console.warn('Could not check fingerprint availability.', error);
    });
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
}
