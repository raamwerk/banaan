import { beforeAll, describe, expect, it } from 'vitest';
import { DecryptionError, open, seal } from './aead';
import { associatedData, fromB64, toB64, utf8 } from './encoding';
import { deriveSubkey, KDF_LABEL } from './kdf';
import {
  createAccount,
  createLocalUnlock,
  openAccount,
  openLocalUnlock,
  openRefreshToken,
  recoveryAuthKey,
  sealRefreshToken,
  unwrapAccountKeyWithPassword,
  unwrapAccountKeyWithRecovery,
  unwrapVaultKey,
  wrapAccountKeyForPassword,
  wrapVaultKey,
  newVaultKey,
  wipeAccountSecrets,
} from './keys';
import { openItem, openVaultMeta, sealItem, sealVaultMeta } from './records';
import { formatRecoveryKey, generateRecoveryKey, parseRecoveryKey, RecoveryKeyFormatError } from './recovery';
import { sodium, sodiumReady } from './sodium';

const USER = '3f0e8a52-1d7b-4c1e-9a7f-6b1f2b1b0c11';
const OTHER_USER = '0b6a9b0e-7c3e-4f57-8d58-2c1b4e9d0a22';
const VAULT = '5d1b3c5e-2a9f-4b8e-8c7d-1f2e3d4c5b66';
const ITEM = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c77';
const DEVICE = 'device-1';

beforeAll(async () => {
  await sodiumReady();
});

const fixedKey = () => new Uint8Array(32).map((_, i) => i);
const exportKey = () => toB64(new Uint8Array(64).map((_, i) => 255 - i));

describe('encoding', () => {
  it('round-trips base64url without padding', () => {
    const bytes = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
    const text = toB64(bytes);
    expect(text).not.toMatch(/[=+/]/);
    expect(fromB64(text)).toEqual(bytes);
  });

  it('rejects non-base64url input', () => {
    expect(() => fromB64('ab+/')).toThrow();
  });

  it('encodes associated data unambiguously', () => {
    expect(associatedData('p', 'ab', 'c')).not.toEqual(associatedData('p', 'a', 'bc'));
    expect(associatedData('p', 'a|b')).not.toEqual(associatedData('p', 'a', 'b'));
    // u16be length prefix + label
    const ad = associatedData('item');
    const label = 'banaan/v1/item';
    expect(ad[0]).toBe(0);
    expect(ad[1]).toBe(label.length);
  });
});

describe('aead envelope', () => {
  const ctx = { purpose: 'item', ids: [VAULT, ITEM] };

  it('round-trips and uses version byte 0x01 + 24-byte random nonce', () => {
    const env1 = seal(fixedKey(), utf8('hello'), ctx);
    const env2 = seal(fixedKey(), utf8('hello'), ctx);
    expect(env1[0]).toBe(0x01);
    expect(env1.length).toBe(1 + 24 + 5 + 16);
    expect(env1.subarray(1, 25)).not.toEqual(env2.subarray(1, 25));
    expect(new TextDecoder().decode(open(fixedKey(), env1, ctx))).toBe('hello');
  });

  it('decrypts a golden vector (format stability)', () => {
    const golden = GOLDEN.envelope;
    expect(new TextDecoder().decode(open(fixedKey(), fromB64(golden), ctx))).toBe('banaan');
  });

  it.each([
    ['flipped ciphertext bit', (e: Uint8Array) => (e[30]! ^= 1)],
    ['flipped nonce bit', (e: Uint8Array) => (e[5]! ^= 1)],
    ['flipped tag bit', (e: Uint8Array) => (e[e.length - 1]! ^= 1)],
    ['changed version byte', (e: Uint8Array) => (e[0] = 0x02)],
  ])('rejects %s', (_name, mutate) => {
    const env = seal(fixedKey(), utf8('secret'), ctx);
    mutate(env);
    expect(() => open(fixedKey(), env, ctx)).toThrow(DecryptionError);
  });

  it('rejects truncation, wrong key and wrong context', () => {
    const env = seal(fixedKey(), utf8('secret'), ctx);
    expect(() => open(fixedKey(), env.subarray(0, env.length - 1), ctx)).toThrow(DecryptionError);
    expect(() => open(fixedKey(), env.subarray(0, 10), ctx)).toThrow(DecryptionError);
    const otherKey = fixedKey();
    otherKey[0] = 99;
    expect(() => open(otherKey, env, ctx)).toThrow(DecryptionError);
    expect(() => open(fixedKey(), env, { purpose: 'item', ids: [VAULT, 'other'] })).toThrow(DecryptionError);
    expect(() => open(fixedKey(), env, { purpose: 'vault-meta', ids: [VAULT, ITEM] })).toThrow(DecryptionError);
  });

  it('rejects keys of the wrong length', () => {
    expect(() => seal(new Uint8Array(16), utf8('x'), ctx)).toThrow();
  });
});

