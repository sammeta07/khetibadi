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
