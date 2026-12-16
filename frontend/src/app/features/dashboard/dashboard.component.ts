import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { ChunkAction, Farm, FarmActionUsageCount, FarmInvitation } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { AddFarmModalComponent } from './add-farm-modal.component';
import { DashboardService } from './dashboard.service';
import { InviteSupervisorModalComponent } from './invite-supervisor-modal.component';
import { ConfirmDialogComponent } from '../../shared/dialogs/confirm-dialog.component';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { normalizeFarmId } from '../../shared/utils/farm-id.util';
import { ChunkActionsService } from '../farm-workspace/chunk-actions.service';
import { FarmWorkspaceService, parseChunkCodeInput } from './farm-workspace.service';

export interface FarmCardStats {
  chunksCount: number;
  activeSupervisorCount: number;
  workersCount: number;
  godownStockValue: number;
  chunks: FarmCardChunk[];
  effectiveActions?: ChunkAction[];
  actionUsageCounts: FarmActionUsageCount[];
}

export interface FarmCardChunk {
  id: string;
  chunkCode: string;
  is_active: boolean;
  isDisabled: boolean;
  canDisable: boolean;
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
  private readonly farmWorkspaceService = inject(FarmWorkspaceService);
  private readonly chunkActionsService = inject(ChunkActionsService);

  public receivedInvitations: FarmInvitation[] = [];
  public sentInvitations: FarmInvitation[] = [];
  public readonly farmStats = signal<Record<string, FarmCardStats>>({});
  public readonly chunkActions = signal<ChunkAction[]>([]);
  public readonly farmListTab = signal<'owned' | 'supervised'>('owned');
  public readonly chunkActionCodesByFarm = signal<Record<string, string[]>>({});
  public addFarmOpen = false;
  public farmToEdit: Farm | null = null;
  public farmToDelete: Farm | null = null;
  public deletingFarmId: string | null = null;
  public inviteFarm: Farm | null = null;
  public invitationSubTab: 'received' | 'sent' = 'received';
  public readonly loading = signal(true);
  public invitationAction: { id: string; action: 'accept' | 'reject' } | null = null;
  public sentInvitationActionId: string | null = null;
  public readonly chunkCodesByFarm = signal<Record<string, string>>({});
  public readonly addingChunksFarmIds = signal<ReadonlySet<string>>(new Set());
  public readonly syncingChunkActionFarmIds = signal<ReadonlySet<string>>(new Set());
  public readonly changingFarmCardChunkKeys = signal<ReadonlySet<string>>(new Set());
  private readonly invitationId = this.route.snapshot.queryParamMap.get('invitationId');
  private readonly invitationToken = this.route.snapshot.queryParamMap.get('inviteToken');

