import { AppUser } from '../../../shared/models/user.models';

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
