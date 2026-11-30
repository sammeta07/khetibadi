import { Injectable, computed, signal } from '@angular/core';
import { AppUser, Farm, FarmOption } from '../../shared/models/domain.models';

const USER_STORAGE_KEY = 'khetibadi-user';
const FARM_STORAGE_KEY = 'khetibadi-active-farm';
const TOKEN_STORAGE_KEY = 'khetibadi-access-token';
const REMEMBER_ME_STORAGE_KEY = 'khetibadi-remember-me';
const REMEMBERED_LOGIN_KEY = 'khetibadi-remembered-login';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isFarm = (value: unknown): value is Farm =>
  isRecord(value) &&
  typeof value['id'] === 'string' &&
  typeof value['farm_name'] === 'string' &&
  (value['owner_id'] === undefined || typeof value['owner_id'] === 'string') &&
  (value['location'] === null || typeof value['location'] === 'string');

const isAppUser = (value: unknown): value is AppUser =>
  isRecord(value) &&
  typeof value['id'] === 'string' &&
  typeof value['name'] === 'string' &&
  typeof value['mobile'] === 'string' &&
  (value['email'] === null || typeof value['email'] === 'string') &&
  Array.isArray(value['ownedFarms']) &&
  value['ownedFarms'].every(isFarm) &&
  Array.isArray(value['managedFarms']) &&
  value['managedFarms'].every(isFarm) &&
  Array.isArray(value['workerFarms']) &&
  value['workerFarms'].every(isFarm);

@Injectable({ providedIn: 'root' })
export class AuthStateService {
  private rememberUser = localStorage.getItem(REMEMBER_ME_STORAGE_KEY) === 'true';
  private readonly userState = signal(this.restoreUser());
  private readonly activeFarmIdState = signal(localStorage.getItem(FARM_STORAGE_KEY) ?? '');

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

  get rememberMe(): boolean {
    return this.rememberUser;
  }

  get rememberedLogin(): string {
    return localStorage.getItem(REMEMBERED_LOGIN_KEY) ?? '';
  }

  rememberLogin(login: string): void {
    localStorage.setItem(REMEMBERED_LOGIN_KEY, login);
    localStorage.setItem(REMEMBER_ME_STORAGE_KEY, 'true');
    this.rememberUser = true;
  }

  clearRememberedLogin(): void {
    localStorage.removeItem(REMEMBERED_LOGIN_KEY);
    localStorage.removeItem(REMEMBER_ME_STORAGE_KEY);
    this.rememberUser = false;
  }

  setUser(user: AppUser, remember = this.rememberUser): void {
    this.storeAuthValue(USER_STORAGE_KEY, JSON.stringify(user), remember);
    this.userState.set(user);
  }

  setAccessToken(token: string, remember = this.rememberUser): void {
    this.storeAuthValue(TOKEN_STORAGE_KEY, token.trim(), remember);
  }

  get accessToken(): string {
    const storage = this.rememberUser ? localStorage : sessionStorage;
    return storage.getItem(TOKEN_STORAGE_KEY) ?? '';
  }

  setActiveFarmId(farmId: string): void {
    if (farmId) {
      localStorage.setItem(FARM_STORAGE_KEY, farmId);
    } else {
      localStorage.removeItem(FARM_STORAGE_KEY);
    }
    this.activeFarmIdState.set(farmId);
  }

  setRegistrationMobile(mobile: string): void {
    this.registrationMobile = mobile;
  }

  clear(): void {
    sessionStorage.removeItem(USER_STORAGE_KEY);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(FARM_STORAGE_KEY);
    this.userState.set(null);
    this.activeFarmIdState.set('');
    this.registrationMobile = '';
  }

  private restoreUser(): AppUser | null {
    const storage = this.rememberUser ? localStorage : sessionStorage;
    const storedUser = storage.getItem(USER_STORAGE_KEY);
    if (!storedUser || !storage.getItem(TOKEN_STORAGE_KEY)) {
      storage.removeItem(USER_STORAGE_KEY);
      storage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(storedUser);
      if (isAppUser(parsed)) {
        return parsed;
      }
      throw new Error('Stored account data has an invalid format.');
    } catch (error) {
      console.error('Could not restore the saved account; clearing local account state.', error);
      storage.removeItem(USER_STORAGE_KEY);
      storage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(FARM_STORAGE_KEY);
      return null;
    }
  }

  private storeAuthValue(key: string, value: string, remember: boolean): void {
    const storage = remember ? localStorage : sessionStorage;
    const otherStorage = remember ? sessionStorage : localStorage;
    otherStorage.removeItem(USER_STORAGE_KEY);
    otherStorage.removeItem(TOKEN_STORAGE_KEY);
    if (remember) {
      localStorage.setItem(REMEMBER_ME_STORAGE_KEY, 'true');
    } else {
      localStorage.removeItem(REMEMBER_ME_STORAGE_KEY);
    }
    storage.setItem(key, value);
    this.rememberUser = remember;
  }
}
