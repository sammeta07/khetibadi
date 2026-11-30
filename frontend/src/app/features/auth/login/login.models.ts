import { AppUser } from '../../../shared/models/domain.models';

export interface AuthPayload {
  token: string;
  user: AppUser;
}

export interface LoginResponse {
  login: AuthPayload;
}

export interface RegisterAccountResponse {
  registerAccount: AuthPayload;
}

export interface GoogleLoginResponse {
  loginWithGoogle: AuthPayload;
}
