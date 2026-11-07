import {
  type AccountSecrets,
  createAccount,
  createLocalUnlock,
  DecryptionError,
  formatRecoveryKey,
  generatePassword,
  generateRecoveryKey,
  type LocalUnlockRecord,
  newVaultKey,
  opaqueClient,
  openAccount,
  openItem,
  openLocalUnlock,
  openRefreshToken,
  openVaultMeta,
  parseRecoveryKey,
  passwordEntropyBits,
  type PasswordOptions,
  recoveryAuthKey,
  sealItem,
  sealRefreshToken,
  sealVaultMeta,
  signWithAccount,
  sodiumReady,
  unwrapAccountKeyWithPassword,
  unwrapAccountKeyWithRecovery,
  unwrapVaultKey,
  utf8,
  wipe,
  wipeAccountSecrets,
  wrapAccountKeyForPassword,
  wrapAccountKeyForRecovery,
  wrapVaultKey,
} from '@banaan/crypto';
import { AccountKeyBundle, Id, ItemRecord, Vault } from '@banaan/protocol';
import { recoveryFinishMessage } from '@banaan/protocol/constants';
import { z } from 'zod';
import { Item, VaultMeta } from '../model-schema';

/**
 * The only place in the client that touches key material. In the app it runs inside a dedicated
 * Web Worker (crypto.worker.ts); unit tests run it in-process. All inputs/outputs are
 * structured-clone friendly. See SECURITY.md §4 and §7.
 *
 * Every value that came from the server is schema-validated here before it reaches any key
 * operation (crypto audit #2, L2), and every error path wipes the key material it created (L1).
 */

export interface RegistrationResult {
  registrationRecord: string;
  keys: AccountKeyBundle;
  recoveryAuthKey: string;
  recoveryKeyText: string;
  personalVault: { id: string; wrappedVaultKey: string; encryptedMeta: string };
  localUnlock: LocalUnlockRecord;
}

export interface RecoveryResult {
  registrationRecord: string;
  wrappedAccountKeyPassword: string;
  newWrappedAccountKeyRecovery: string;
  newRecoveryAuthKey: string;
  newRecoveryKeyText: string;
  localUnlock: LocalUnlockRecord;
  /** Ed25519 signature authorising recovery/finish (crypto audit #2, L3). */
  signature: string;
}

export interface DecryptedRecord {
  id: string;
  revision: number;
  item: Item | null;
  /** True when the record could not be decrypted or validated (never silently dropped). */
  corrupt?: boolean;
}

export interface OpenedVault {
  id: string;
  name: string;
  role: Vault['role'];
  revision: number;
}

interface Pending {
  password: string;
  state: string;
  exportKey?: string;
  recoveryKey?: Uint8Array;
  timer: ReturnType<typeof setTimeout>;
}

/** Pending flow secrets (password, export key, recovery key) expire after this (audit #2, I4). */
const PENDING_TTL_MS = 2 * 60_000;

const OpaqueMessage = z.string().min(1).max(2048).regex(/^[A-Za-z0-9_-]+$/);
const Base64Url = z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/);

export class VaultEngine {
  private secrets: AccountSecrets | null = null;
  /** Vault keys, cached per (vaultId, wrappedVaultKey) so a re-wrapped/rotated key is reloaded. */
  private readonly vaultKeys = new Map<string, { wrapped: string; key: Uint8Array }>();
  private pending: Pending | null = null;

  async init(): Promise<void> {
    await Promise.all([sodiumReady(), opaqueClient.opaqueReady()]);
  }

  isUnlocked(): boolean {
    return this.secrets !== null;
  }

  // --- registration ------------------------------------------------------------------------

  registerStart(password: string): { registrationRequest: string } {
    this.clearPending();
    const { clientRegistrationState, registrationRequest } = opaqueClient.startRegistration(password);
    this.setPending({ password, state: clientRegistrationState });
    return { registrationRequest };
  }

  registerFinish(args: {
    username: string;
    userId: string;
    deviceId: string;
    vaultId: string;
    registrationResponse: string;
  }): RegistrationResult {
    const p = this.takePending();
    Id.parse(args.userId);
    Id.parse(args.vaultId);
    const { registrationRecord, exportKey } = opaqueClient.finishRegistration(
      args.username,
      p.password,
      p.state,
      OpaqueMessage.parse(args.registrationResponse),
    );
    const rk = generateRecoveryKey();
    let secrets: AccountSecrets | undefined;
    let vk: Uint8Array | undefined;
    try {
      const created = createAccount(args.userId, exportKey, rk);
      secrets = created.secrets;
      vk = newVaultKey();
      const personalVault = {
        id: args.vaultId,
        wrappedVaultKey: wrapVaultKey(secrets.accountKey, args.vaultId, args.userId, vk),
        encryptedMeta: sealVaultMeta(vk, args.vaultId, { name: 'Personal' } satisfies VaultMeta),
      };
      const localUnlock = createLocalUnlock(args.userId, args.deviceId, p.password, secrets.accountKey);
      const result: RegistrationResult = {
        registrationRecord,
        keys: created.bundle,
        recoveryAuthKey: recoveryAuthKey(rk),
        recoveryKeyText: formatRecoveryKey(rk),
        personalVault,
        localUnlock,
      };
      this.adopt(secrets);
      this.vaultKeys.set(args.vaultId, { wrapped: personalVault.wrappedVaultKey, key: vk });
      return result;
    } catch (e) {
      wipeAccountSecrets(secrets);
      wipe(vk);
      throw e;
    } finally {
      wipe(rk);
    }
  }

