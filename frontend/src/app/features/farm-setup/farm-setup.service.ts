import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../core/graphql/graphql.service';
import { Farm, FarmMasterData } from '../../shared/models/farm.models';
import { Fertilizer } from '../../shared/models/fertilizer.models';
import { AppUser } from '../../shared/models/user.models';
import { FarmWorkerSummary } from '../../shared/models/worker.models';
import {
  AddWorkerInput,
  FertilizerDraft,
  LoginUserResponse,
  RegisterFarmInput,
  RegisterFarmResponse,
} from './farm-setup.models';

@Injectable({ providedIn: 'root' })
export class FarmSetupService {
  private readonly graphql = inject(GraphqlService);

  async createFarm(input: RegisterFarmInput): Promise<RegisterFarmResponse['createFarm']> {
    const result = await this.graphql.request<RegisterFarmResponse>(
      `mutation FarmSetupCreateFarm($farmName: String!, $location: String!, $totalArea: Float!) {
        createFarm(farmName: $farmName, location: $location, totalArea: $totalArea) {
          id owner_id farm_name location total_area
        }
      }`,
      {
        farmName: input.farmName,
        location: input.location,
        totalArea: input.totalArea,
      },
    );
    return result.createFarm;
  }

  async getCurrentUser(): Promise<AppUser> {
    const result = await this.graphql.request<LoginUserResponse>(
      `query FarmSetupGetCurrentUser {
        me {
          id name mobile email
          ownedFarms { id farm_name location total_area }
          managedFarms { id farm_name location total_area }
          workerFarms { id farm_name location total_area }
          farmMemberships { role farm { id farm_name location total_area } }
        }
      }`,
    );
    return result.me;
  }

  async getFarmMasterData(farmId: string): Promise<FarmMasterData> {
    const result = await this.graphql.request<{
      getFarmMasterData: {
        farm: Farm;
        chunks: Array<{
          id: string;
          farm_id: string;
          chunk_code: string;
          is_active: boolean;
          isDisabled: boolean;
        }>;
        fertilizers: Fertilizer[];
        members: Array<{
          user_id: string;
          name: string;
          email: string | null;
          role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
          is_active: boolean;
        }>;
      };
    }>(
      `query FarmSetupGetFarmMasterData($farmId: ID!) {
        getFarmMasterData(farmId: $farmId) {
          farm { id owner_id farm_name location total_area }
          chunks { id farm_id chunk_code is_active isDisabled }
          fertilizers { id farm_id name default_unit totalQuantity usedQuantity remainingQuantity is_active }
          members { user_id name email role is_active }
        }
      }`,
      { farmId },
    );
    const master = result.getFarmMasterData;
    return {
      farm: master.farm,
      plots: master.chunks.map((chunk) => ({
        id: chunk.id,
        farm_id: chunk.farm_id,
        plot_code: chunk.chunk_code,
        is_active: chunk.is_active,
        isDisabled: chunk.isDisabled,
      })),
      fertilizers: master.fertilizers,
      workers: master.members
        .filter((member) => member.role !== 'OWNER')
        .map((member) => ({
          id: member.user_id,
          name: member.name,
          mobile: member.email ?? '',
          is_active: member.is_active,
        })),
    };
  }

  async setupFarmMasters(
    farmId: string,
    plotCodes: string[],
    fertilizers: FertilizerDraft[],
  ): Promise<void> {
    await this.graphql.request<{ setupFarmMasters: boolean }>(
      `mutation FarmSetupConfigureMasters(
        $farmId: ID!,
        $chunkCodes: [String!]!,
        $fertilizers: [FertilizerInput!]!
      ) {
        setupFarmMasters(farmId: $farmId, chunkCodes: $chunkCodes, fertilizers: $fertilizers)
      }`,
      { farmId, chunkCodes: plotCodes, fertilizers },
    );
  }

  async addWorker(input: AddWorkerInput): Promise<FarmWorkerSummary> {
    const result = await this.graphql.request<{
      inviteFarmMember: { id: string; invitee_email: string; role: string };
    }>(
      `mutation FarmSetupInviteWorker($farmId: ID!, $email: String!, $role: InvitationRole!) {
        inviteFarmMember(farmId: $farmId, email: $email, role: $role) {
          id invitee_email role
        }
      }`,
      { farmId: input.farmId, email: input.workerMobile, role: 'WORKER' },
    );
    return {
      id: result.inviteFarmMember.id,
      name: result.inviteFarmMember.invitee_email,
      mobile: result.inviteFarmMember.invitee_email,
      is_active: false,
    };
  }

  async setWorkerActive(farmId: string, workerId: string, isActive: boolean): Promise<void> {
    if (!isActive) {
      await this.graphql.request<{ removeFarmMember: boolean }>(
        `mutation FarmSetupRemoveWorker($farmId: ID!, $userId: ID!) {
          removeFarmMember(farmId: $farmId, userId: $userId)
        }`,
        { farmId, userId: workerId },
      );
    }
  }

  async setPlotActive(farmId: string, plotId: string, isActive: boolean): Promise<void> {
    await this.graphql.request<{ setChunkActive: boolean }>(
      `mutation FarmSetupSetChunkActive($farmId: ID!, $chunkId: ID!, $isActive: Boolean!) {
        setChunkActive(farmId: $farmId, chunkId: $chunkId, isActive: $isActive)
      }`,
      { farmId, chunkId: plotId, isActive },
    );
  }

  async setFertilizerActive(farmId: string, fertilizerId: string, isActive: boolean): Promise<void> {
    await this.graphql.request<{ setFertilizerActive: boolean }>(
      `mutation FarmSetupSetFertilizerActive($farmId: ID!, $fertilizerId: ID!, $isActive: Boolean!) {
        setFertilizerActive(farmId: $farmId, fertilizerId: $fertilizerId, isActive: $isActive)
      }`,
      { farmId, fertilizerId, isActive },
    );
  }
}
