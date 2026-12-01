import { AuthStateService } from './auth-state.service';
import { AppUser, Farm } from '../../shared/models/domain.models';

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

    expect(localStorage.getItem('khetibadi-access-token')).toBeNull();
    expect(localStorage.getItem('khetibadi-user')).toBeNull();
    expect(localStorage.getItem('khetibadi-active-farm')).toBeNull();
    expect(sessionStorage.getItem('khetibadi-access-token')).toBe('session-token');
    expect(restored.user()).toEqual(user);
    expect(restored.accessToken).toBe('session-token');
    expect(restored.activeFarmId()).toBe('7');
  });

  it('restores Google-authenticated users without a mobile number', () => {
    const user: AppUser = {
      id: '9',
      name: 'Google User',
      mobile: null,
      email: 'google@example.com',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    };
    const state = new AuthStateService();
    state.setAccessToken('google-token');
    state.setUser(user);

    expect(new AuthStateService().user()).toEqual(user);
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
    sessionStorage.setItem('khetibadi-access-token', 'signed-token');
    sessionStorage.setItem(
      'khetibadi-user',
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
      JSON.parse(sessionStorage.getItem('khetibadi-user') ?? '{}').farmMemberships.map(
        (membership: { role: string }) => membership.role,
      ),
    ).toEqual(['SUPERVISOR', 'SUPERVISOR']);
  });

  it('clears legacy remember-me values instead of restoring a persistent login', () => {
    localStorage.setItem('khetibadi-remember-me', 'true');
    localStorage.setItem('khetibadi-remembered-login', 'vipin@example.com');
    localStorage.setItem('khetibadi-access-token', 'legacy-token');
    localStorage.setItem('khetibadi-user', JSON.stringify({ id: '3' }));
    const restored = new AuthStateService();

    expect(restored.user()).toBeNull();
    expect(localStorage.getItem('khetibadi-remember-me')).toBeNull();
    expect(localStorage.getItem('khetibadi-remembered-login')).toBeNull();
    expect(localStorage.getItem('khetibadi-access-token')).toBeNull();
    expect(localStorage.getItem('khetibadi-user')).toBeNull();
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

    expect(sessionStorage.getItem('khetibadi-user')).toBeNull();
    expect(sessionStorage.getItem('khetibadi-access-token')).toBeNull();
    expect(sessionStorage.getItem('khetibadi-active-farm')).toBeNull();
  });
});
