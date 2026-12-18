import type { AppUser } from '../models/user.models';

export type MyFarmsTab = 'owned' | 'supervised';

export function defaultMyFarmsTab(
  user: Pick<AppUser, 'ownedFarms' | 'managedFarms'> | null | undefined,
): MyFarmsTab {
  if (user?.ownedFarms.length) {
    return 'owned';
  }
  return user?.managedFarms.length ? 'supervised' : 'owned';
}
