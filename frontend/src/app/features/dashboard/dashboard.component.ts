import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { DashboardService } from './dashboard.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent {
  private readonly authState = inject(AuthStateService);
  private readonly dashboardService = inject(DashboardService);
  private readonly router = inject(Router);

  protected readonly user = this.authState.user;
  protected readonly activeFarm = this.authState.activeFarm;
  protected readonly overview = this.dashboardService.getOverview();

  protected selectFarm(farmId: string): void {
    this.dashboardService.selectFarm(farmId);
  }

  protected addFarm(): void {
    void this.router.navigate(['/owner/register']);
  }

  protected openEntries(farmId: string): void {
    this.selectFarm(farmId);
    void this.router.navigate(['/entries']);
  }
}
