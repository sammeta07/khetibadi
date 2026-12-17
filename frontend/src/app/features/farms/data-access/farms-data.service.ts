import { Injectable, inject } from '@angular/core';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { ChunkAction, FarmActionUsageCount } from '../../../shared/models/chunk.models';
import { Farm } from '../../../shared/models/farm.models';
import { FarmInvitation } from '../../../shared/models/invitation.models';
import { AppUser } from '../../../shared/models/user.models';
import { RegisterFarmInput } from '../../farm-setup/farm-setup.models';

interface DashboardData {
  me: AppUser;
  receivedInvitations: FarmInvitation[];
  sentInvitations: FarmInvitation[];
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

  async getDashboardData(onRefresh?: (data: DashboardData) => void): Promise<{
    user: AppUser;
    receivedInvitations: FarmInvitation[];
    sentInvitations: FarmInvitation[];
  }> {
    const result = await this.graphql.request<DashboardData>(`
      query DashboardGetData {
        me {
          id name mobile email
          ownedFarms { id farm_name location total_area }
          managedFarms { id farm_name location total_area }
          workerFarms { id farm_name location total_area }
          farmMemberships { role farm { id farm_name location total_area } }
        }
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
      user: result.me,
      receivedInvitations: result.receivedInvitations,
      sentInvitations: result.sentInvitations,
    };
  }

  async getFarmCardStats(
    farmId: string,
    onRefresh?: (stats: {
      chunksCount: number;
      activeSupervisorCount: number;
      workersCount: number;
      godownStockValue: number;
      chunks: Array<{ id: string; chunkCode: string; is_active: boolean; isDisabled: boolean; canDisable: boolean }>;
      effectiveActions: ChunkAction[];
      actionUsageCounts: FarmActionUsageCount[];
    }) => void,
  ): Promise<{
    chunksCount: number;
    activeSupervisorCount: number;
    workersCount: number;
    godownStockValue: number;
    chunks: Array<{ id: string; chunkCode: string; is_active: boolean; isDisabled: boolean; canDisable: boolean }>;
    effectiveActions: ChunkAction[];
    actionUsageCounts: FarmActionUsageCount[];
  }> {
    const toStats = (masterData: {
      chunks: Array<{ id: string; chunk_code: string; is_active: boolean; isDisabled: boolean; canDisable: boolean }>;
      effectiveActions: ChunkAction[];
      actionUsageCounts: FarmActionUsageCount[];
      members: Array<{ role: string; is_active: boolean }>;
      workers: Array<{ id: string }>;
      stock: Array<{ stockValue: number }>;
    }) => ({
      chunksCount: masterData.chunks.length,
      activeSupervisorCount: masterData.members.filter(
        (member) => member.role === 'SUPERVISOR' && member.is_active,
      ).length,
      workersCount: masterData.workers.length,
      godownStockValue: masterData.stock.reduce((total, item) => total + item.stockValue, 0),
      chunks: masterData.chunks.map((chunk) => ({
        id: chunk.id,
        chunkCode: chunk.chunk_code,
        is_active: chunk.is_active,
        isDisabled: chunk.isDisabled,
        canDisable: chunk.canDisable,
      })),
      effectiveActions: masterData.effectiveActions ?? [],
      actionUsageCounts: masterData.actionUsageCounts ?? [],
    });
    const result = await this.graphql.request<{
      getFarmMasterData: {
        chunks: Array<{ id: string; chunk_code: string; is_active: boolean; isDisabled: boolean; canDisable: boolean }>;
        effectiveActions: ChunkAction[];
        actionUsageCounts: FarmActionUsageCount[];
        members: Array<{ role: string; is_active: boolean }>;
      };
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
    `, { farmId }, (fresh) => onRefresh?.(toStats({
      ...fresh.getFarmMasterData,
      workers: fresh.farmWorkers ?? [],
      stock: fresh.godownStockSummary ?? [],
    })));
    return toStats({
      ...result.getFarmMasterData,
      workers: result.farmWorkers ?? [],
      stock: result.godownStockSummary ?? [],
    });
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
