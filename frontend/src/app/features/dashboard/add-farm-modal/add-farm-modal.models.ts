import type { FormControl } from '@angular/forms';

export interface AddFarmModalFormValue {
  farmName: string;
  location: string;
  totalArea: number | null;
}

export type AddFarmModalFormControls = {
  [Key in keyof AddFarmModalFormValue]: FormControl<AddFarmModalFormValue[Key]>;
};

export interface AddFarmModalInput {
  farmName: string;
  location: string;
  totalArea: number;
}
