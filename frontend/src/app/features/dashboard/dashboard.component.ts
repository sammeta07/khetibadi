import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { Farm, FarmInvitation } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { AddFarmModalComponent } from './add-farm-modal.component';
import { DashboardService } from './dashboard.service';
import { InviteSupervisorModalComponent } from './invite-supervisor-modal.component';
import { ConfirmDialogComponent } from '../../shared/dialogs/confirm-dialog.component';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { normalizeFarmId } from '../../shared/utils/farm-id.util';

export interface FarmCardStats {
  chunksCount: number;
  activeSupervisorCount: number;
  godownStockValue: number;
}

@Component({
  selector: 'app-farms-hub',
  standalone: true,
  imports: [
    AddFarmModalComponent,
    ConfirmDialogComponent,
    InviteSupervisorModalComponent,
    SmartTitleCasePipe,
    RouterOutlet,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class FarmsHubComponent implements OnInit {
  readonly authState = inject(AuthStateService);
  private readonly dashboardService = inject(DashboardService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notifications = inject(NotificationService);

  public receivedInvitations: FarmInvitation[] = [];
  public sentInvitations: FarmInvitation[] = [];
  public farmStats: Record<string, FarmCardStats> = {};
  public addFarmOpen = false;
  public farmToEdit: Farm | null = null;
  public farmToDelete: Farm | null = null;
  public deletingFarmId: string | null = null;
  public inviteFarm: Farm | null = null;
  public invitationSubTab: 'received' | 'sent' = 'received';
  public readonly loading = signal(true);
  public invitationAction: { id: string; action: 'accept' | 'reject' } | null = null;
  public sentInvitationActionId: string | null = null;
  private readonly invitationId = this.route.snapshot.queryParamMap.get('invitationId');
  private readonly invitationToken = this.route.snapshot.queryParamMap.get('inviteToken');

  public get showFarmsHeader(): boolean {
    return this.router.url.split(/[?#]/, 1)[0].replace(/\/+$/, '') === '/farms/my-farms';
  }

  async ngOnInit(): Promise<void> {
    await this.loadDashboard();
  }

  public get ownedFarms(): Farm[] {
    return this.authState.user()?.ownedFarms ?? [];
  }

  public get allFarms(): Farm[] {
    const user = this.authState.user();
    return [...new Map([
      ...(user?.ownedFarms ?? []),
      ...(user?.managedFarms ?? []),
    ].map((farm) => [farm.id, farm])).values()];
  }

  public isFarmOwner(farm: Farm): boolean {
    return this.ownedFarms.some((ownedFarm) => ownedFarm.id === farm.id);
  }

  public get pendingInvitations(): FarmInvitation[] {
    return this.receivedInvitations.filter((invitation) => invitation.status === 'PENDING');
  }

  public selectInvitationSubTab(tab: 'received' | 'sent'): void {
    this.invitationSubTab = tab;
  }

  public async loadDashboard(): Promise<void> {
    const requestedUserId = this.authState.user()?.id;
    const requestedAccessToken = this.authState.accessToken;
    const isCurrentSession = (): boolean =>
      Boolean(
        requestedUserId &&
        requestedAccessToken &&
        this.authState.user()?.id === requestedUserId &&
        this.authState.accessToken === requestedAccessToken,
      );
    if (!isCurrentSession()) {
      this.loading.set(false);
      return;
    }
    try {
      const dashboardData = await this.dashboardService.getDashboardData((fresh) => {
        if (!isCurrentSession()) {
          return;
        }
        this.authState.setUser(fresh.me);
        this.receivedInvitations = fresh.receivedInvitations;
        this.sentInvitations = fresh.sentInvitations ?? [];
        this.authState.setPendingInvitationCount(this.pendingInvitations.length);
      });
      if (!isCurrentSession()) {
        return;
      }
      this.authState.setUser(dashboardData.user);
      this.receivedInvitations = dashboardData.receivedInvitations;
      this.sentInvitations = dashboardData.sentInvitations ?? [];
      this.authState.setPendingInvitationCount(this.pendingInvitations.length);
      const farms = [
        ...dashboardData.user.ownedFarms,
        ...dashboardData.user.managedFarms,
      ];
      const uniqueFarms = [...new Map(farms.map((farm) => [farm.id, farm])).values()];
      const stats = await Promise.all(
        uniqueFarms.map(async (farm) => [
          farm.id,
          await this.dashboardService.getFarmCardStats(farm.id, (fresh) => {
            if (isCurrentSession()) {
              this.farmStats = { ...this.farmStats, [farm.id]: fresh };
            }
          }),
        ] as const),
      );
      if (!isCurrentSession()) {
        return;
      }
      this.farmStats = Object.fromEntries(stats);
    } catch (error) {
      if (!isCurrentSession()) {
        return;
      }
      console.error('Could not load dashboard data.', error);
      this.notifications.error(error instanceof Error ? error.message : 'Could not load dashboard.');
    } finally {
      this.loading.set(false);
    }
  }

  public formatArea(area: number | null | undefined): string {
    return area == null ? 'Area not set' : `${new Intl.NumberFormat().format(area)} Acres`;
  }

  public statsFor(farmId: string): FarmCardStats | null {
    return this.farmStats[farmId] ?? null;
  }

  public openAddFarm(): void {
    this.addFarmOpen = true;
  }

  public async closeAddFarm(created: boolean): Promise<void> {
    this.addFarmOpen = false;
    if (created) {
      await this.loadDashboard();
    }
  }

  public openEditFarm(farm: Farm): void {
    if (this.isFarmOwner(farm)) {
      this.farmToEdit = farm;
    }
  }

  public async closeEditFarm(saved: boolean): Promise<void> {
    this.farmToEdit = null;
    if (saved) {
      await this.loadDashboard();
    }
  }

  public requestFarmDelete(farm: Farm): void {
    if (this.isFarmOwner(farm) && !this.deletingFarmId) {
      this.farmToDelete = farm;
    }
  }

  public cancelFarmDelete(): void {
    if (!this.deletingFarmId) {
      this.farmToDelete = null;
    }
  }

  public async confirmFarmDelete(): Promise<void> {
    const farm = this.farmToDelete;
    if (!farm || !this.isFarmOwner(farm) || this.deletingFarmId) {
      return;
    }
    this.deletingFarmId = farm.id;
    try {
      await this.dashboardService.deleteFarm(farm.id);
      this.farmToDelete = null;
      this.notifications.success('Farm and its data deleted.');
      if (this.authState.activeFarmId() === farm.id) {
        this.authState.setActiveFarmId('');
        await this.router.navigate(['/farms', 'my-farms'], { replaceUrl: true });
      }
      await this.loadDashboard();
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not delete farm.');
    } finally {
      this.deletingFarmId = null;
    }
  }

  public openInviteModal(farm: Farm): void {
    this.inviteFarm = farm;
  }

  public closeInviteModal(): void {
    this.inviteFarm = null;
  }

  public onSupervisorInvitationSent(): void {
    this.closeInviteModal();
    void this.loadDashboard();
  }

  public openFarm(farm: Farm): void {
    const farmId = String(farm.id);
    const normalizedFarmId = normalizeFarmId(farmId);
    if (!normalizedFarmId) {
      this.notifications.error('Farm ID is invalid.');
      return;
    }
    this.dashboardService.selectFarm(normalizedFarmId);
    void this.router.navigate(['/farms', farmId, 'workspace', 'entry']);
  }

  public async respondToInvitation(invitation: FarmInvitation, accept: boolean): Promise<void> {
    if (this.invitationAction) {
      return;
    }
    this.invitationAction = { id: invitation.id, action: accept ? 'accept' : 'reject' };
    try {
      const token = invitation.id === this.invitationId ? this.invitationToken : null;
      const updatedInvitation = await this.dashboardService.respondToInvitation(invitation.id, accept, token);
      this.receivedInvitations = this.receivedInvitations.map((item) =>
        item.id === invitation.id ? updatedInvitation : item,
      );
      this.authState.setPendingInvitationCount(this.pendingInvitations.length);
      if (accept) {
        await this.router.navigate(['/farms', 'my-farms']);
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
    } finally {
      this.invitationAction = null;
    }
  }

  public async revokeSentInvitation(invitation: FarmInvitation): Promise<void> {
    if (this.sentInvitationActionId || invitation.status !== 'PENDING') {
      return;
    }
    this.sentInvitationActionId = invitation.id;
    try {
      await this.dashboardService.revokeInvitation(invitation.id);
      this.sentInvitations = this.sentInvitations.map((item) =>
        item.id === invitation.id
          ? { ...item, status: 'CANCELLED', responded_at: new Date().toISOString() }
          : item,
      );
      this.notifications.success('Invitation cancelled.');
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not cancel invitation.');
    } finally {
      this.sentInvitationActionId = null;
    }
  }

}

export { FarmsHubComponent as DashboardComponent };
