import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import type { AppUser } from '../../../shared/models/domain.models';
import type { ChangeAccountPasswordInput, UpdateAccountProfileInput } from './account-details-modal.models';

@Injectable({ providedIn: 'root' })
export class AccountDetailsModalService {
  private readonly graphql = inject(GraphqlService);

  async updateProfile(input: UpdateAccountProfileInput): Promise<AppUser> {
    const result = await this.graphql.request<{ updateProfile: AppUser }>(`
      mutation AccountUpdateProfile($name: String!, $mobile: String!) {
        updateProfile(name: $name, mobile: $mobile) {
          id name mobile email
          ownedFarms { id farm_name location total_area }
          managedFarms { id farm_name location total_area }
          workerFarms { id farm_name location total_area }
          farmMemberships { role farm { id farm_name location total_area } }
        }
      }
    `, input);
    return result.updateProfile;
  }

  async changePassword(input: ChangeAccountPasswordInput): Promise<void> {
    await this.graphql.request<{ changePassword: boolean }>(`
      mutation AccountChangePassword($currentPassword: String!, $newPassword: String!) {
        changePassword(currentPassword: $currentPassword, newPassword: $newPassword)
      }
    `, input);
  }
}
