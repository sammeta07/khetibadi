import { Injectable, inject } from '@angular/core';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { GraphqlService } from '../../core/graphql/graphql.service';
import { AppUser, Farm, FarmInvitation } from '../../shared/models/domain.models';
import { RegisterFarmInput } from '../farm-setup/farm-setup.models';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly authState = inject(AuthStateService);
  private readonly graphql = inject(GraphqlService);

  async refreshCurrentUser(): Promise<AppUser> {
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
    this.authState.setUser(result.me);
    return result.me;
  }

  async getDashboardData(): Promise<{ user: AppUser; pendingInvitations: FarmInvitation[] }> {
    const result = await this.graphql.request<{
      me: AppUser;
      pendingInvitations: FarmInvitation[];
    }>(`
      query Dashboard {
        me {
          id name mobile email
          ownedFarms { id farm_name location total_area }
          managedFarms { id farm_name location total_area }
          workerFarms { id farm_name location total_area }
          farmMemberships { role farm { id farm_name location total_area } }
        }
        pendingInvitations: myPendingInvitations {
          id farm_id farm_name location owner_name owner_email owner_mobile
          invited_by_name invitee_email role status created_at responded_at
        }
      }
    `);
    this.authState.setUser(result.me);
    return { user: result.me, pendingInvitations: result.pendingInvitations };
  }

  async getFarmCardStats(farmId: string): Promise<{ chunksCount: number; activeSupervisorCount: number }> {
    const result = await this.graphql.request<{
      getFarmMasterData: {
        chunks: Array<{ id: string }>;
        members: Array<{ role: string; is_active: boolean }>;
      };
    }>(`
      query($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          chunks { id }
          members { role is_active }
        }
      }
    `, { farmId });
    const masterData = result.getFarmMasterData;
    return {
      chunksCount: masterData.chunks.length,
      activeSupervisorCount: masterData.members.filter(
        (member) => member.role === 'SUPERVISOR' && member.is_active,
      ).length,
    };
  }

  async getFarmInvitations(farmId: string): Promise<FarmInvitation[]> {
    const result = await this.graphql.request<{ farmInvitations: FarmInvitation[] }>(`
      query($farmId: ID!) {
        farmInvitations(farmId: $farmId) {
          id farm_id farm_name location owner_name owner_email owner_mobile
          invited_by_name invitee_email role status created_at responded_at token
        }
      }
    `, { farmId });
    return result.farmInvitations;
  }

  async createFarm(input: RegisterFarmInput): Promise<Farm> {
    const result = await this.graphql.request<{ createFarm: Farm }>(`
      mutation($farmName: String!, $location: String, $totalArea: Float) {
        createFarm(farmName: $farmName, location: $location, totalArea: $totalArea) {
          id owner_id farm_name location total_area
        }
      }
    `, input);
    await this.refreshCurrentUser();
    return result.createFarm;
  }

  async inviteSupervisor(farmId: string, email: string): Promise<FarmInvitation> {
    const result = await this.graphql.request<{ inviteFarmMember: FarmInvitation }>(`
      mutation($farmId: ID!, $email: String!, $role: InvitationRole!) {
        inviteFarmMember(farmId: $farmId, email: $email, role: $role) {
          id farm_id farm_name location owner_name owner_email owner_mobile
          invited_by_name invitee_email role status created_at responded_at token
        }
      }
    `, { farmId, email, role: 'SUPERVISOR' });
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
          invited_by_name invitee_email role status created_at responded_at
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
