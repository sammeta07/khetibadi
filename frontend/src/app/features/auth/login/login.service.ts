import { Injectable, inject } from '@angular/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { GraphqlService } from '../../../core/graphql/graphql.service';
import { environment } from '../../../../environments/environment';
import { GoogleLoginResponse, LoginResponse, RegisterAccountResponse } from './login.models';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function extractGoogleIdToken(value: unknown): string | null {
  if (!isRecord(value)) {
    return null;
  }

  const authentication = isRecord(value['authentication']) ? value['authentication'] : null;
  const idToken = authentication?.['idToken'] ?? value['idToken'];
  return typeof idToken === 'string' && idToken.trim() ? idToken : null;
}

@Injectable({ providedIn: 'root' })
export class LoginService {
  private readonly graphql = inject(GraphqlService);
  private googleAuthInitialization?: Promise<void>;

  initializeGoogleAuth(): Promise<void> {
    this.googleAuthInitialization ??= SocialLogin.initialize({
      google: { webClientId: environment.googleClientId, mode: 'online' },
    }).catch((error: unknown) => {
      this.googleAuthInitialization = undefined;
      throw error;
    });
    return this.googleAuthInitialization;
  }

  login(emailOrMobile: string, password: string): Promise<LoginResponse> {
    return this.graphql.request<LoginResponse>(
      `mutation($emailOrMobile: String!, $password: String!) {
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
      `mutation($name: String!, $email: String!, $mobile: String!, $password: String!) {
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

  async loginWithGoogle(): Promise<GoogleLoginResponse> {
    await this.initializeGoogleAuth();
    const result = await SocialLogin.login({
      provider: 'google',
      options: { scopes: ['profile', 'email'] },
    });
    const idToken = extractGoogleIdToken(result.result) ?? extractGoogleIdToken(result);
    if (typeof idToken !== 'string' || !idToken.trim()) {
      throw new Error('Google did not return a sign-in token. Please try again.');
    }
    return this.graphql.request<GoogleLoginResponse>(
      `mutation($idToken: String!) {
        loginWithGoogle(idToken: $idToken) {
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
      { idToken },
    );
  }
}
