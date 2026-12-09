import { Injectable, inject } from '@angular/core';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { GraphqlService } from '../../core/graphql/graphql.service';
import { AppUser, Farm, FarmInvitation } from '../../shared/models/domain.models';
import { RegisterFarmInput } from '../farm-setup/farm-setup.models';

interface DashboardData {
  me: AppUser;
  receivedInvitations: FarmInvitation[];
  sentInvitations: FarmInvitation[];
}

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly authState = inject(AuthStateService);
  private readonly graphql = inject(GraphqlService);

  async getFarmChunks(farmId: string): Promise<Array<{
    id: string;
    chunkCode: string;
    areaSize: number | null;
  }>> {
    const result = await this.graphql.request<{
      getFarmMasterData: {
        chunks: Array<{
          id: string;
          chunk_code: string;
          area_size: number | null;
          is_active: boolean;
          isDisabled: boolean;
        }> | null;
      } | null;
    }>(`
      query($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          chunks { id chunk_code area_size is_active isDisabled }
        }
      }
    `, { farmId });
    if (!result.getFarmMasterData) {
      throw new Error('Farm chunks were not returned.');
    }
    return (result.getFarmMasterData.chunks ?? [])
      .filter((chunk) => chunk.is_active && !chunk.isDisabled)
      .map((chunk) => ({
        id: chunk.id,
        chunkCode: chunk.chunk_code,
        areaSize: chunk.area_size,
      }));
  }

  async refreshCurrentUser(): Promise<AppUser> {
    const userId = this.authState.user()?.id;
    const accessToken = this.authState.accessToken;
    const result = await this.graphql.request<{ me: AppUser }>(`
      query {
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
      query Dashboard {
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
    onRefresh?: (stats: { chunksCount: number; activeSupervisorCount: number; godownStockValue: number }) => void,
  ): Promise<{ chunksCount: number; activeSupervisorCount: number; godownStockValue: number }> {
    const toStats = (masterData: {
      chunks: Array<{ id: string; is_active: boolean; isDisabled: boolean }>;
      members: Array<{ role: string; is_active: boolean }>;
      stock: Array<{ stockValue: number }>;
    }): { chunksCount: number; activeSupervisorCount: number; godownStockValue: number } => ({
      chunksCount: masterData.chunks.filter((chunk) => chunk.is_active && !chunk.isDisabled).length,
      activeSupervisorCount: masterData.members.filter(
        (member) => member.role === 'SUPERVISOR' && member.is_active,
      ).length,
      godownStockValue: masterData.stock.reduce((total, item) => total + item.stockValue, 0),
    });
    const result = await this.graphql.request<{
      getFarmMasterData: {
        chunks: Array<{ id: string; is_active: boolean; isDisabled: boolean }>;
        members: Array<{ role: string; is_active: boolean }>;
      };
      godownStockSummary: Array<{ stockValue: number }>;
    }>(`
      query($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          chunks { id is_active isDisabled }
          members { role is_active }
        }
        godownStockSummary(farmId: $farmId) { stockValue }
      }
    `, { farmId }, (fresh) => onRefresh?.(toStats({
      ...fresh.getFarmMasterData,
      stock: fresh.godownStockSummary ?? [],
    })));
    return toStats({
      ...result.getFarmMasterData,
      stock: result.godownStockSummary ?? [],
    });
  }

  async getFarmInvitations(farmId: string): Promise<FarmInvitation[]> {
    const result = await this.graphql.request<{ farmInvitations: FarmInvitation[] }>(`
      query($farmId: ID!) {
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
      mutation($farmName: String!, $location: String!, $totalArea: Float!) {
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
      mutation($farmId: ID!, $farmName: String!, $location: String!, $totalArea: Float!) {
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
      mutation($farmId: ID!) {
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
      chunkIds: string[];
    },
  ): Promise<FarmInvitation> {
    const result = await this.graphql.request<{ inviteFarmMember: FarmInvitation }>(`
      mutation(
        $farmId: ID!
        $email: String
        $mobile: String
        $name: String
        $chunkIds: [ID!]
        $role: InvitationRole!
      ) {
        inviteFarmMember(
          farmId: $farmId
          email: $email
          mobile: $mobile
          name: $name
          chunkIds: $chunkIds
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
      mutation($invitationId: ID!, $accept: Boolean!, $token: String) {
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
      mutation($invitationId: ID!) {
        revokeFarmInvitation(invitationId: $invitationId)
      }
    `, { invitationId });
  }

  selectFarm(farmId: string): void {
    this.authState.setActiveFarmId(farmId);
  }
}
