import { Capacitor } from '@capacitor/core';
import {
  AuthenticationStrength,
  BiometryType,
} from '@capgo/capacitor-native-biometric';
import { AppUser } from '../../shared/models/domain.models';
import { BiometricAuthService, isJwtExpired } from './biometric-auth.service';

const biometricMocks = vi.hoisted(() => ({
  isAvailable: vi.fn(),
  isCredentialsSaved: vi.fn(),
  getSecureCredentials: vi.fn(),
  setCredentials: vi.fn(),
  deleteCredentials: vi.fn(),
}));

vi.mock('@capgo/capacitor-native-biometric', () => ({
  AccessControl: { BIOMETRY_ANY: 1 },
  AuthenticationStrength: { STRONG: 1 },
  BiometryType: { FINGERPRINT: 3 },
  NativeBiometric: biometricMocks,
}));

const tokenWithExpiration = (expiration: number): string => {
  const payload = btoa(JSON.stringify({ exp: expiration }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `header.${payload}.signature`;
};

describe('isJwtExpired', () => {
  it('identifies expired JWTs', () => {
    expect(isJwtExpired(tokenWithExpiration(1), 2000)).toBe(true);
  });

  it('keeps JWTs valid until their expiration time', () => {
    expect(isJwtExpired(tokenWithExpiration(3), 2000)).toBe(false);
  });

  it('treats malformed JWTs as expired', () => {
    expect(isJwtExpired('not-a-jwt')).toBe(true);
  });
});

describe('BiometricAuthService', () => {
  const user: AppUser = {
    id: 'user-1',
    name: 'Hari Prasad',
    mobile: null,
    email: 'hari@example.com',
    ownedFarms: [],
    managedFarms: [],
    workerFarms: [],
    farmMemberships: [],
  };
  const availableResult = {
    isAvailable: true,
    authenticationStrength: AuthenticationStrength.STRONG,
    biometryType: BiometryType.FINGERPRINT,
    deviceIsSecure: true,
    strongBiometryIsAvailable: true,
  };

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    biometricMocks.isAvailable.mockReset().mockResolvedValue(availableResult);
    biometricMocks.isCredentialsSaved.mockReset().mockResolvedValue({ isSaved: false });
    biometricMocks.getSecureCredentials.mockReset();
    biometricMocks.setCredentials.mockReset().mockResolvedValue(undefined);
    biometricMocks.deleteCredentials.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('enables biometrics and saves the first successful login by default', async () => {
    const service = new BiometricAuthService();

    await service.saveSessionIfEnabled('test-token', user);

    expect(service.available()).toBe(true);
    expect(service.enabled()).toBe(true);
    expect(service.hasSavedSession()).toBe(true);
    expect(biometricMocks.setCredentials).toHaveBeenCalledWith(
      expect.objectContaining({
        username: user.email,
        password: JSON.stringify({ token: 'test-token', user }),
      }),
    );
  });

  it('honors explicit opt-out but saves the session when re-enabled', async () => {
    const service = new BiometricAuthService();

    await service.refreshAvailability();
    await service.disable();
    expect(localStorage.getItem('biometric_disabled')).toBe('true');

    await service.saveSessionIfEnabled('test-token', user);
    expect(service.enabled()).toBe(false);
    expect(biometricMocks.setCredentials).not.toHaveBeenCalled();

    await service.enableForSession('test-token', user);

    expect(service.enabled()).toBe(true);
    expect(service.hasSavedSession()).toBe(true);
    expect(localStorage.getItem('biometric_disabled')).toBeNull();
    expect(biometricMocks.setCredentials).toHaveBeenCalledOnce();
  });

  it('keeps biometric unlock pending only while the prompt is active', async () => {
    const service = new BiometricAuthService();
    const token = tokenWithExpiration(Math.floor(Date.now() / 1000) + 3600);
    biometricMocks.isCredentialsSaved.mockResolvedValue({ isSaved: true });
    biometricMocks.getSecureCredentials.mockImplementation(async () => {
      expect(service.isBiometricPending()).toBe(true);
      return { username: user.email ?? user.id, password: JSON.stringify({ token, user }) };
    });

    const session = await service.unlockSession();

    expect(session.token).toBe(token);
    expect(service.isBiometricPending()).toBe(false);
  });
});
