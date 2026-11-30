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

  it('remembers the user and token in local storage when requested', () => {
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
    state.setAccessToken('remembered-token', true);
    state.setUser(user, true);

    const restored = new AuthStateService();

    expect(localStorage.getItem('khetibadi-access-token')).toBe('remembered-token');
    expect(sessionStorage.getItem('khetibadi-access-token')).toBeNull();
    expect(restored.user()).toEqual(user);
    expect(restored.accessToken).toBe('remembered-token');
    expect(restored.rememberMe).toBe(true);
  });

  it('keeps the remembered login after sign-out and clears it when the preference is removed', () => {
    const state = new AuthStateService();
    state.rememberLogin('vipin@example.com');
    state.setAccessToken('remembered-token', true);
    state.setUser({
      id: '3',
      name: 'Owner',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    }, true);
    state.clear();

    const restored = new AuthStateService();
    expect(restored.user()).toBeNull();
    expect(restored.rememberedLogin).toBe('vipin@example.com');
    expect(restored.rememberMe).toBe(true);

    restored.clearRememberedLogin();
    expect(restored.rememberedLogin).toBe('');
    expect(restored.rememberMe).toBe(false);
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
    expect(localStorage.getItem('khetibadi-active-farm')).toBeNull();
  });
});
