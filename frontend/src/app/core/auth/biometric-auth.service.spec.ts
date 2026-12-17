import { Capacitor } from '@capacitor/core';
import {
  AuthenticationStrength,
  BiometryType,
  NativeBiometric,
} from '@capgo/capacitor-native-biometric';
import { AppUser } from '../../shared/models/user.models';

vi.mock('@capgo/capacitor-native-biometric', () => ({
  AccessControl: { BIOMETRY_ANY: 1 },
  AuthenticationStrength: { STRONG: 1 },
  BiometryType: { FINGERPRINT: 3 },
  NativeBiometric: {
    isAvailable: vi.fn(),
    isCredentialsSaved: vi.fn(),
    getSecureCredentials: vi.fn(),
    setCredentials: vi.fn(),
    deleteCredentials: vi.fn(),
    verifyIdentity: vi.fn(),
  },
}));

const biometricMocks = vi.mocked(NativeBiometric);

const tokenWithExpiration = (expiration: number): string => {
  const payload = btoa(JSON.stringify({ exp: expiration }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `header.${payload}.signature`;
};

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
    biometricMocks.verifyIdentity.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('does not enable biometrics just because the device supports them', async () => {
    const { BiometricAuthService } = await import('./biometric-auth.service');
    const service = new BiometricAuthService();

    await service.refreshAvailability();
    await service.saveSessionIfEnabled('test-token', user);

    expect(service.available()).toBe(true);
    expect(service.enabled()).toBe(false);
    expect(service.hasSavedSession()).toBe(false);
    expect(biometricMocks.setCredentials).not.toHaveBeenCalled();
  });

  it('verifies identity once before saving an explicitly enabled biometric session', async () => {
    const { BiometricAuthService } = await import('./biometric-auth.service');
    const service = new BiometricAuthService();
    biometricMocks.verifyIdentity.mockImplementation(async () => {
      expect(biometricMocks.setCredentials).not.toHaveBeenCalled();
    });

    await service.enableForSession('test-token', user);

    expect(biometricMocks.verifyIdentity).toHaveBeenCalledOnce();
    expect(service.enabled()).toBe(true);
    expect(service.hasSavedSession()).toBe(true);
    expect(localStorage.getItem('biometricEnabled')).toBe('true');
    expect(biometricMocks.setCredentials).toHaveBeenCalledWith(
      expect.objectContaining({
        username: user.email,
        password: JSON.stringify({ token: 'test-token', user }),
      }),
    );
  });

  it('honors explicit opt-out but saves the session when re-enabled', async () => {
    const { BiometricAuthService } = await import('./biometric-auth.service');
    const service = new BiometricAuthService();
    localStorage.setItem('khetibadi_remembered_user', user.email ?? '');

    await service.refreshAvailability();
    await service.disable();
    expect(localStorage.getItem('biometricEnabled')).toBe('false');
    expect(localStorage.getItem('khetibadi_remembered_user')).toBe(user.email);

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
    localStorage.setItem('biometricEnabled', 'true');
    const { BiometricAuthService } = await import('./biometric-auth.service');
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

  it('does not treat sessions automatically enabled by older versions as opted in', async () => {
    localStorage.setItem('khetibadi-biometric-login-enabled', 'true');
    biometricMocks.isCredentialsSaved.mockResolvedValue({ isSaved: true });

    const { BiometricAuthService } = await import('./biometric-auth.service');
    const service = new BiometricAuthService();
    await service.refreshAvailability();

    expect(service.enabled()).toBe(false);
    expect(service.hasSavedSession()).toBe(false);
    expect(localStorage.getItem('biometricEnabled')).toBeNull();
    expect(localStorage.getItem('khetibadi-biometric-login-enabled')).toBeNull();
    expect(biometricMocks.deleteCredentials).toHaveBeenCalledOnce();
  });
});

describe('isJwtExpired', () => {
  it('identifies expired JWTs', async () => {
    const { isJwtExpired } = await import('./biometric-auth.service');
    expect(isJwtExpired(tokenWithExpiration(1), 2000)).toBe(true);
  });

  it('keeps JWTs valid until their expiration time', async () => {
    const { isJwtExpired } = await import('./biometric-auth.service');
    expect(isJwtExpired(tokenWithExpiration(3), 2000)).toBe(false);
  });

  it('treats malformed JWTs as expired', async () => {
    const { isJwtExpired } = await import('./biometric-auth.service');
    expect(isJwtExpired('not-a-jwt')).toBe(true);
  });
});