  // --- login -------------------------------------------------------------------------------

  loginStart(password: string): { startLoginRequest: string } {
    this.clearPending();
    const { clientLoginState, startLoginRequest } = opaqueClient.startLogin(password);
    this.setPending({ password, state: clientLoginState });
    return { startLoginRequest };
  }

  /** Returns null when the password is wrong. Keeps the export key until `loginComplete`. */
  loginFinish(args: { username: string; loginResponse: string }): { finishLoginRequest: string } | null {
    const p = this.pending;
    if (!p) throw new Error('no login in progress');
    const result = opaqueClient.finishLogin(args.username, p.password, p.state, OpaqueMessage.parse(args.loginResponse));
    if (!result) {
      this.clearPending();
      return null;
    }
    p.exportKey = result.exportKey;
    return { finishLoginRequest: result.finishLoginRequest };
  }

  loginComplete(args: { userId: string; deviceId: string; keys: AccountKeyBundle }): { localUnlock: LocalUnlockRecord } {
    const p = this.takePending();
    if (!p.exportKey) throw new Error('login not finished');
    const userId = Id.parse(args.userId);
    const keys = AccountKeyBundle.parse(args.keys);
    const ak = unwrapAccountKeyWithPassword(userId, p.exportKey, keys.wrappedAccountKeyPassword);
    try {
      const localUnlock = createLocalUnlock(userId, args.deviceId, p.password, ak);
      this.adopt(openAccount(userId, ak, keys));
      return { localUnlock };
    } catch (e) {
      wipe(ak);
      throw e;
    }
  }

  // --- local unlock (offline capable) ----------------------------------------------------------

  unlockLocal(args: {
    userId: string;
    deviceId: string;
    password: string;
    record: LocalUnlockRecord;
    keys: AccountKeyBundle;
  }): boolean {
    const keys = AccountKeyBundle.parse(args.keys);
    let ak: Uint8Array;
    try {
      ak = openLocalUnlock(args.userId, args.deviceId, args.password, args.record);
    } catch (e) {
      if (e instanceof DecryptionError) return false;
      throw e;
    }
    try {
      this.adopt(openAccount(args.userId, ak, keys));
    } catch (e) {
      wipe(ak);
      throw e;
    }
    return true;
  }

  // --- recovery ----------------------------------------------------------------------------

  recoveryStart(args: { recoveryKeyText: string; newPassword: string }): {
    recoveryAuthKey: string;
    registrationRequest: string;
  } {
    this.clearPending();
    const rk = parseRecoveryKey(args.recoveryKeyText);
    try {
      const { clientRegistrationState, registrationRequest } = opaqueClient.startRegistration(args.newPassword);
      const auth = recoveryAuthKey(rk);
      this.setPending({ password: args.newPassword, state: clientRegistrationState, recoveryKey: rk });
      return { recoveryAuthKey: auth, registrationRequest };
    } catch (e) {
      wipe(rk);
      throw e;
    }
  }

  recoveryFinish(args: {
    username: string;
    userId: string;
    deviceId: string;
    wrappedAccountKeyRecovery: string;
    registrationResponse: string;
    keys: AccountKeyBundle;
    challengeId: string;
    challenge: string;
  }): RecoveryResult {
    const p = this.takePending();
    if (!p.recoveryKey) throw new Error('no recovery in progress');
    const newRk = generateRecoveryKey();
    let ak: Uint8Array | undefined;
    let secrets: AccountSecrets | undefined;
    try {
      const userId = Id.parse(args.userId);
      const keys = AccountKeyBundle.parse(args.keys);
      ak = unwrapAccountKeyWithRecovery(userId, p.recoveryKey, Base64Url.parse(args.wrappedAccountKeyRecovery));
      secrets = openAccount(userId, ak, keys);
      const { registrationRecord, exportKey } = opaqueClient.finishRegistration(
        args.username,
        p.password,
        p.state,
        OpaqueMessage.parse(args.registrationResponse),
      );
      // Re-wrap AK for the new password and a NEW recovery key (rotation on use).
      const fields = {
        registrationRecord,
        wrappedAccountKeyPassword: wrapAccountKeyForPassword(userId, ak, exportKey),
        newWrappedAccountKeyRecovery: wrapAccountKeyForRecovery(userId, ak, newRk),
        newRecoveryAuthKey: recoveryAuthKey(newRk),
      };
      const signature = signWithAccount(
        secrets,
        utf8(
          recoveryFinishMessage({
            userId,
            challengeId: Id.parse(args.challengeId),
            challenge: Base64Url.parse(args.challenge),
            ...fields,
          }),
        ),
      );
      const result: RecoveryResult = {
        ...fields,
        newRecoveryKeyText: formatRecoveryKey(newRk),
        localUnlock: createLocalUnlock(userId, args.deviceId, p.password, ak),
        signature,
      };
      this.adopt(secrets);
      return result;
    } catch (e) {
      if (secrets) wipeAccountSecrets(secrets); // also wipes ak
      else wipe(ak);
      throw e;
    } finally {
      wipe(newRk, p.recoveryKey);
    }
  }

