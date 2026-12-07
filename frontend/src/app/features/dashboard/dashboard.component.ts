import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { skip } from 'rxjs';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { Farm, FarmInvitation } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader.component';
import { AddFarmModalComponent } from './add-farm-modal.component';
import { DashboardService } from './dashboard.service';
import { InviteSupervisorModalComponent } from './invite-supervisor-modal.component';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';

interface FarmCardStats {
  chunksCount: number;
  activeSupervisorCount: number;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    AddFarmModalComponent,
    EmptyStateComponent,
    InviteSupervisorModalComponent,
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
  private readonly destroyRef = inject(DestroyRef);
  private readonly notifications = inject(NotificationService);

  protected pendingInvitations: FarmInvitation[] = [];
  protected sentInvitations: FarmInvitation[] = [];
  protected farmStats: Record<string, FarmCardStats> = {};
  protected addFarmOpen = false;
  protected inviteFarm: Farm | null = null;
  protected activeTab: 'owned' | 'managed' | 'invitations' = 'owned';
  protected invitationSubTab: 'received' | 'sent' = 'received';
  protected readonly loading = signal(true);
  protected invitationAction: { id: string; action: 'accept' | 'reject' } | null = null;
  protected sentInvitationActionId: string | null = null;
  private readonly invitationId = this.route.snapshot.queryParamMap.get('invitationId');
  private readonly invitationToken = this.route.snapshot.queryParamMap.get('inviteToken');

  async ngOnInit(): Promise<void> {
    this.applyRequestedTab(this.route.snapshot.queryParamMap.get('tab'));
    this.route.queryParamMap
      .pipe(skip(1), takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => this.applyRequestedTab(params.get('tab')));
    await this.loadDashboard();
  }

  protected get ownedFarms(): Farm[] {
    return this.authState.user()?.ownedFarms ?? [];
  }

  protected get managedFarms(): Farm[] {
    return this.authState.user()?.managedFarms ?? [];
  }

  protected async selectTab(tab: 'owned' | 'managed' | 'invitations'): Promise<void> {
    this.activeTab = tab;
    await this.updateTabInUrl(this.dashboardTabToQueryParam(tab));
  }

  protected selectInvitationSubTab(tab: 'received' | 'sent'): void {
    this.invitationSubTab = tab;
  }

  protected async loadDashboard(): Promise<void> {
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
        this.pendingInvitations = fresh.pendingInvitations;
        this.sentInvitations = fresh.sentInvitations ?? [];
      });
      if (!isCurrentSession()) {
        return;
      }
      this.authState.setUser(dashboardData.user);
      this.pendingInvitations = dashboardData.pendingInvitations;
      this.sentInvitations = dashboardData.sentInvitations ?? [];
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

  protected onSupervisorInvitationSent(): void {
    this.closeInviteModal();
    void this.loadDashboard();
  }

  protected openFarm(farm: Farm): void {
    this.dashboardService.selectFarm(farm.id);
    void this.router.navigate(['/farms', farm.id]);
  }

  protected async respondToInvitation(invitation: FarmInvitation, accept: boolean): Promise<void> {
    if (this.invitationAction) {
      return;
    }
    this.invitationAction = { id: invitation.id, action: accept ? 'accept' : 'reject' };
    try {
      const token = invitation.id === this.invitationId ? this.invitationToken : null;
      await this.dashboardService.respondToInvitation(invitation.id, accept, token);
      this.pendingInvitations = this.pendingInvitations.filter((item) => item.id !== invitation.id);
      if (accept) {
        await this.selectTab('managed');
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

  protected async revokeSentInvitation(invitation: FarmInvitation): Promise<void> {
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

  private updateTabInUrl(tab: 'farms' | 'managed' | 'invitations'): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private applyRequestedTab(requestedTab: string | null): void {
    this.activeTab = requestedTab === 'managed'
      ? 'managed'
      : requestedTab === 'invitations' || requestedTab === 'invites'
        ? 'invitations'
        : 'owned';
    const canonicalTab = this.dashboardTabToQueryParam(this.activeTab);
    if (requestedTab !== canonicalTab) {
      void this.updateTabInUrl(canonicalTab);
    }
  }

  private dashboardTabToQueryParam(tab: 'owned' | 'managed' | 'invitations'): 'farms' | 'managed' | 'invitations' {
    return tab === 'owned' ? 'farms' : tab;
  }

}
