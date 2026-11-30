import { Component, ViewEncapsulation, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthStateService } from './core/auth/auth-state.service';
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
export class App {
  protected readonly authState = inject(AuthStateService);
  private readonly router = inject(Router);

  protected signOut(): void {
    this.authState.clear();
    void this.router.navigate(['/login']);
  }

  protected get isDashboardRoute(): boolean {
    return this.router.url.startsWith('/dashboard');
  }

  protected get isFarmRoute(): boolean {
    return this.router.url.startsWith('/farms/');
  }
}
