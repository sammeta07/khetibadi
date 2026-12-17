import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { LoginResponse, RegisterAccountResponse } from './login.models';

@Injectable({ providedIn: 'root' })
export class LoginService {
  private readonly graphql = inject(GraphqlService);

  login(emailOrMobile: string, password: string): Promise<LoginResponse> {
    return this.graphql.request<LoginResponse>(
      `mutation AccountLogin($emailOrMobile: String!, $password: String!) {
        login(emailOrMobile: $emailOrMobile, password: $password) {
          token
          user {
            id name mobile email
            ownedFarms { id farm_name location total_area }
            managedFarms { id farm_name location total_area }
            workerFarms { id farm_name location total_area }
            farmMemberships { role farm { id farm_name location total_area } }
          }
        }
      }`,
      { emailOrMobile, password },
    );
  }

  registerAccount(input: {
    name: string;
    email: string;
    mobile: string;
    password: string;
  }): Promise<RegisterAccountResponse> {
    return this.graphql.request<RegisterAccountResponse>(
      `mutation AccountRegister($name: String!, $email: String!, $mobile: String!, $password: String!) {
        registerAccount(name: $name, email: $email, mobile: $mobile, password: $password) {
          token
          user {
            id name mobile email
            ownedFarms { id farm_name location total_area }
            managedFarms { id farm_name location total_area }
            workerFarms { id farm_name location total_area }
            farmMemberships { role farm { id farm_name location total_area } }
          }
        }
      }`,
      input,
    );
  }
}
