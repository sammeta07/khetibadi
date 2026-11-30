import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { Farm, FarmInvitation } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader.component';
import { AddFarmModalComponent } from './add-farm-modal.component';
import { DashboardService } from './dashboard.service';
import { InviteLeaderModalComponent } from './invite-leader-modal.component';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';

interface FarmCardStats {
  chunksCount: number;
  activeLeaderCount: number;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    AddFarmModalComponent,
    EmptyStateComponent,
    InviteLeaderModalComponent,
    SkeletonLoaderComponent,
    SmartTitleCasePipe,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  readonly authState = inject(AuthStateService);
  private readonly dashboardService = inject(DashboardService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notifications = inject(NotificationService);

  protected pendingInvitations: FarmInvitation[] = [];
  protected farmStats: Record<string, FarmCardStats> = {};
  protected addFarmOpen = false;
  protected inviteFarm: Farm | null = null;
  protected activeTab: 'owned' | 'managed' | 'invitations' = 'owned';
  protected readonly loading = signal(true);
  private readonly invitationId = this.route.snapshot.queryParamMap.get('invitationId');
  private readonly invitationToken = this.route.snapshot.queryParamMap.get('inviteToken');

  async ngOnInit(): Promise<void> {
    await this.loadDashboard();
  }

  protected get ownedFarms(): Farm[] {
    return this.authState.user()?.ownedFarms ?? [];
  }

  protected get managedFarms(): Farm[] {
    return this.authState.user()?.managedFarms ?? [];
  }

  protected selectTab(tab: 'owned' | 'managed' | 'invitations'): void {
    this.activeTab = tab;
  }

  protected async loadDashboard(): Promise<void> {
    try {
      const dashboardData = await this.dashboardService.getDashboardData();
      this.pendingInvitations = dashboardData.pendingInvitations;
      const farms = [
        ...dashboardData.user.ownedFarms,
        ...dashboardData.user.managedFarms,
      ];
      const uniqueFarms = [...new Map(farms.map((farm) => [farm.id, farm])).values()];
      const stats = await Promise.all(
        uniqueFarms.map(async (farm) => [
          farm.id,
          await this.dashboardService.getFarmCardStats(farm.id),
        ] as const),
      );
      this.farmStats = Object.fromEntries(stats);
    } catch (error) {
      console.error('Could not load dashboard data.', error);
      this.notifications.error(error instanceof Error ? error.message : 'Could not load dashboard.');
    } finally {
      this.loading.set(false);
    }
  }

  protected formatArea(area: number | null | undefined): string {
    return area == null ? 'Area not set' : `${new Intl.NumberFormat().format(area)} Acres`;
  }

  protected statsFor(farmId: string): FarmCardStats | null {
    return this.farmStats[farmId] ?? null;
  }

  protected openAddFarm(): void {
    this.addFarmOpen = true;
  }

  protected async closeAddFarm(created: boolean): Promise<void> {
    this.addFarmOpen = false;
    if (created) {
      await this.loadDashboard();
    }
  }

  protected openInviteModal(farm: Farm): void {
    this.inviteFarm = farm;
  }

  protected closeInviteModal(): void {
    this.inviteFarm = null;
  }

  protected openFarm(farm: Farm): void {
    this.dashboardService.selectFarm(farm.id);
    void this.router.navigate(['/farms', farm.id]);
  }

  protected async respondToInvitation(invitation: FarmInvitation, accept: boolean): Promise<void> {
    try {
      const token = invitation.id === this.invitationId ? this.invitationToken : null;
      await this.dashboardService.respondToInvitation(invitation.id, accept, token);
      this.pendingInvitations = this.pendingInvitations.filter((item) => item.id !== invitation.id);
      if (accept) {
        this.activeTab = 'managed';
      }
      this.notifications.success(accept ? 'Invitation accepted.' : 'Invitation rejected.');
      if (invitation.id === this.invitationId) {
        await this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { email: null, inviteToken: null, invitationId: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
      await this.loadDashboard();
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not respond to invitation.');
    }
  }

}
