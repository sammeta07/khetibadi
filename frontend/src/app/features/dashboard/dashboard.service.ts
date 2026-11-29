import { Injectable, inject } from '@angular/core';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { DashboardOverview } from './dashboard.models';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly authState = inject(AuthStateService);

  getOverview(): DashboardOverview {
    return { farms: this.authState.farms() };
  }

  selectFarm(farmId: string): void {
    this.authState.setActiveFarmId(farmId);
  }
}
