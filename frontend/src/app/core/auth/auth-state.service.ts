import { Injectable, computed, signal } from '@angular/core';
import { Farm, FarmOption } from '../../shared/models/farm.models';
import { AppUser } from '../../shared/models/user.models';

const USER_STORAGE_KEY = 'current_user';
const FARM_STORAGE_KEY = 'khetibadi-active-farm';
const TOKEN_STORAGE_KEY = 'auth_token';
const REMEMBERED_IDENTIFIER_KEY = 'khetibadi_remembered_user';
const LEGACY_USER_STORAGE_KEY = 'khetibadi-user';
const LEGACY_TOKEN_STORAGE_KEY = 'khetibadi-access-token';
const AUTH_STORAGE_KEYS = [
  USER_STORAGE_KEY,
  FARM_STORAGE_KEY,
  TOKEN_STORAGE_KEY,
  LEGACY_USER_STORAGE_KEY,
  LEGACY_TOKEN_STORAGE_KEY,
];
const LEGACY_REMEMBER_KEYS = [
  'khetibadi-remember-me',
  'khetibadi-remembered-login',
  'khetibadi-remembered-identifier',
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isFarm = (value: unknown): value is Farm =>
  isRecord(value) &&
  typeof value['id'] === 'string' &&
  typeof value['farm_name'] === 'string' &&
  (value['owner_id'] === undefined || typeof value['owner_id'] === 'string') &&
  (value['location'] === null || typeof value['location'] === 'string');

const normalizeMembershipRole = (role: unknown): AppUser['farmMemberships'][number]['role'] | null => {
  if (typeof role !== 'string') {
    return null;
  }
  switch (role.toUpperCase()) {
    case 'OWNER':
      return 'OWNER';
    case 'SUPERVISOR':
    case 'LEADER':
      return 'SUPERVISOR';
    case 'WORKER':
      return 'WORKER';
    default:
      return null;
  }
};

const isStoredFarmMembership = (
  value: unknown,
): value is { farm: Farm; role: string } =>
  isRecord(value) &&
  isFarm(value['farm']) &&
  normalizeMembershipRole(value['role']) !== null;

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
  value['workerFarms'].every(isFarm) &&
  (value['farmMemberships'] === undefined ||
    value['farmMemberships'] === null ||
    (Array.isArray(value['farmMemberships']) && value['farmMemberships'].every(isStoredFarmMembership)));

@Injectable({ providedIn: 'root' })
export class AuthStateService {
  private persistentSession = false;
  private readonly userState = signal<AppUser | null>(null);
  private readonly activeFarmIdState = signal('');
  private readonly authenticatedSessionReadyState = signal(false);
  private readonly pendingInvitationCountState = signal(0);

  readonly user = this.userState.asReadonly();
  readonly activeFarmId = this.activeFarmIdState.asReadonly();
  readonly isAuthenticatedSessionReady = this.authenticatedSessionReadyState.asReadonly();
  readonly pendingInvitationCount = this.pendingInvitationCountState.asReadonly();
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
        farms.set(farm.id, { ...farm, role: 'Supervisor' });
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

  constructor() {
    this.userState.set(this.restoreUser());
    this.activeFarmIdState.set(this.authStorage.getItem(FARM_STORAGE_KEY) ?? '');
  }

  setRememberMe(remember: boolean): void {
    this.persistentSession = remember;
    if (!remember) {
      this.clearStorage(localStorage);
    }
  }

  setUser(user: AppUser): void {
    if (this.userState()?.id !== user.id) {
      this.authenticatedSessionReadyState.set(false);
      this.pendingInvitationCountState.set(0);
    }
    const storage = this.authStorage;
    storage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    this.removeLegacyAuthKeys(storage);
    this.clearStorage(this.otherStorage);
    this.userState.set(user);
  }

  setAccessToken(token: string): void {
    const storage = this.authStorage;
    const trimmed = token.trim();
    if (trimmed) {
      storage.setItem(TOKEN_STORAGE_KEY, trimmed);
    } else {
      storage.removeItem(TOKEN_STORAGE_KEY);
    }
    this.removeLegacyAuthKeys(storage);
    this.clearStorage(this.otherStorage);
    this.authenticatedSessionReadyState.set(false);
  }

  markAuthenticatedSessionReady(): void {
    if (!this.userState() || !this.accessToken) {
      throw new Error('Cannot mark a session ready without an authenticated user and token.');
    }
    this.authenticatedSessionReadyState.set(true);
  }

  get accessToken(): string {
    return this.authStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  }

  get rememberedLogin(): string {
    return localStorage.getItem(REMEMBERED_IDENTIFIER_KEY) ?? '';
  }

  setRememberedLogin(identifier: string, remember: boolean): void {
    const value = identifier.trim();
    if (remember && value) {
      localStorage.setItem(REMEMBERED_IDENTIFIER_KEY, value);
    } else {
      localStorage.removeItem(REMEMBERED_IDENTIFIER_KEY);
    }
    for (const key of LEGACY_REMEMBER_KEYS) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  }

  setActiveFarmId(farmId: string): void {
    const storage = this.authStorage;
    if (farmId) {
      storage.setItem(FARM_STORAGE_KEY, farmId);
    } else {
      storage.removeItem(FARM_STORAGE_KEY);
    }
    this.otherStorage.removeItem(FARM_STORAGE_KEY);
    this.activeFarmIdState.set(farmId);
  }

  setPendingInvitationCount(count: number): void {
    this.pendingInvitationCountState.set(
      Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0,
    );
  }

  setRegistrationMobile(mobile: string): void {
    this.registrationMobile = mobile;
  }

  clear(): void {
    this.clearStorage(localStorage);
    this.clearStorage(sessionStorage);
    this.persistentSession = false;
    this.userState.set(null);
    this.activeFarmIdState.set('');
    this.pendingInvitationCountState.set(0);
    this.authenticatedSessionReadyState.set(false);
    this.registrationMobile = '';
  }

  private restoreUser(): AppUser | null {
    const rememberedIdentifier =
      localStorage.getItem(REMEMBERED_IDENTIFIER_KEY) ??
      localStorage.getItem('khetibadi-remembered-identifier') ??
      localStorage.getItem('khetibadi-remembered-login');
    if (rememberedIdentifier) {
      localStorage.setItem(REMEMBERED_IDENTIFIER_KEY, rememberedIdentifier);
    }
    for (const key of LEGACY_REMEMBER_KEYS) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
    this.persistentSession = Boolean(
      localStorage.getItem(TOKEN_STORAGE_KEY) ?? localStorage.getItem(LEGACY_TOKEN_STORAGE_KEY),
    );
    const storage = this.authStorage;
    const storedUser = storage.getItem(USER_STORAGE_KEY) ?? storage.getItem(LEGACY_USER_STORAGE_KEY);
    const accessToken = storage.getItem(TOKEN_STORAGE_KEY) ?? storage.getItem(LEGACY_TOKEN_STORAGE_KEY);
    if (!storedUser || !accessToken) {
      this.clearStorage(localStorage);
      this.clearStorage(sessionStorage);
      this.persistentSession = false;
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(storedUser);
      if (isAppUser(parsed)) {
        const farmMemberships = isRecord(parsed) && Array.isArray(parsed['farmMemberships'])
          ? parsed['farmMemberships'].map((membership) => {
              if (!isStoredFarmMembership(membership)) {
                throw new Error('Stored farm membership has an invalid format.');
              }
              const role = normalizeMembershipRole(membership.role);
              if (!role) {
                throw new Error('Stored farm membership has an invalid role.');
              }
              return { farm: membership.farm, role };
            })
          : [];
        const user = { ...parsed, farmMemberships };
        storage.setItem(TOKEN_STORAGE_KEY, accessToken);
        storage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
        this.removeLegacyAuthKeys(storage);
        this.clearStorage(this.otherStorage);
        return user;
      }
      throw new Error('Stored account data has an invalid format.');
    } catch (error) {
      console.error('Could not restore the session account; clearing session state.', error);
      this.clearStorage(localStorage);
      this.clearStorage(sessionStorage);
      this.persistentSession = false;
      return null;
    }
  }

  private get authStorage(): Storage {
    return this.persistentSession ? localStorage : sessionStorage;
  }

  private get otherStorage(): Storage {
    return this.persistentSession ? sessionStorage : localStorage;
  }

  private clearStorage(storage: Storage): void {
    for (const key of AUTH_STORAGE_KEYS) {
      storage.removeItem(key);
    }
  }

  private removeLegacyAuthKeys(storage: Storage): void {
    storage.removeItem(LEGACY_USER_STORAGE_KEY);
    storage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  }
}