import { Injectable, inject } from '@angular/core';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { ChunkAction, FarmActionUsageCount } from '../../../shared/models/chunk.models';
import { Farm } from '../../../shared/models/farm.models';
import { FarmInvitation } from '../../../shared/models/invitation.models';
import { AppUser } from '../../../shared/models/user.models';
import { RegisterFarmInput } from '../../farm-setup/farm-setup.models';

interface DashboardInvitationsData {
  receivedInvitations: FarmInvitation[];
  sentInvitations: FarmInvitation[];
}

interface FarmCardStatsMasterData {
  chunks: Array<{
    id: string;
    chunk_code: string;
    is_active: boolean;
    isDisabled: boolean;
    canDisable: boolean;
  }>;
  effectiveActions: ChunkAction[];
  actionUsageCounts: FarmActionUsageCount[];
  members: Array<{ role: string; is_active: boolean }>;
}

interface FarmCardStatsBatchResponse {
  [key: `master${number}`]: FarmCardStatsMasterData;
  [key: `workers${number}`]: Array<{ id: string }>;
  [key: `stock${number}`]: Array<{ stockValue: number }>;
}

export interface FarmCardStatsData {
  chunksCount: number;
  activeSupervisorCount: number;
  workersCount: number;
  godownStockValue: number;
  chunks: Array<{
    id: string;
    chunkCode: string;
    is_active: boolean;
    isDisabled: boolean;
    canDisable: boolean;
  }>;
  effectiveActions: ChunkAction[];
  actionUsageCounts: FarmActionUsageCount[];
}

@Injectable({ providedIn: 'root' })
export class FarmsDataService {
  private readonly authState = inject(AuthStateService);
  private readonly graphql = inject(GraphqlService);

  async refreshCurrentUser(): Promise<AppUser> {
    const userId = this.authState.user()?.id;
    const accessToken = this.authState.accessToken;
    const result = await this.graphql.request<{ me: AppUser }>(`
      query DashboardRefreshCurrentUser {
        me {
          id name mobile email
          ownedFarms { id farm_name location total_area }
          managedFarms { id farm_name location total_area }
          workerFarms { id farm_name location total_area }
          farmMemberships { role farm { id farm_name location total_area } }
        }
      }
    `);
    if (
      userId &&
      accessToken &&
      this.authState.user()?.id === userId &&
      this.authState.accessToken === accessToken
    ) {
      this.authState.setUser(result.me);
    }
    return result.me;
  }

  async getDashboardInvitations(onRefresh?: (data: DashboardInvitationsData) => void): Promise<{
    receivedInvitations: FarmInvitation[];
    sentInvitations: FarmInvitation[];
  }> {
    const result = await this.graphql.request<DashboardInvitationsData>(`
      query DashboardGetInvitations {
        receivedInvitations: myReceivedInvitations {
          id farm_id farm_name location owner_name owner_email owner_mobile
          invited_by_name invitee_email invitee_mobile invitee_name
          assigned_chunks { id chunk_code area_size }
          role status created_at responded_at
        }
        sentInvitations: mySentInvitations {
          id farm_id farm_name location owner_name owner_email owner_mobile
          invited_by_name invitee_email invitee_mobile invitee_name
          assigned_chunks { id chunk_code area_size }
          role status created_at responded_at
        }
      }
    `, {}, onRefresh);
    return {
      receivedInvitations: result.receivedInvitations,
      sentInvitations: result.sentInvitations,
    };
  }

  async getPendingInvitationCount(onRefresh?: (count: number) => void): Promise<number> {
    const result = await this.graphql.request<{
      myReceivedInvitations: Array<{ status: FarmInvitation['status'] }>;
    }>(`
      query DashboardGetPendingInvitationCount {
        myReceivedInvitations { status }
      }
    `, {}, (fresh) => onRefresh?.(
      fresh.myReceivedInvitations.filter((invitation) => invitation.status === 'PENDING').length,
    ));
    return result.myReceivedInvitations.filter((invitation) => invitation.status === 'PENDING').length;
  }