describe('subkey derivation', () => {
  it('matches the golden vector and separates domains', () => {
    const ikm = new Uint8Array(64).map((_, i) => i);
    const a = deriveSubkey(ikm, KDF_LABEL.passwordWrap);
    const b = deriveSubkey(ikm, KDF_LABEL.recoveryWrap);
    expect(toB64(a)).toBe(GOLDEN.passwordWrapSubkey);
    expect(a).not.toEqual(b);
    expect(a.length).toBe(32);
  });

  it('rejects short input keys', () => {
    expect(() => deriveSubkey(new Uint8Array(16), KDF_LABEL.passwordWrap)).toThrow();
  });
});

describe('recovery key', () => {
  it('formats with checksum and parses leniently', () => {
    const key = generateRecoveryKey();
    const text = formatRecoveryKey(key);
    expect(text).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(parseRecoveryKey(text)).toEqual(key);
    expect(parseRecoveryKey(text.toLowerCase().replaceAll('-', ' '))).toEqual(key);
  });

  it('detects typos via checksum', () => {
    const text = formatRecoveryKey(generateRecoveryKey());
    const i = 3;
    const swapped = text.slice(0, i) + (text[i] === 'A' ? 'B' : 'A') + text.slice(i + 1);
    expect(() => parseRecoveryKey(swapped)).toThrow(RecoveryKeyFormatError);
    expect(() => parseRecoveryKey(text.slice(0, -1))).toThrow(RecoveryKeyFormatError);
    expect(() => parseRecoveryKey(text + '0')).toThrow(RecoveryKeyFormatError);
    expect(() => parseRecoveryKey('UUUUU')).toThrow(RecoveryKeyFormatError);
  });
});

describe('account key hierarchy', () => {
  it('creates an account that unwraps with password and with recovery key', () => {
    const rk = generateRecoveryKey();
    const { secrets, bundle } = createAccount(USER, exportKey(), rk);
    const viaPassword = unwrapAccountKeyWithPassword(USER, exportKey(), bundle.wrappedAccountKeyPassword);
    const viaRecovery = unwrapAccountKeyWithRecovery(USER, rk, bundle.wrappedAccountKeyRecovery);
    expect(viaPassword).toEqual(secrets.accountKey);
    expect(viaRecovery).toEqual(secrets.accountKey);

    const opened = openAccount(USER, viaPassword, bundle);
    expect(opened.box.privateKey).toEqual(secrets.box.privateKey);
    expect(opened.sign.privateKey).toEqual(secrets.sign.privateKey);
  });

  it('binds wrapped keys to the user id', () => {
    const { bundle } = createAccount(USER, exportKey(), generateRecoveryKey());
    expect(() => unwrapAccountKeyWithPassword(OTHER_USER, exportKey(), bundle.wrappedAccountKeyPassword)).toThrow(
      DecryptionError,
    );
  });

  it('rejects a wrong export key and a wrong recovery key', () => {
    const { bundle } = createAccount(USER, exportKey(), generateRecoveryKey());
    const wrong = toB64(new Uint8Array(64).fill(7));
    expect(() => unwrapAccountKeyWithPassword(USER, wrong, bundle.wrappedAccountKeyPassword)).toThrow(DecryptionError);
    expect(() => unwrapAccountKeyWithRecovery(USER, generateRecoveryKey(), bundle.wrappedAccountKeyRecovery)).toThrow(
      DecryptionError,
    );
  });

  it('detects a substituted public key', () => {
    const { secrets, bundle } = createAccount(USER, exportKey(), generateRecoveryKey());
    const attacker = sodium().crypto_box_keypair();
    expect(() => openAccount(USER, secrets.accountKey, { ...bundle, boxPublicKey: toB64(attacker.publicKey) })).toThrow(
      /do not match/,
    );
  });

  it('re-wraps the account key for a new password', () => {
    const { secrets } = createAccount(USER, exportKey(), generateRecoveryKey());
    const newExport = toB64(new Uint8Array(64).fill(42));
    const wrapped = wrapAccountKeyForPassword(USER, secrets.accountKey, newExport);
    expect(unwrapAccountKeyWithPassword(USER, newExport, wrapped)).toEqual(secrets.accountKey);
  });

  it('derives a recovery auth key distinct from the wrap key', () => {
    const rk = generateRecoveryKey();
    expect(recoveryAuthKey(rk)).not.toBe(toB64(deriveSubkey(rk, KDF_LABEL.recoveryWrap)));
    expect(fromB64(recoveryAuthKey(rk)).length).toBe(32);
  });

  it('wipes secrets', () => {
    const { secrets } = createAccount(USER, exportKey(), generateRecoveryKey());
    wipeAccountSecrets(secrets);
    expect(secrets.accountKey.every((b) => b === 0)).toBe(true);
    expect(secrets.box.privateKey.every((b) => b === 0)).toBe(true);
  });
});

