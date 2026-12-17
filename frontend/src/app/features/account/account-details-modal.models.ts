export interface UpdateAccountProfileInput {
  name: string;
  mobile: string;
}

export interface ChangeAccountPasswordInput {
  currentPassword: string;
  newPassword: string;
}
