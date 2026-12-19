import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

export interface RememberedCredentials {
  identifier: string;
  password: string;
  rememberMe: true;
}

interface EncryptedCredentials {
  iv: number[];
  ciphertext: number[];
}

const STORAGE_KEY = 'remembered-login-credentials';
const KEY_RECORD = 'credentials-encryption-key';
const DATABASE_NAME = 'khetibadi-secure-credentials';
const OBJECT_STORE_NAME = 'secure-items';
const ASSOCIATED_DATA = new TextEncoder().encode('khetibadi-credentials-v1');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseCredentials(value: string): RememberedCredentials {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new Error('Saved credentials are invalid JSON.');
  }
  if (
    !isRecord(parsed) ||
    typeof parsed['identifier'] !== 'string' ||
    typeof parsed['password'] !== 'string' ||
    parsed['rememberMe'] !== true
  ) {
    throw new Error('Saved credentials have an invalid format.');
  }
  return {
    identifier: parsed['identifier'],
    password: parsed['password'],
    rememberMe: true,
  };
}

function isCryptoKey(value: unknown): value is CryptoKey {
  return (
    typeof CryptoKey !== 'undefined' &&
    value instanceof CryptoKey &&
    value.type === 'secret' &&
    value.algorithm.name === 'AES-GCM' &&
    !value.extractable
  );
}

function isEncryptedCredentials(value: unknown): value is EncryptedCredentials {
  return (
    isRecord(value) &&
    Array.isArray(value['iv']) &&
    value['iv'].length === 12 &&
    value['iv'].every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255) &&
    Array.isArray(value['ciphertext']) &&
    value['ciphertext'].every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
  );
}

@Injectable({ providedIn: 'root' })
export class CredentialStorageService {
  private nativeStorageReady?: Promise<void>;
  private database?: Promise<IDBDatabase>;

  async save(credentials: RememberedCredentials): Promise<void> {
    if (!credentials.identifier.trim() || !credentials.password || !credentials.rememberMe) {
      throw new Error('A login identifier, password, and Remember Me selection are required.');
    }

    const serialized = JSON.stringify(credentials);
    if (Capacitor.isNativePlatform()) {
      await this.prepareNativeStorage();
      await SecureStorage.setItem(STORAGE_KEY, serialized);
      return;
    }
    // The plugin's web adapter uses plaintext localStorage, so web uses encrypted IndexedDB instead.
    await this.saveEncryptedWebCredentials(serialized);
  }

  async load(): Promise<RememberedCredentials | null> {
    if (Capacitor.isNativePlatform()) {
      await this.prepareNativeStorage();
      const value = await SecureStorage.getItem(STORAGE_KEY);
      return value === null ? null : parseCredentials(value);
    }
    return this.loadEncryptedWebCredentials();
  }

  async clear(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      await this.prepareNativeStorage();
      await SecureStorage.removeItem(STORAGE_KEY);
      return;
    }
    await this.deleteWebRecords([STORAGE_KEY, KEY_RECORD]);
  }

  private prepareNativeStorage(): Promise<void> {
    this.nativeStorageReady ??= SecureStorage.setKeyPrefix('khetibadi_').catch((error: unknown) => {
      this.nativeStorageReady = undefined;
      throw error;
    });
    return this.nativeStorageReady;
  }

  private async saveEncryptedWebCredentials(serialized: string): Promise<void> {
    const key = await this.getOrCreateWebKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: ASSOCIATED_DATA },
      key,
      new TextEncoder().encode(serialized),
    );
    await this.writeWebRecord(STORAGE_KEY, {
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(ciphertext)),
    } satisfies EncryptedCredentials);
  }

  private async loadEncryptedWebCredentials(): Promise<RememberedCredentials | null> {
    const stored = await this.readWebRecord(STORAGE_KEY);
    if (stored === null) {
      return null;
    }
    if (!isEncryptedCredentials(stored)) {
      throw new Error('Encrypted saved credentials have an invalid format.');
    }
    const key = await this.getOrCreateWebKey();
    const plaintext = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: Uint8Array.from(stored.iv),
        additionalData: ASSOCIATED_DATA,
      },
      key,
      Uint8Array.from(stored.ciphertext),
    );
    return parseCredentials(new TextDecoder().decode(plaintext));
  }

  private async getOrCreateWebKey(): Promise<CryptoKey> {
    if (!globalThis.crypto?.subtle) {
      throw new Error('Secure credential storage requires Web Crypto support.');
    }
    const existing = await this.readWebRecord(KEY_RECORD);
    if (existing !== null) {
      if (!isCryptoKey(existing)) {
        throw new Error('The saved credential encryption key is invalid.');
      }
      return existing;
    }

    const generated = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    try {
      await this.addWebRecord(KEY_RECORD, generated);
      return generated;
    } catch (error) {
      if (isRecord(error) && error['name'] === 'ConstraintError') {
        const winner = await this.readWebRecord(KEY_RECORD);
        if (isCryptoKey(winner)) {
          return winner;
        }
      }
      throw error;
    }
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (!globalThis.indexedDB) {
      throw new Error('Secure credential storage requires IndexedDB support.');
    }
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(OBJECT_STORE_NAME)) {
          request.result.createObjectStore(OBJECT_STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          this.database = undefined;
        };
        resolve(database);
      };
      request.onerror = () => reject(request.error ?? new Error('Could not open credential storage.'));
      request.onblocked = () => reject(new Error('Credential storage is blocked by another app tab.'));
    }).catch((error: unknown) => {
      this.database = undefined;
      throw error;
    });
    return this.database;
  }

  private async readWebRecord(key: string): Promise<unknown | null> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(OBJECT_STORE_NAME, 'readonly');
      const request = transaction.objectStore(OBJECT_STORE_NAME).get(key);
      let value: unknown;
      request.onsuccess = () => {
        value = request.result;
      };
      transaction.oncomplete = () => resolve(value ?? null);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Could not read credential storage.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Credential storage read was interrupted.'));
    });
  }

  private async writeWebRecord(key: string, value: unknown): Promise<void> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(OBJECT_STORE_NAME, 'readwrite');
      transaction.objectStore(OBJECT_STORE_NAME).put(value, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Could not write credential storage.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Credential storage write was interrupted.'));
    });
  }

  private async addWebRecord(key: string, value: unknown): Promise<void> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(OBJECT_STORE_NAME, 'readwrite');
      transaction.objectStore(OBJECT_STORE_NAME).add(value, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Could not create credential encryption key.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Credential key creation was interrupted.'));
    });
  }

  private async deleteWebRecords(keys: string[]): Promise<void> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(OBJECT_STORE_NAME, 'readwrite');
      const store = transaction.objectStore(OBJECT_STORE_NAME);
      for (const key of keys) {
        store.delete(key);
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Could not clear credential storage.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Credential storage clear was interrupted.'));
    });
  }
}