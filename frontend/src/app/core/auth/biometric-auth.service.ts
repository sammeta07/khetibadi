import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { AccessControl, NativeBiometric } from '@capgo/capacitor-native-biometric';
import { AppUser } from '../../shared/models/user.models';
import { isAppUser } from './auth-state.service';

const CREDENTIAL_SERVER = 'com.khetibadi.app';
const BIOMETRIC_ENABLED_KEY = 'biometricEnabled';
const LEGACY_BIOMETRIC_ENABLED_KEY = 'khetibadi-biometric-login-enabled';
const BIOMETRIC_DISABLED_KEY = 'biometric_disabled';
const SESSION_EXPIRED_MESSAGE = 'Session expired, please sign in again';

interface BiometricSession {
  token: string;
  user: AppUser;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export function isJwtExpired(token: string, now = Date.now()): boolean {
  const encodedPayload = token.split('.')[1];
  if (!encodedPayload) {
    return true;
  }

  try {
    const base64 = encodedPayload.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as unknown;
    return !isRecord(payload) || typeof payload['exp'] !== 'number' || payload['exp'] * 1000 <= now;
  } catch {
    return true;
  }
}

@Injectable({ providedIn: 'root' })
export class BiometricAuthService {
  private readonly availableState = signal(false);
  private readonly enabledState = signal(localStorage.getItem(BIOMETRIC_ENABLED_KEY) === 'true');
  private readonly savedSessionState = signal(false);
  private readonly biometricPendingState = signal(false);
  private availabilityCheck?: Promise<void>;

  readonly available = this.availableState.asReadonly();
  readonly enabled = this.enabledState.asReadonly();
  readonly hasSavedSession = this.savedSessionState.asReadonly();
  readonly isBiometricPending = this.biometricPendingState.asReadonly();

  isStartupUnlockRequired(): boolean {
    return Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      this.enabled();
  }

  async refreshAvailability(): Promise<void> {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
      this.availableState.set(false);
      this.savedSessionState.set(false);
      this.enabledState.set(false);
      return;
    }

    const pending = this.availabilityCheck ?? (this.availabilityCheck = this.loadAvailability());
    try {
      await pending;
    } finally {
      if (this.availabilityCheck === pending) {
        this.availabilityCheck = undefined;
      }
    }
  }

  async enableForSession(token: string, user: AppUser): Promise<void> {
    await this.refreshAvailability();
    if (!this.available()) {
      throw new Error('Fingerprint authentication is not available on this device.');
    }
    await NativeBiometric.verifyIdentity({
      reason: 'Enable fingerprint unlock for KhetiBadi.',
      title: 'Enable Fingerprint Unlock',
      subtitle: 'Confirm your identity',
      description: 'Verify your fingerprint to enable quick unlock.',
      negativeButtonText: 'Cancel',
    });
    await this.saveCredentials(token, user);
  }

  async saveSessionIfEnabled(token: string, user: AppUser): Promise<void> {
    await this.refreshAvailability();
    if (!this.available() || !this.enabled() || this.isExplicitlyDisabled()) {
      return;
    }
    await this.saveCredentials(token, user);
  }