  public get showFarmsHeader(): boolean {
    return this.router.url.split(/[?#]/, 1)[0].replace(/\/+$/, '') === '/farms/my-farms';
  }

  async ngOnInit(): Promise<void> {
    await this.loadDashboard();
  }

  public get ownedFarms(): Farm[] {
    return [...(this.authState.user()?.ownedFarms ?? [])]
      .sort((left, right) => Number(left.id) - Number(right.id));
  }

  public get supervisedFarms(): Farm[] {
    return [...(this.authState.user()?.managedFarms ?? [])]
      .sort((left, right) => Number(left.id) - Number(right.id));
  }

  public get activeFarmListTab(): 'owned' | 'supervised' {
    const selectedTab = this.farmListTab();
    if (selectedTab === 'owned' && this.ownedFarms.length === 0 && this.supervisedFarms.length > 0) {
      return 'supervised';
    }
    if (selectedTab === 'supervised' && this.supervisedFarms.length === 0 && this.ownedFarms.length > 0) {
      return 'owned';
    }
    return selectedTab;
  }

  public isFarmOwner(farm: Farm): boolean {
    return this.ownedFarms.some((ownedFarm) => ownedFarm.id === farm.id);
  }

  public get pendingInvitations(): FarmInvitation[] {
    return this.receivedInvitations.filter((invitation) => invitation.status === 'PENDING');
  }

  public selectFarmListTab(tab: 'owned' | 'supervised'): void {
    if (tab === 'owned' && this.ownedFarms.length === 0) {
      return;
    }
    if (tab === 'supervised' && this.supervisedFarms.length === 0) {
      return;
    }
    this.farmListTab.set(tab);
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
      this.chunkActions.set(await this.chunkActionsService.getActive());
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
              this.farmStats.update((stats) => ({ ...stats, [farm.id]: fresh }));
            }
          }),
        ] as const),
      );
      if (!isCurrentSession()) {
        return;
      }
      this.farmStats.set(Object.fromEntries(stats));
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
    return this.farmStats()[farmId] ?? null;
  }

  public isFarmCardChunkChanging(farmId: string, chunkId: string): boolean {
    return this.changingFarmCardChunkKeys().has(`${farmId}:${chunkId}`);
  }

  public async toggleFarmCardChunk(farm: Farm, chunk: FarmCardChunk, event: Event): Promise<void> {
    event.stopPropagation();
    const farmId = normalizeFarmId(farm.id);
    if (!farmId) {
      this.notifications.error('Farm ID is invalid.');
      return;
    }

    const key = `${farmId}:${chunk.id}`;
    if (this.changingFarmCardChunkKeys().has(key)) {
      return;
    }
    const existingChunk = this.farmStats()[farmId]?.chunks.find((item) => item.id === chunk.id);
    if (!existingChunk) {
      return;
    }

    const nextIsDisabled = !existingChunk.isDisabled;
    if (nextIsDisabled && !existingChunk.canDisable) {
      this.notifications.error('Active records exist — cannot disable');
      return;
    }
    this.changingFarmCardChunkKeys.update((keys) => new Set(keys).add(key));
    this.updateFarmCardChunkStatus(farmId, chunk.id, nextIsDisabled);
    try {
      const updatedChunk = await this.farmWorkspaceService.toggleChunkStatus(chunk.id, nextIsDisabled);
      this.updateFarmCardChunkStatus(farmId, chunk.id, updatedChunk.isDisabled);
    } catch (error) {
      this.updateFarmCardChunkStatus(farmId, chunk.id, existingChunk.isDisabled);
      this.notifications.error(error instanceof Error ? error.message : 'Could not update this chunk.');
    } finally {
      this.changingFarmCardChunkKeys.update((keys) => {
        const remaining = new Set(keys);
        remaining.delete(key);
        return remaining;
      });
    }
  }

  private updateFarmCardChunkStatus(farmId: string, chunkId: string, isDisabled: boolean): void {
    const stats = this.farmStats()[farmId];
    if (!stats) {
      return;
    }
    const chunks = stats.chunks.map((chunk) =>
      chunk.id === chunkId ? { ...chunk, isDisabled } : chunk,
    );
    this.farmStats.update((currentStats) => ({
      ...currentStats,
      [farmId]: {
        ...stats,
        chunks,
        chunksCount: chunks.length,
      },
    }));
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

  public chunkCodesForFarm(farmId: string): string {
    return this.chunkCodesByFarm()[farmId] ?? '';
  }

  public setChunkCodesForFarm(farmId: string, value: string): void {
    this.chunkCodesByFarm.update((codes) => ({ ...codes, [farmId]: value }));
  }

  public selectedChunkActionCodesForFarm(farmId: string): string[] {
    const activeCodes = new Set<string>(this.chunkActions().map((action) => action.code));
    const selectedCodes = this.chunkActionCodesByFarm()[farmId] ??
      (this.farmStats()[farmId]?.effectiveActions ?? []).map((action) => action.code);
    const lockedCodes = (this.farmStats()[farmId]?.actionUsageCounts ?? [])
      .filter((usage) => usage.recordedEntryCount > 0)
      .map((usage) => usage.code);
    return [...new Set([...selectedCodes, ...lockedCodes])]
      .filter((code) => activeCodes.has(code));
  }

  public isChunkActionLockedForFarm(farmId: string, code: string): boolean {
    return (this.farmStats()[farmId]?.actionUsageCounts ?? [])
      .some((usage) => usage.code === code && usage.recordedEntryCount > 0);
  }

  public allChunkActionsLockedForFarm(farmId: string): boolean {
    const activeCodes = this.chunkActions().map((action) => action.code);
    return activeCodes.length > 0 &&
      activeCodes.every((code) => this.isChunkActionLockedForFarm(farmId, code));
  }

  public allChunkActionsSelectedForFarm(farmId: string): boolean {
    const activeCodes = this.chunkActions().map((action) => action.code);
    const selectedCodes = new Set(this.selectedChunkActionCodesForFarm(farmId));
    return activeCodes.length > 0 && activeCodes.every((code) => selectedCodes.has(code));
  }

  public someChunkActionsSelectedForFarm(farmId: string): boolean {
    const selectedCount = this.selectedChunkActionCodesForFarm(farmId).length;
    return selectedCount > 0 && !this.allChunkActionsSelectedForFarm(farmId);
  }

  public async toggleChunkActionForFarm(
    farmId: string,
    code: string,
    checked: boolean,
  ): Promise<void> {
    if (
      this.syncingChunkActionFarmIds().has(farmId) ||
      this.isChunkActionLockedForFarm(farmId, code)
    ) {
      return;
    }
    const previousCodes = this.selectedChunkActionCodesForFarm(farmId);
    const selectedCodes = new Set(this.selectedChunkActionCodesForFarm(farmId));
    if (checked) {
      selectedCodes.add(code);
    } else {
      selectedCodes.delete(code);
    }
    this.chunkActionCodesByFarm.update((codesByFarm) => ({
      ...codesByFarm,
      [farmId]: [...selectedCodes],
    }));
    this.syncingChunkActionFarmIds.update((farmIds) => new Set(farmIds).add(farmId));
    try {
      const effectiveActions = await this.farmWorkspaceService.syncFarmChunkActions(
        farmId,
        [...selectedCodes],
      );
      this.chunkActionCodesByFarm.update((codesByFarm) => ({
        ...codesByFarm,
        [farmId]: effectiveActions.map((action) => action.code),
      }));
      this.farmStats.update((stats) => {
        const current = stats[farmId];
        return current
          ? { ...stats, [farmId]: { ...current, effectiveActions } }
          : stats;
      });
    } catch (error) {
      this.chunkActionCodesByFarm.update((codesByFarm) => ({
        ...codesByFarm,
        [farmId]: previousCodes,
      }));
      this.notifications.error(
        error instanceof Error ? error.message : 'Could not update farm actions.',
      );
    } finally {
      this.syncingChunkActionFarmIds.update((farmIds) => {
        const remaining = new Set(farmIds);
        remaining.delete(farmId);
        return remaining;
      });
    }
  }

  public async selectAllChunkActionsForFarm(farmId: string, checked: boolean): Promise<void> {
    if (
      this.syncingChunkActionFarmIds().has(farmId) ||
      this.allChunkActionsLockedForFarm(farmId)
    ) {
      return;
    }
    const previousCodes = this.selectedChunkActionCodesForFarm(farmId);
    const actionCodes = checked
      ? this.chunkActions().map((action) => action.code)
      : this.chunkActions()
        .map((action) => action.code)
        .filter((code) => this.isChunkActionLockedForFarm(farmId, code));
    this.chunkActionCodesByFarm.update((codesByFarm) => ({
      ...codesByFarm,
      [farmId]: actionCodes,
    }));
    this.syncingChunkActionFarmIds.update((farmIds) => new Set(farmIds).add(farmId));
    try {
      const effectiveActions = await this.farmWorkspaceService.syncFarmChunkActions(
        farmId,
        actionCodes,
      );
      this.chunkActionCodesByFarm.update((codesByFarm) => ({
        ...codesByFarm,
        [farmId]: effectiveActions.map((action) => action.code),
      }));
      this.farmStats.update((stats) => {
        const current = stats[farmId];
        return current
          ? { ...stats, [farmId]: { ...current, effectiveActions } }
          : stats;
      });
    } catch (error) {
      this.chunkActionCodesByFarm.update((codesByFarm) => ({
        ...codesByFarm,
        [farmId]: previousCodes,
      }));
      this.notifications.error(
        error instanceof Error ? error.message : 'Could not update farm actions.',
      );
    } finally {
      this.syncingChunkActionFarmIds.update((farmIds) => {
        const remaining = new Set(farmIds);
        remaining.delete(farmId);
        return remaining;
      });
    }
  }

  public isAddingChunksToFarm(farmId: string): boolean {
    return this.addingChunksFarmIds().has(farmId);
  }

  public isSyncingChunkActionsForFarm(farmId: string): boolean {
    return this.syncingChunkActionFarmIds().has(farmId);
  }

  public async addChunksToFarm(farm: Farm, event: SubmitEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    const farmId = normalizeFarmId(farm.id);
    if (!farmId || this.isAddingChunksToFarm(farmId)) {
      if (!farmId) {
        this.notifications.error('Farm ID is invalid.');
      }
      return;
    }

    let chunkCodes: string[];
    try {
      chunkCodes = parseChunkCodeInput(this.chunkCodesForFarm(farmId));
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Use valid chunk codes.');
      return;
    }
    const existingCodes = new Set(
      (this.farmStats()[farmId]?.chunks ?? []).map((chunk) => chunk.chunkCode.toUpperCase()),
    );
    const duplicateCode = chunkCodes.find((code) => existingCodes.has(code.toUpperCase()));
    if (duplicateCode) {
      this.notifications.error(`Chunk ${duplicateCode.toUpperCase()} already added.`);
      return;
    }
    const actionCodes = this.selectedChunkActionCodesForFarm(farmId);

    this.addingChunksFarmIds.update((farmIds) => new Set(farmIds).add(farmId));
    try {
      await this.farmWorkspaceService.addChunks(farmId, chunkCodes, actionCodes);
      this.setChunkCodesForFarm(farmId, '');
      this.notifications.success(`${chunkCodes.length} chunk${chunkCodes.length === 1 ? '' : 's'} added.`);
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not add chunks.');
      return;
    } finally {
      this.addingChunksFarmIds.update((farmIds) => {
        const updatingFarmIds = new Set(farmIds);
        updatingFarmIds.delete(farmId);
        return updatingFarmIds;
      });
    }

    try {
      const freshStats = await this.dashboardService.getFarmCardStats(farmId);
      this.farmStats.update((stats) => ({ ...stats, [farmId]: freshStats }));
    } catch (error) {
      this.notifications.error(
        error instanceof Error
          ? `Chunks were added, but farm stats could not be refreshed: ${error.message}`
          : 'Chunks were added, but farm stats could not be refreshed.',
      );
    }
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
