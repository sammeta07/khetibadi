import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import type { RememberedCredentials } from './credential-storage.service';

const nativePlatformMock = vi.hoisted(() => vi.fn(() => false));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: nativePlatformMock },
}));

vi.mock('@aparajita/capacitor-secure-storage', () => ({
  SecureStorage: {
    setKeyPrefix: vi.fn(),
    setItem: vi.fn(),
    getItem: vi.fn(),
    removeItem: vi.fn(),
  },
}));

const secureStorageMocks = vi.mocked(SecureStorage);

describe('CredentialStorageService', () => {
  const credentials: RememberedCredentials = {
    identifier: 'owner@example.test',
    password: 'a-private-password',
    rememberMe: true,
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    nativePlatformMock.mockReset().mockReturnValue(true);
    secureStorageMocks.setKeyPrefix.mockReset().mockResolvedValue(undefined);
    secureStorageMocks.setItem.mockReset().mockResolvedValue(undefined);
    secureStorageMocks.getItem.mockReset().mockResolvedValue(null);
    secureStorageMocks.removeItem.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    nativePlatformMock.mockReset().mockReturnValue(false);
  });

  it('stores credentials only through native secure storage', async () => {
    const { CredentialStorageService } = await import('./credential-storage.service');
    const service = new CredentialStorageService();

    await service.save(credentials);

    expect(secureStorageMocks.setKeyPrefix).toHaveBeenCalledWith('khetibadi_');
    expect(secureStorageMocks.setItem).toHaveBeenCalledWith(
      'remembered-login-credentials',
      JSON.stringify(credentials),
    );
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('loads and clears saved credentials through native secure storage', async () => {
    secureStorageMocks.getItem.mockResolvedValue(JSON.stringify(credentials));
    const { CredentialStorageService } = await import('./credential-storage.service');
    const service = new CredentialStorageService();

    await expect(service.load()).resolves.toEqual(credentials);
    await service.clear();

    expect(secureStorageMocks.getItem).toHaveBeenCalledWith('remembered-login-credentials');
    expect(secureStorageMocks.removeItem).toHaveBeenCalledWith('remembered-login-credentials');
  });
});
