import { InjectionToken } from '@angular/core';
import type { LocalUnlockRecord } from '@banaan/crypto';
import type { AccountKeyBundle, ItemRecord, Vault } from '@banaan/protocol';

/**
 * Device-local persistence. Holds ONLY ciphertext, wrapped keys and non-sensitive preferences
 * (SECURITY.md §7). The refresh token is stored sealed under the account key.
 */
export interface DeviceRecord {
  deviceId: string;
}

export interface StoredAccount {
  userId: string;
  username: string;
  isAdmin: boolean;
  passwordEpoch: number;
  keys: AccountKeyBundle;
  localUnlock: LocalUnlockRecord;
  /** Refresh token sealed under AK (absent after logout/revocation). */
  sealedRefresh?: string;
}

export interface CachedVault {
  vault: Vault;
  revision: number;
  items: ItemRecord[];
}

export interface Preferences {
  autoLockMinutes: number;
  /** Server origin for the desktop/mobile apps; unused on the web (same origin). */
  serverUrl?: string;
  clipboardClearSeconds: number;
}

export const DEFAULT_PREFERENCES: Preferences = { autoLockMinutes: 5, clipboardClearSeconds: 30 };

export interface LocalStore {
  get<T>(key: StoreKey): Promise<T | undefined>;
  set<T>(key: StoreKey, value: T): Promise<void>;
  delete(key: StoreKey): Promise<void>;
  /** Deletes everything except device id and preferences (logout / account switch). */
  clearAccount(): Promise<void>;
}

export type StoreKey = 'device' | 'account' | 'preferences' | `vault:${string}`;

export const LOCAL_STORE = new InjectionToken<LocalStore>('LOCAL_STORE');

export class MemoryStore implements LocalStore {
  private readonly map = new Map<string, unknown>();
  async get<T>(key: StoreKey) {
    const v = this.map.get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }
  async set<T>(key: StoreKey, value: T) {
    this.map.set(key, structuredClone(value));
  }
  async delete(key: StoreKey) {
    this.map.delete(key);
  }
  async clearAccount() {
    for (const k of [...this.map.keys()]) if (k !== 'device' && k !== 'preferences') this.map.delete(k);
  }
}

const DB_NAME = 'banaan';
const STORE = 'kv';

export class IndexedDbStore implements LocalStore {
  private readonly db: Promise<IDBDatabase>;

  constructor() {
    this.db = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  private async tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
    const db = await this.db;
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : (undefined as T));
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  get<T>(key: StoreKey) {
    return this.tx<T | undefined>('readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
  }
  async set<T>(key: StoreKey, value: T) {
    await this.tx('readwrite', (s) => {
      s.put(value, key);
    });
  }
  async delete(key: StoreKey) {
    await this.tx('readwrite', (s) => {
      s.delete(key);
    });
  }
  async clearAccount() {
    const keys = await this.tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
    await this.tx('readwrite', (s) => {
      for (const k of keys) if (k !== 'device' && k !== 'preferences') s.delete(k);
    });
  }
}