  async getFarmCardStatsBatch(
    farmIds: string[],
    onRefresh?: (stats: Record<string, FarmCardStatsData>) => void,
  ): Promise<Record<string, FarmCardStatsData>> {
    const uniqueFarmIds = [...new Set(farmIds)];
    if (!uniqueFarmIds.length) {
      return {};
    }

    const variableDefinitions = uniqueFarmIds
      .map((_, index) => `$farmId${index}: ID!`)
      .join(', ');
    const fields = uniqueFarmIds.map((_, index) => `
      master${index}: getFarmMasterData(farmId: $farmId${index}) {
        chunks { id chunk_code is_active isDisabled canDisable }
        effectiveActions { id code label sortOrder isActive }
        actionUsageCounts { code recordedEntryCount }
        members { role is_active }
      }
      workers${index}: farmWorkers(farmId: $farmId${index}) { id }
      stock${index}: godownStockSummary(farmId: $farmId${index}) { stockValue }
    `).join('\n');
    const query = `
      query DashboardGetFarmCardStatsBatch(${variableDefinitions}) {
        ${fields}
      }
    `;
    const variables = Object.fromEntries(
      uniqueFarmIds.map((farmId, index) => [`farmId${index}`, farmId]),
    );
    const mapStats = (response: FarmCardStatsBatchResponse): Record<string, FarmCardStatsData> =>
      Object.fromEntries(uniqueFarmIds.map((farmId, index) => [
        farmId,
        this.toFarmCardStats(
          response[`master${index}`],
          response[`workers${index}`] ?? [],
          response[`stock${index}`] ?? [],
        ),
      ]));
    const result = await this.graphql.request<FarmCardStatsBatchResponse>(
      query,
      variables,
      (fresh) => onRefresh?.(mapStats(fresh)),
    );
    return mapStats(result);
  }

  async getFarmCardStats(
    farmId: string,
    onRefresh?: (stats: FarmCardStatsData) => void,
  ): Promise<FarmCardStatsData> {
    const result = await this.graphql.request<{
      getFarmMasterData: FarmCardStatsMasterData;
      farmWorkers: Array<{ id: string }>;
      godownStockSummary: Array<{ stockValue: number }>;
    }>(`
      query DashboardGetFarmCardStats($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          chunks { id chunk_code is_active isDisabled canDisable }
          effectiveActions { id code label sortOrder isActive }
          actionUsageCounts { code recordedEntryCount }
          members { role is_active }
        }
        farmWorkers(farmId: $farmId) { id }
        godownStockSummary(farmId: $farmId) { stockValue }
      }
    `, { farmId }, (fresh) => onRefresh?.(this.toFarmCardStats(
      fresh.getFarmMasterData,
      fresh.farmWorkers ?? [],
      fresh.godownStockSummary ?? [],
    )));
    return this.toFarmCardStats(
      result.getFarmMasterData,
      result.farmWorkers ?? [],
      result.godownStockSummary ?? [],
    );
  }

  private toFarmCardStats(
    masterData: FarmCardStatsMasterData,
    workers: Array<{ id: string }>,
    stock: Array<{ stockValue: number }>,
  ): FarmCardStatsData {
    return {
      chunksCount: masterData.chunks.length,
      activeSupervisorCount: masterData.members.filter(
        (member) => member.role === 'SUPERVISOR' && member.is_active,
      ).length,
      workersCount: workers.length,
      godownStockValue: stock.reduce((total, item) => total + item.stockValue, 0),
      chunks: masterData.chunks.map((chunk) => ({
        id: chunk.id,
        chunkCode: chunk.chunk_code,
        is_active: chunk.is_active,
        isDisabled: chunk.isDisabled,
        canDisable: chunk.canDisable,
      })),
      effectiveActions: masterData.effectiveActions ?? [],
      actionUsageCounts: masterData.actionUsageCounts ?? [],
    };
  }

