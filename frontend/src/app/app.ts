import { Component, ViewEncapsulation, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthStateService } from './core/auth/auth-state.service';
import { FarmRoleLabelPipe } from './shared/pipes/farm-role-label.pipe';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FarmRoleLabelPipe, RouterLink, RouterLinkActive, RouterOutlet],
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

  protected selectFarm(event: Event): void {
    this.authState.setActiveFarmId((event.target as HTMLSelectElement).value);
    if (this.router.url.startsWith('/owner/manage')) {
      void this.router.navigate(['/dashboard']);
    }
  }
}
