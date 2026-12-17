import type { FormControl } from '@angular/forms';

export interface InviteSupervisorFormValue {
  contact: string;
  name: string;
}

export type InviteSupervisorFormControls = {
  [Key in keyof InviteSupervisorFormValue]: FormControl<InviteSupervisorFormValue[Key]>;
};

export interface InviteSupervisorContact {
  value: string;
  email: string | null;
  mobile: string | null;
}
