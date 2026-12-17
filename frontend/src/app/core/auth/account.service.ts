import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../graphql/graphql.service';
import { AppUser } from '../../shared/models/domain.models';

@Injectable({ providedIn: 'root' })
export class AccountService {
  private readonly graphql = inject(GraphqlService);

  async updateProfile(name: string, mobile: string): Promise<AppUser> {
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
    `, { name, mobile });
    return result.updateProfile;
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await this.graphql.request<{ changePassword: boolean }>(`
      mutation AccountChangePassword($currentPassword: String!, $newPassword: String!) {
        changePassword(currentPassword: $currentPassword, newPassword: $newPassword)
      }
    `, { currentPassword, newPassword });
  }
}