  async disable(): Promise<void> {
    localStorage.setItem(BIOMETRIC_ENABLED_KEY, 'false');
    localStorage.removeItem(LEGACY_BIOMETRIC_ENABLED_KEY);
    localStorage.removeItem(BIOMETRIC_DISABLED_KEY);
    this.enabledState.set(false);
    this.savedSessionState.set(false);
    this.biometricPendingState.set(false);
    try {
      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
        await NativeBiometric.deleteCredentials({ server: CREDENTIAL_SERVER });
      }
    } catch (error) {
      console.error('Could not clear the fingerprint unlock credentials.', error);
      throw error;
    }
  }

  async unlockSession(): Promise<BiometricSession> {
    this.biometricPendingState.set(true);
    try {
      await this.refreshAvailability();
      if (!this.available() || !this.hasSavedSession()) {
        throw new Error('Fingerprint sign-in is not set up on this device.');
      }

      let credentials: { username: string; password: string };
      try {
        credentials = await NativeBiometric.getSecureCredentials({
          server: CREDENTIAL_SERVER,
          title: 'Fingerprint Sign In',
          subtitle: 'Unlock KhetiBadi',
          description: 'Authenticate to restore your saved session.',
          negativeButtonText: 'Cancel',
        });
      } catch (error) {
        if (this.hasErrorCode(error, 21)) {
          await this.clearSavedSession();
          throw new Error('Fingerprint sign-in is no longer available. Sign in and enable it again.');
        }
        throw error;
      }

      let session: unknown;
      try {
        session = JSON.parse(credentials.password) as unknown;
      } catch {
        await this.clearSavedSession();
        throw new Error('Saved fingerprint session is invalid. Please sign in again.');
      }

      if (
        !isRecord(session) ||
        typeof session['token'] !== 'string' ||
        !isAppUser(session['user'])
      ) {
        await this.clearSavedSession();
        throw new Error('Saved fingerprint session is invalid. Please sign in again.');
      }

      const restored = { token: session['token'], user: session['user'] };
      if (isJwtExpired(restored.token)) {
        await this.clearSavedSession();
        throw new Error(SESSION_EXPIRED_MESSAGE);
      }
      return restored;
    } finally {
      this.biometricPendingState.set(false);
    }
  }

  requireBiometricUnlock(): void {
    this.biometricPendingState.set(true);
  }

  clearBiometricPending(): void {
    this.biometricPendingState.set(false);
  }

  private async saveCredentials(token: string, user: AppUser): Promise<void> {
    await NativeBiometric.setCredentials({
      username: user.email ?? user.id,
      password: JSON.stringify({ token, user } satisfies BiometricSession),
      server: CREDENTIAL_SERVER,
      accessControl: AccessControl.BIOMETRY_ANY,
      title: 'Enable Fingerprint Login',
      negativeButtonText: 'Cancel',
    });
    localStorage.removeItem(BIOMETRIC_DISABLED_KEY);
    this.setEnabled(true);
    this.savedSessionState.set(true);
  }

  private async clearSavedSession(): Promise<void> {
    try {
      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
        await NativeBiometric.deleteCredentials({ server: CREDENTIAL_SERVER });
      }
    } catch (error) {
      console.warn('Could not delete saved biometric credentials.', error);
    } finally {
      this.setEnabled(false);
      this.savedSessionState.set(false);
      this.biometricPendingState.set(false);
    }
  }

  private async loadAvailability(): Promise<void> {
    const result = await NativeBiometric.isAvailable({ useFallback: false });
    this.availableState.set(result.isAvailable);

    const wasLegacyEnabled = localStorage.getItem(LEGACY_BIOMETRIC_ENABLED_KEY) === 'true';
    localStorage.removeItem(LEGACY_BIOMETRIC_ENABLED_KEY);
    if (wasLegacyEnabled && !this.isEnabledInStorage()) {
      try {
        await NativeBiometric.deleteCredentials({ server: CREDENTIAL_SERVER });
      } catch (error) {
        console.warn('Could not delete legacy biometric credentials.', error);
      }
    }

    if (!result.isAvailable) {
      this.enabledState.set(false);
      this.savedSessionState.set(false);
      return;
    }

    if (!this.isEnabledInStorage() || this.isExplicitlyDisabled()) {
      this.enabledState.set(false);
      this.savedSessionState.set(false);
      return;
    }

    const credentials = await NativeBiometric.isCredentialsSaved({ server: CREDENTIAL_SERVER });
    this.savedSessionState.set(credentials.isSaved);
    if (!credentials.isSaved) {
      this.setEnabled(false);
    } else {
      this.enabledState.set(true);
    }
  }

  private setEnabled(enabled: boolean): void {
    localStorage.setItem(BIOMETRIC_ENABLED_KEY, String(enabled));
    localStorage.removeItem(LEGACY_BIOMETRIC_ENABLED_KEY);
    this.enabledState.set(enabled);
  }

  private isEnabledInStorage(): boolean {
    return localStorage.getItem(BIOMETRIC_ENABLED_KEY) === 'true';
  }

  private isExplicitlyDisabled(): boolean {
    return localStorage.getItem(BIOMETRIC_DISABLED_KEY) === 'true';
  }

  private hasErrorCode(error: unknown, code: number): boolean {
    return isRecord(error) && Number(error['code']) === code;
  }
}