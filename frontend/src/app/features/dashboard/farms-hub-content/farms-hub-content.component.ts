import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { SkeletonLoaderComponent } from '../../../shared/components/skeleton-loader/skeleton-loader.component';
import type { Farm } from '../../../shared/models/farm.models';
import type { FarmInvitation } from '../../../shared/models/invitation.models';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';
import { FarmsHubComponent } from '../farms-hub/farms-hub.component';
import type { FarmCardChunk } from '../farms-hub/farms-hub.models';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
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
    NormalizeTextDirective,
  ],
  templateUrl: './farms-hub-content.component.html',
  styleUrl: './farms-hub-content.component.scss',
})
export class FarmsHubContentComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hub = inject(FarmsHubComponent);
  private readonly farmsHubContentService = inject(FarmsHubContentService);

  protected readonly activeTab = signal<FarmsHubTab>('owned');
  protected readonly chunkActionsDialogFarmId = signal<string | null>(null);
  protected readonly loading = this.hub.loading;
  protected readonly chunkActions = this.hub.chunkActions;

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
      const tab = data['hubTab'] as FarmsHubTab;
      this.activeTab.set(tab);
      if (tab === 'invitations') {
        void this.hub.loadInvitations();
      } else {
        void this.hub.loadDashboard();
      }
    });
  }

  protected get ownedFarms(): Farm[] {
    return this.hub.ownedFarms;
  }

  protected get supervisedFarms(): Farm[] {
    return this.hub.supervisedFarms;
  }

  protected get farmsForSelectedTab(): Farm[] {
    return this.farmListTab === 'owned' ? this.ownedFarms : this.supervisedFarms;
  }

  protected openChunkActionsDialog(farmId: string, event: Event): void {
    event.stopPropagation();
    this.chunkActionsDialogFarmId.set(farmId);
    void this.hub.ensureChunkActionsLoaded();
  }

  protected closeChunkActionsDialog(event?: Event): void {
    event?.stopPropagation();
    this.chunkActionsDialogFarmId.set(null);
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

  protected activeChunksCount(farmId: string): number {
    return (this.statsFor(farmId)?.chunks ?? []).filter(
      (chunk) => chunk.is_active && !chunk.isDisabled,
    ).length;
  }

  protected isFarmCardChunkChanging(farmId: string, chunkId: string): boolean {
    return this.hub.isFarmCardChunkChanging(farmId, chunkId);
  }

  protected toggleFarmCardChunk(farm: Farm, chunk: FarmCardChunk, event: Event): Promise<void> {
    return this.hub.toggleFarmCardChunk(farm, chunk, event);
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

  protected chunkCodesForFarm(farmId: string): string {
    return this.hub.chunkCodesForFarm(farmId);
  }

  protected setChunkCodesForFarm(farmId: string, event: Event): void {
    this.hub.setChunkCodesForFarm(farmId, (event.target as HTMLInputElement).value);
  }

  protected selectedChunkActionCodesForFarm(farmId: string): string[] {
    return this.hub.selectedChunkActionCodesForFarm(farmId);
  }

  protected allChunkActionsSelectedForFarm(farmId: string): boolean {
    return this.hub.allChunkActionsSelectedForFarm(farmId);
  }

  protected allChunkActionsLockedForFarm(farmId: string): boolean {
    return this.hub.allChunkActionsLockedForFarm(farmId);
  }

  protected isChunkActionLockedForFarm(farmId: string, code: string): boolean {
    return this.hub.isChunkActionLockedForFarm(farmId, code);
  }

  protected someChunkActionsSelectedForFarm(farmId: string): boolean {
    return this.hub.someChunkActionsSelectedForFarm(farmId);
  }

  protected toggleChunkActionForFarm(farmId: string, code: string, event: Event): Promise<void> {
    return this.hub.toggleChunkActionForFarm(
      farmId,
      code,
      (event.target as HTMLInputElement).checked,
    );
  }

  protected selectAllChunkActionsForFarm(farmId: string, event: Event): Promise<void> {
    return this.hub.selectAllChunkActionsForFarm(
      farmId,
      (event.target as HTMLInputElement).checked,
    );
  }

  protected isAddingChunksToFarm(farmId: string): boolean {
    return this.hub.isAddingChunksToFarm(farmId);
  }

  protected isSyncingChunkActionsForFarm(farmId: string): boolean {
    return this.hub.isSyncingChunkActionsForFarm(farmId);
  }

  protected addChunksToFarm(farm: Farm, event: SubmitEvent): Promise<void> {
    return this.hub.addChunksToFarm(farm, event);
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