  // --- vaults & items ------------------------------------------------------------------------

  openVaults(vaults: Vault[]): OpenedVault[] {
    const s = this.requireSecrets();
    const out: OpenedVault[] = [];
    for (const raw of vaults) {
      try {
        const v = Vault.parse(raw);
        const cached = this.vaultKeys.get(v.id);
        let vk: Uint8Array;
        if (cached && cached.wrapped === v.wrappedVaultKey) {
          vk = cached.key;
        } else {
          vk = unwrapVaultKey(s.accountKey, v.id, s.userId, v.wrappedVaultKey);
          if (cached) wipe(cached.key);
          this.vaultKeys.set(v.id, { wrapped: v.wrappedVaultKey, key: vk });
        }
        const meta = VaultMeta.parse(openVaultMeta(vk, v.id, v.encryptedMeta));
        out.push({ id: v.id, name: meta.name, role: v.role, revision: v.revision });
      } catch {
        // A vault we cannot open is skipped (and surfaced by the caller as unavailable).
      }
    }
    return out;
  }

  decryptItems(vaultId: string, records: ItemRecord[]): DecryptedRecord[] {
    const vk = this.vaultKey(vaultId);
    return records.map((raw) => {
      const parsed = ItemRecord.safeParse(raw);
      if (!parsed.success) return { id: String((raw as { id?: unknown }).id ?? ''), revision: 0, item: null, corrupt: true };
      const r = parsed.data;
      if (r.ciphertext === null) return { id: r.id, revision: r.revision, item: null };
      try {
        return { id: r.id, revision: r.revision, item: Item.parse(openItem(vk, vaultId, r.id, r.ciphertext)) };
      } catch {
        return { id: r.id, revision: r.revision, item: null, corrupt: true };
      }
    });
  }

  encryptItem(vaultId: string, itemId: string, item: Item): string {
    return sealItem(this.vaultKey(vaultId), vaultId, Id.parse(itemId), Item.parse(item));
  }

  /**
   * Encrypts many items (e.g. a KeePass import). Items that fail validation are skipped and
   * counted instead of aborting the whole import.
   */
  encryptItems(vaultId: string, items: { id: string; item: unknown }[]): { records: { id: string; ciphertext: string }[]; skipped: number } {
    const records: { id: string; ciphertext: string }[] = [];
    let skipped = 0;
    for (const { id, item } of items) {
      const parsed = Item.safeParse(item);
      if (!parsed.success) {
        skipped++;
        continue;
      }
      records.push({ id, ciphertext: this.encryptItem(vaultId, id, parsed.data) });
    }
    return { records, skipped };
  }

  // --- refresh token at rest -------------------------------------------------------------------

  sealRefresh(deviceId: string, token: string): string {
    const s = this.requireSecrets();
    return sealRefreshToken(s.accountKey, s.userId, deviceId, token);
  }

  openRefresh(deviceId: string, sealed: string): string {
    const s = this.requireSecrets();
    return openRefreshToken(s.accountKey, s.userId, deviceId, sealed);
  }

  // --- generator (needs no keys; runs here so libsodium stays off the UI thread) -------------

  generatePassword(options: PasswordOptions): { password: string; bits: number } {
    return { password: generatePassword(options), bits: passwordEntropyBits(options) };
  }

  // --- lock --------------------------------------------------------------------------------

  lock(): void {
    wipeAccountSecrets(this.secrets);
    this.secrets = null;
    for (const { key } of this.vaultKeys.values()) wipe(key);
    this.vaultKeys.clear();
    this.clearPending();
  }

  // --- internals -----------------------------------------------------------------------------

  private adopt(secrets: AccountSecrets): void {
    this.lock();
    this.secrets = secrets;
  }

  private requireSecrets(): AccountSecrets {
    if (!this.secrets) throw new Error('locked');
    return this.secrets;
  }

  private vaultKey(vaultId: string): Uint8Array {
    this.requireSecrets();
    const vk = this.vaultKeys.get(vaultId);
    if (!vk) throw new Error('unknown vault');
    return vk.key;
  }

  private setPending(p: Omit<Pending, 'timer'>): void {
    const timer = setTimeout(() => this.clearPending(), PENDING_TTL_MS);
    this.pending = { ...p, timer };
  }

  private takePending(): Pending {
    const p = this.pending;
    if (!p) throw new Error('no operation in progress');
    clearTimeout(p.timer);
    this.pending = null;
    return p;
  }

  private clearPending(): void {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      if (this.pending.recoveryKey) wipe(this.pending.recoveryKey);
    }
    this.pending = null;
  }
}
