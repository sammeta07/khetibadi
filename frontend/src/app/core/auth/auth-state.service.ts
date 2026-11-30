import { Injectable, computed, signal } from '@angular/core';
import { AppUser, Farm, FarmOption } from '../../shared/models/domain.models';

const USER_STORAGE_KEY = 'khetibadi-user';
const FARM_STORAGE_KEY = 'khetibadi-active-farm';
const TOKEN_STORAGE_KEY = 'khetibadi-access-token';
const LEGACY_AUTH_STORAGE_KEYS = [
  USER_STORAGE_KEY,
  FARM_STORAGE_KEY,
  TOKEN_STORAGE_KEY,
  'khetibadi-remember-me',
  'khetibadi-remembered-login',
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isFarm = (value: unknown): value is Farm =>
  isRecord(value) &&
  typeof value['id'] === 'string' &&
  typeof value['farm_name'] === 'string' &&
  (value['owner_id'] === undefined || typeof value['owner_id'] === 'string') &&
  (value['location'] === null || typeof value['location'] === 'string');

export const isAppUser = (value: unknown): value is AppUser =>
  isRecord(value) &&
  typeof value['id'] === 'string' &&
  typeof value['name'] === 'string' &&
  (value['mobile'] === null || typeof value['mobile'] === 'string') &&
  (value['email'] === null || typeof value['email'] === 'string') &&
  Array.isArray(value['ownedFarms']) &&
  value['ownedFarms'].every(isFarm) &&
  Array.isArray(value['managedFarms']) &&
  value['managedFarms'].every(isFarm) &&
  Array.isArray(value['workerFarms']) &&
  value['workerFarms'].every(isFarm);

@Injectable({ providedIn: 'root' })
export class AuthStateService {
  private readonly userState = signal(this.restoreUser());
  private readonly activeFarmIdState = signal(sessionStorage.getItem(FARM_STORAGE_KEY) ?? '');

  readonly user = this.userState.asReadonly();
  readonly activeFarmId = this.activeFarmIdState.asReadonly();
  readonly farms = computed<FarmOption[]>(() => {
    const user = this.userState();
    if (!user) {
      return [];
    }
    const farms = new Map<string, FarmOption>();
    for (const farm of user.ownedFarms) {
      farms.set(farm.id, { ...farm, role: 'Owner' });
    }
    for (const farm of user.managedFarms) {
      if (!farms.has(farm.id)) {
        farms.set(farm.id, { ...farm, role: 'Leader' });
      }
    }
    for (const farm of user.workerFarms) {
      if (!farms.has(farm.id)) {
        farms.set(farm.id, { ...farm, role: 'Worker' });
      }
    }
    return [...farms.values()];
  });
  readonly activeFarm = computed(
    () => this.farms().find((farm) => farm.id === this.activeFarmId()) ?? this.farms()[0] ?? null,
  );
  readonly isOwner = computed(() => Boolean(this.userState()?.ownedFarms.length));
  registrationMobile = '';

  setUser(user: AppUser): void {
    sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    this.userState.set(user);
  }

  setAccessToken(token: string): void {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
  }

  get accessToken(): string {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  }

  setActiveFarmId(farmId: string): void {
    if (farmId) {
      sessionStorage.setItem(FARM_STORAGE_KEY, farmId);
    } else {
      sessionStorage.removeItem(FARM_STORAGE_KEY);
    }
    this.activeFarmIdState.set(farmId);
  }

  setRegistrationMobile(mobile: string): void {
    this.registrationMobile = mobile;
  }

  clear(): void {
    for (const key of [USER_STORAGE_KEY, TOKEN_STORAGE_KEY, FARM_STORAGE_KEY]) {
      sessionStorage.removeItem(key);
    }
    this.userState.set(null);
    this.activeFarmIdState.set('');
    this.registrationMobile = '';
  }

  private restoreUser(): AppUser | null {
    for (const key of LEGACY_AUTH_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
    const storedUser = sessionStorage.getItem(USER_STORAGE_KEY);
    if (!storedUser || !sessionStorage.getItem(TOKEN_STORAGE_KEY)) {
      sessionStorage.removeItem(USER_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(storedUser);
      if (isAppUser(parsed)) {
        return parsed;
      }
      throw new Error('Stored account data has an invalid format.');
    } catch (error) {
      console.error('Could not restore the session account; clearing session state.', error);
      sessionStorage.removeItem(USER_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(FARM_STORAGE_KEY);
      return null;
    }
  }
}
