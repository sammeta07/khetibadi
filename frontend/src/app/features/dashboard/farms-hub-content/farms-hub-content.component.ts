import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { SkeletonLoaderComponent } from '../../../shared/components/skeleton-loader/skeleton-loader.component';
import type { Farm } from '../../../shared/models/farm.models';
import type { FarmInvitation } from '../../../shared/models/invitation.models';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';
import { FarmsHubComponent } from '../farms-hub/farms-hub.component';
import type { FarmDashboardCard } from '../farms-hub/farms-hub.models';
import type { FarmsHubTab } from './farms-hub-content.models';
import { FarmsHubContentService } from './farms-hub-content.service';

@Component({
  selector: 'app-farms-hub-content',
  standalone: true,
  imports: [
    CommonModule,
    EmptyStateComponent,
    SkeletonLoaderComponent,
    SmartTitleCasePipe,
  ],
  templateUrl: './farms-hub-content.component.html',
  styleUrl: './farms-hub-content.component.scss',
})
export class FarmsHubContentComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hub = inject(FarmsHubComponent);
  private readonly farmsHubContentService = inject(FarmsHubContentService);

  readonly initialTab = input<FarmsHubTab | null>(null);
  readonly initialInvitationSubTab = input<'received' | 'sent' | null>(null);
  readonly showInvitationTabs = input(true);
  protected readonly activeTab = signal<FarmsHubTab>(
    this.initialTab() ?? this.tabFromRoute(),
  );
  protected readonly loading = this.hub.loading;

  protected get farmListTab(): 'owned' | 'supervised' {
    return this.hub.activeFarmListTab;
  }

  protected get invitationAction(): FarmsHubComponent['invitationAction'] {
    return this.hub.invitationAction;
  }

  protected get sentInvitationActionId(): string | null {
    return this.hub.sentInvitationActionId;
  }

  ngOnInit(): void {
    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      const routeTab = this.initialTab() ?? data['hubTab'];
      const tab: FarmsHubTab = routeTab === 'owned' ||
        routeTab === 'supervised' ||
        routeTab === 'invitations'
        ? routeTab
        : this.tabFromRoute();
      this.activeTab.set(tab);
      if (tab === 'invitations') {
        const invitationSubTab = this.initialInvitationSubTab() ?? data['invitationSubTab'];
        if (invitationSubTab === 'received' || invitationSubTab === 'sent') {
          this.hub.selectInvitationSubTab(invitationSubTab);
        }
        void this.hub.loadInvitations();
      } else {
        this.hub.farmListTab.set(tab);
        void this.hub.loadDashboard(false, tab);
      }
    });
  }

  private tabFromRoute(): FarmsHubTab {
    const routeTab = this.route.snapshot?.data?.['hubTab'];
    if (routeTab === 'owned' || routeTab === 'supervised' || routeTab === 'invitations') {
      return routeTab;
    }
    const path = this.route.snapshot?.url?.map((segment) => segment.path).join('/') ?? '';
    return path.endsWith('supervised') ? 'supervised' : path.endsWith('owned') ? 'owned' : 'invitations';
  }

  protected get ownedFarms(): Farm[] {
    return this.hub.ownedFarms;
  }

  protected get supervisedFarms(): Farm[] {
    return this.hub.supervisedFarms;
  }

  protected get farmsForSelectedTab(): FarmDashboardCard[] {
    return this.hub.farmCardsForSelectedTab;
  }

  protected isFarmOwner(farm: Farm): boolean {
    return this.hub.isFarmOwner(farm);
  }

  protected get receivedInvitations(): FarmInvitation[] {
    return this.hub.receivedInvitations;
  }

  protected get pendingInvitations(): FarmInvitation[] {
    return this.hub.pendingInvitations;
  }

  protected get sentInvitations(): FarmInvitation[] {
    return this.hub.sentInvitations;
  }

  protected assignedChunkLabel(invitation: FarmInvitation): string {
    return this.farmsHubContentService.assignedChunkLabel(invitation.assigned_chunks);
  }

  protected get invitationSubTab(): 'received' | 'sent' {
    return this.hub.invitationSubTab;
  }

  protected formatArea(area: number | null | undefined): string {
    return this.hub.formatArea(area);
  }

  protected statsFor(farmId: string) {
    return this.hub.statsFor(farmId);
  }

  protected openAddFarm(): void {
    this.hub.openAddFarm();
  }

  protected openEditFarm(farm: Farm): void {
    this.hub.openEditFarm(farm);
  }

  protected requestFarmDelete(farm: Farm): void {
    this.hub.requestFarmDelete(farm);
  }

  protected openInviteModal(farm: Farm): void {
    this.hub.openInviteModal(farm);
  }

  protected openFarm(farm: Farm): void {
    this.hub.openFarm(farm);
  }

  protected selectInvitationSubTab(tab: 'received' | 'sent'): void {
    this.hub.selectInvitationSubTab(tab);
  }

  protected respondToInvitation(invitation: FarmInvitation, accept: boolean): Promise<void> {
    return this.hub.respondToInvitation(invitation, accept);
  }

  protected revokeSentInvitation(invitation: FarmInvitation): Promise<void> {
    return this.hub.revokeSentInvitation(invitation);
  }
}