describe('vault keys and records', () => {
  it('wraps vault keys bound to vault and user', () => {
    const ak = fixedKey();
    const vk = newVaultKey();
    const wrapped = wrapVaultKey(ak, VAULT, USER, vk);
    expect(unwrapVaultKey(ak, VAULT, USER, wrapped)).toEqual(vk);
    expect(() => unwrapVaultKey(ak, VAULT, OTHER_USER, wrapped)).toThrow(DecryptionError);
    expect(() => unwrapVaultKey(ak, ITEM, USER, wrapped)).toThrow(DecryptionError);
  });

  it('encrypts items bound to (vault, item) with 256-byte padding', () => {
    const vk = newVaultKey();
    const item = { type: 'login', name: 'Example', password: 'hunter2' };
    const ct = sealItem(vk, VAULT, ITEM, item);
    expect(openItem(vk, VAULT, ITEM, ct)).toEqual(item);
    // version + nonce + 256 padded + tag
    expect(fromB64(ct).length).toBe(1 + 24 + 256 + 16);
    const longer = sealItem(vk, VAULT, ITEM, { ...item, notes: 'x'.repeat(300) });
    expect(fromB64(longer).length).toBe(1 + 24 + 512 + 16);
    expect(() => openItem(vk, VAULT, 'another-item', ct)).toThrow(DecryptionError);
    expect(() => openVaultMeta(vk, VAULT, ct)).toThrow(DecryptionError);
  });

  it('encrypts vault metadata', () => {
    const vk = newVaultKey();
    expect(openVaultMeta(vk, VAULT, sealVaultMeta(vk, VAULT, { name: 'Personal' }))).toEqual({ name: 'Personal' });
  });
});

describe('local unlock and refresh token', () => {
  it('unlocks offline with the password only', () => {
    const ak = fixedKey();
    const rec = createLocalUnlock(USER, DEVICE, 'correct horse battery staple', ak);
    expect(rec.opslimit).toBeGreaterThanOrEqual(3);
    expect(rec.memlimit).toBeGreaterThanOrEqual(64 * 1024 * 1024);
    expect(openLocalUnlock(USER, DEVICE, 'correct horse battery staple', rec)).toEqual(ak);
    expect(() => openLocalUnlock(USER, DEVICE, 'wrong password', rec)).toThrow(DecryptionError);
    expect(() => openLocalUnlock(USER, 'device-2', 'correct horse battery staple', rec)).toThrow(DecryptionError);
  });

  it('refuses weakened stored parameters', () => {
    const rec = createLocalUnlock(USER, DEVICE, 'pw', fixedKey());
    expect(() => openLocalUnlock(USER, DEVICE, 'pw', { ...rec, memlimit: 1024 * 1024 })).toThrow(/minimum/);
    expect(() => openLocalUnlock(USER, DEVICE, 'pw', { ...rec, opslimit: 1 })).toThrow(/minimum/);
  });

  it('seals the refresh token under the account key', () => {
    const ak = fixedKey();
    const sealed = sealRefreshToken(ak, USER, DEVICE, 'bnr_token');
    expect(sealed).not.toContain('bnr_');
    expect(openRefreshToken(ak, USER, DEVICE, sealed)).toBe('bnr_token');
  });
});

// Golden vectors pin the wire format; regenerate only with a deliberate format version bump.
const GOLDEN = {
  envelope: 'AV0JT8ZSm8mKPXlI4Hqg1xvLmMBG5vkoA-kawgJl8Wby7uAV9-HP5qBbqthygz8',
  passwordWrapSubkey: 'S5YWfKPq4qZgVUVxL9zhNnhsbkOOnw1F2rOvxrZydXM',
};