  async getFarmInvitations(farmId: string): Promise<FarmInvitation[]> {
    const result = await this.graphql.request<{ farmInvitations: FarmInvitation[] }>(`
      query DashboardGetFarmInvitations($farmId: ID!) {
        farmInvitations(farmId: $farmId) {
          id farm_id farm_name location owner_name owner_email owner_mobile
          invited_by_name invitee_email invitee_mobile invitee_name
          assigned_chunks { id chunk_code area_size }
          role status created_at responded_at
        }
      }
    `, { farmId });
    return result.farmInvitations;
  }

  async createFarm(input: RegisterFarmInput): Promise<Farm> {
    const result = await this.graphql.request<{ createFarm: Farm }>(`
      mutation DashboardCreateFarm($farmName: String!, $location: String!, $totalArea: Float!) {
        createFarm(farmName: $farmName, location: $location, totalArea: $totalArea) {
          id owner_id farm_name location total_area
        }
      }
    `, input);
    await this.refreshCurrentUser();
    return result.createFarm;
  }

  async updateFarm(farmId: string, input: RegisterFarmInput): Promise<Farm> {
    const result = await this.graphql.request<{ updateFarm: Farm }>(`
      mutation DashboardUpdateFarm($farmId: ID!, $farmName: String!, $location: String!, $totalArea: Float!) {
        updateFarm(farmId: $farmId, farmName: $farmName, location: $location, totalArea: $totalArea) {
          id owner_id farm_name location total_area
        }
      }
    `, { farmId, ...input });
    await this.refreshCurrentUser();
    return result.updateFarm;
  }

  async deleteFarm(farmId: string): Promise<void> {
    await this.graphql.request<{ deleteFarm: boolean }>(`
      mutation DashboardDeleteFarm($farmId: ID!) {
        deleteFarm(farmId: $farmId)
      }
    `, { farmId });
    await this.refreshCurrentUser();
  }

  async inviteSupervisor(
    farmId: string,
    input: {
      email: string | null;
      mobile: string | null;
      name: string | null;
    },
  ): Promise<FarmInvitation> {
    const result = await this.graphql.request<{ inviteFarmMember: FarmInvitation }>(`
      mutation DashboardInviteSupervisor(
        $farmId: ID!
        $email: String
        $mobile: String
        $name: String
        $role: InvitationRole!
      ) {
        inviteFarmMember(
          farmId: $farmId
          email: $email
          mobile: $mobile
          name: $name
          role: $role
        ) {
          id farm_id farm_name location owner_name owner_email owner_mobile
          invited_by_name invitee_email invitee_mobile invitee_name
          assigned_chunks { id chunk_code area_size }
          role status created_at responded_at token
        }
      }
    `, { farmId, ...input, role: 'SUPERVISOR' });
    return result.inviteFarmMember;
  }

  async respondToInvitation(
    invitationId: string,
    accept: boolean,
    token?: string | null,
  ): Promise<FarmInvitation> {
    const result = await this.graphql.request<{ respondToFarmInvitation: FarmInvitation }>(`
      mutation DashboardRespondToInvitation($invitationId: ID!, $accept: Boolean!, $token: String) {
        respondToFarmInvitation(invitationId: $invitationId, accept: $accept, token: $token) {
          id farm_id farm_name location owner_name owner_email owner_mobile
          invited_by_name invitee_email invitee_mobile invitee_name
          assigned_chunks { id chunk_code area_size }
          role status created_at responded_at
        }
      }
    `, { invitationId, accept, token });
    await this.refreshCurrentUser();
    return result.respondToFarmInvitation;
  }

  async revokeInvitation(invitationId: string): Promise<void> {
    await this.graphql.request<{ revokeFarmInvitation: boolean }>(`
      mutation DashboardRevokeInvitation($invitationId: ID!) {
        revokeFarmInvitation(invitationId: $invitationId)
      }
    `, { invitationId });
  }

  selectFarm(farmId: string): void {
    this.authState.setActiveFarmId(farmId);
  }
}
