import { AuthStateService } from './auth-state.service';
import { Farm } from '../../shared/models/farm.models';
import { AppUser } from '../../shared/models/user.models';

describe('AuthStateService', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('restores the user and active farm after creating a new state instance', () => {
    const farm: Farm = { id: '7', farm_name: 'North Farm', location: null, owner_id: '3' };
    const user: AppUser = {
      id: '3',
      name: 'Owner',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [farm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [{ role: 'OWNER', farm }],
    };
    const state = new AuthStateService();
    state.setAccessToken('signed-token');
    state.setUser(user);
    state.setActiveFarmId(farm.id);

    const restored = new AuthStateService();

    expect(restored.user()).toEqual(user);
    expect(restored.activeFarmId()).toBe(farm.id);
    expect(restored.isAuthenticatedSessionReady()).toBe(false);
  });

  it('keeps restored credentials locked until a verified session is marked ready', () => {
    const state = new AuthStateService();
    state.setAccessToken('verified-token');
    state.setUser({
      id: '3',
      name: 'Owner',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });

    expect(state.isAuthenticatedSessionReady()).toBe(false);

    state.markAuthenticatedSessionReady();
    expect(state.isAuthenticatedSessionReady()).toBe(true);

    state.clear();
    expect(state.isAuthenticatedSessionReady()).toBe(false);
  });

  it('stores the auth session only in session storage', () => {
    const user: AppUser = {
      id: '3',
      name: 'Owner',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    const state = new AuthStateService();
    state.setAccessToken('session-token');
    state.setUser(user);
    state.setActiveFarmId('7');

    const restored = new AuthStateService();

    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(localStorage.getItem('current_user')).toBeNull();
    expect(localStorage.getItem('khetibadi-active-farm')).toBeNull();
    expect(sessionStorage.getItem('auth_token')).toBe('session-token');
    expect(restored.user()).toEqual(user);
    expect(restored.accessToken).toBe('session-token');
    expect(restored.activeFarmId()).toBe('7');
  });

  it('restores users with an optional profile mobile number', () => {
    const user: AppUser = {
      id: '9',
      name: 'Email User',
      mobile: null,
      email: 'email@example.com',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    const state = new AuthStateService();
    state.setAccessToken('signed-token');
    state.setUser(user);

    expect(new AuthStateService().user()).toEqual(user);
  });

  it('persists the complete session in local storage when Remember me is selected', () => {
    const user: AppUser = {
      id: '3',
      name: 'Owner',
      mobile: '+919876543210',
      email: 'owner@example.test',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    const state = new AuthStateService();
    state.setRememberMe(true);
    state.setAccessToken('remembered-token');
    state.setUser(user);
    state.setActiveFarmId('7');

    const restored = new AuthStateService();

    expect(localStorage.getItem('auth_token')).toBe('remembered-token');
    expect(localStorage.getItem('current_user')).toBe(JSON.stringify(user));
    expect(localStorage.getItem('khetibadi-active-farm')).toBe('7');
    expect(sessionStorage.getItem('auth_token')).toBeNull();
    expect(restored.accessToken).toBe('remembered-token');
    expect(restored.user()).toEqual(user);
    expect(restored.activeFarmId()).toBe('7');
  });

  it('migrates an existing persistent session to the current storage keys', () => {
    const user: AppUser = {
      id: '3',
      name: 'Owner',
      mobile: '+919876543210',
      email: 'owner@example.test',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    localStorage.setItem('khetibadi-access-token', 'legacy-token');
    localStorage.setItem('khetibadi-user', JSON.stringify(user));

    const restored = new AuthStateService();

    expect(restored.accessToken).toBe('legacy-token');
    expect(restored.user()).toEqual(user);
    expect(localStorage.getItem('auth_token')).toBe('legacy-token');
    expect(localStorage.getItem('current_user')).toBe(JSON.stringify(user));
    expect(localStorage.getItem('khetibadi-access-token')).toBeNull();
    expect(localStorage.getItem('khetibadi-user')).toBeNull();
  });

  it('remembers only the login identifier and clears it when Remember me is disabled', () => {
    const state = new AuthStateService();
    state.setRememberedLogin('  owner@example.test  ', true);

    expect(new AuthStateService().rememberedLogin).toBe('owner@example.test');

    state.setRememberedLogin('owner@example.test', false);
    expect(localStorage.getItem('khetibadi_remembered_user')).toBeNull();
  });

  it('clears a persisted token when Remember me is not selected', () => {
    localStorage.setItem('auth_token', 'previous-token');
    localStorage.setItem('current_user', JSON.stringify({ id: 'old-user' }));
    const state = new AuthStateService();
    state.setRememberMe(false);
    state.setAccessToken('temporary-token');

    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(sessionStorage.getItem('auth_token')).toBe('temporary-token');
  });

  it('normalizes legacy leader roles in a valid session to supervisor', () => {
    const farm: Farm = { id: '7', farm_name: 'North Farm', location: null, owner_id: '3' };
    const secondFarm: Farm = { id: '8', farm_name: 'South Farm', location: null, owner_id: '4' };
    const user: AppUser = {
      id: '3',
      name: 'Supervisor',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [],
      managedFarms: [farm],
      workerFarms: [],
      farmMemberships: [],
    };
    sessionStorage.setItem('auth_token', 'signed-token');
    sessionStorage.setItem(
      'current_user',
      JSON.stringify({
        ...user,
        farmMemberships: [
          { farm, role: 'LEADER' },
          { farm: secondFarm, role: 'leader' },
        ],
      }),
    );

    const restored = new AuthStateService();

    expect(restored.user()?.farmMemberships).toEqual([
      { farm, role: 'SUPERVISOR' },
      { farm: secondFarm, role: 'SUPERVISOR' },
    ]);
    expect(
      JSON.parse(sessionStorage.getItem('current_user') ?? '{}').farmMemberships.map(
        (membership: { role: string }) => membership.role,
      ),
    ).toEqual(['SUPERVISOR', 'SUPERVISOR']);
  });

  it('clears legacy remember-me values instead of restoring a persistent login', () => {
    localStorage.setItem('khetibadi-remember-me', 'true');
    localStorage.setItem('khetibadi-remembered-login', 'vipin@example.com');
    localStorage.setItem('auth_token', 'legacy-token');
    localStorage.setItem('current_user', JSON.stringify({ id: '3' }));
    const restored = new AuthStateService();

    expect(restored.user()).toBeNull();
    expect(localStorage.getItem('khetibadi-remember-me')).toBeNull();
    expect(localStorage.getItem('khetibadi-remembered-login')).toBeNull();
    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(localStorage.getItem('current_user')).toBeNull();
  });

  it('removes persisted user and farm state when signing out', () => {
    const state = new AuthStateService();
    state.setUser({
      id: '3',
      name: 'Owner',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });
    state.setActiveFarmId('7');
    state.clear();

    expect(sessionStorage.getItem('current_user')).toBeNull();
    expect(sessionStorage.getItem('auth_token')).toBeNull();
    expect(sessionStorage.getItem('khetibadi-active-farm')).toBeNull();
  });

  it('clears the session token and user on sign out but retains a remembered identifier', () => {
    const state = new AuthStateService();
    state.setRememberedLogin('owner@example.test', true);
    state.setRememberMe(true);
    state.setAccessToken('remembered-token');
    state.setUser({
      id: '3',
      name: 'Owner',
      mobile: '+919876543210',
      email: 'owner@example.test',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });

    state.clear();

    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(localStorage.getItem('current_user')).toBeNull();
    expect(localStorage.getItem('khetibadi_remembered_user')).toBe('owner@example.test');
  });
});
