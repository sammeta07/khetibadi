import type { Farm } from './farm.models';

export interface AppUser {
  id: string;
  name: string;
  mobile: string | null;
  email: string | null;
  ownedFarms: Farm[];
  managedFarms: Farm[];
  workerFarms: Farm[];
  farmMemberships: FarmMembership[];
}

export interface FarmMembership {
  farm: Farm;
  role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
}
