import { beforeAll, describe, expect, it } from 'vitest';
import { DecryptionError } from './aead';
import { associatedData, toB64 } from './encoding';
import { generatePassphrase } from './generator';
import { deriveLocalWrapKey } from './kdf';
import {
  createAccount,
  createLocalUnlock,
  openAccount,
  openLocalUnlock,
  openRefreshToken,
  sealRefreshToken,
  unwrapAccountKeyWithRecovery,
} from './keys';
import { formatRecoveryKey, parseRecoveryKey, RecoveryKeyFormatError } from './recovery';
import { sodium, sodiumReady } from './sodium';
import { base32Decode, parseTotp, TotpFormatError } from './totp';

/** Regression tests for the milestone-2 crypto audit (see SECURITY.md §11). */

const USER = '3f0e8a52-1d7b-4c1e-9a7f-6b1f2b1b0c11';
const OTHER = '0b6a9b0e-7c3e-4f57-8d58-2c1b4e9d0a22';
const exportKey = () => toB64(new Uint8Array(64).map((_, i) => 255 - i));

// Golden vectors pin formats; regenerate only with a deliberate, documented format change.
const GOLDEN_RECOVERY = '000G4-0R40M-30E20-9185G-R38E1-W8124-GK2GA-HC5RR-34D1P-70X3R-FQD58';
const GOLDEN_ARGON = 'Ca2L9Gjz1fN2Xovud-Zz-996ylkJ2kzF7GTzjjbsu4I';

beforeAll(async () => {
  await sodiumReady();
});

describe('audit M1: full public-key substitution', () => {
  it('rejects a bundle whose keys, signature and signing key were all replaced', () => {
    const s = sodium();
    const { secrets, bundle } = createAccount(USER, exportKey(), new Uint8Array(32).fill(1));
    const box = s.crypto_box_keypair();
    const sign = s.crypto_sign_keypair();
    const msg = new Uint8Array([...associatedData('box-public-key', USER), ...box.publicKey]);
    const forged = {
      ...bundle,
      boxPublicKey: toB64(box.publicKey),
      signPublicKey: toB64(sign.publicKey),
      boxPublicKeySignature: toB64(s.crypto_sign_detached(msg, sign.privateKey)),
    };
    expect(() => openAccount(USER, secrets.accountKey, forged)).toThrow(/do not match/);
    expect(() => openAccount(USER, secrets.accountKey, { ...bundle, signPublicKey: toB64(sign.publicKey) })).toThrow();
  });
});

describe('golden vectors', () => {
  it('pins the recovery key text format', () => {
    const key = new Uint8Array(32).map((_, i) => i);
    const text = formatRecoveryKey(key);
    expect(text).toBe(GOLDEN_RECOVERY);
    expect(parseRecoveryKey(text)).toEqual(key);
  });

  it('pins the associated-data byte layout', () => {
    expect([...associatedData('x', 'ab')]).toEqual([0, 11, ...new TextEncoder().encode('banaan/v1/x'), 0, 2, 97, 98]);
  });

  it('pins Argon2id local wrap derivation', () => {
    const k = deriveLocalWrapKey('password', {
      alg: 'argon2id13',
      opslimit: 3,
      memlimit: 64 * 1024 * 1024,
      salt: new Uint8Array(16).fill(7),
    });
    expect(toB64(k)).toBe(GOLDEN_ARGON);
  });
});

describe('recovery key edge cases', () => {
  it('rejects non-zero trailing padding bits', () => {
    const text = formatRecoveryKey(new Uint8Array(32).fill(9)).replaceAll('-', '');
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const last = text.at(-1)!;
    const bumped = alphabet[(alphabet.indexOf(last) + 1) % 32]!;
    expect(() => parseRecoveryKey(text.slice(0, -1) + bumped)).toThrow(RecoveryKeyFormatError);
  });

  it('binds the recovery wrap to the user id', () => {
    const rk = new Uint8Array(32).fill(3);
    const { bundle } = createAccount(USER, exportKey(), rk);
    expect(() => unwrapAccountKeyWithRecovery(OTHER, rk, bundle.wrappedAccountKeyRecovery)).toThrow(DecryptionError);
  });
});

describe('local unlock & refresh token binding', () => {
  const ak = new Uint8Array(32).fill(5);

  it('treats NFKC-equivalent passwords as equal and binds the user', () => {
    const rec = createLocalUnlock(USER, 'd1', 'ﬁne ①', ak); // "ﬁne ①"
    expect(openLocalUnlock(USER, 'd1', 'fine 1', rec)).toEqual(ak);
    expect(() => openLocalUnlock(OTHER, 'd1', 'fine 1', rec)).toThrow(DecryptionError);
  });

  it('caps and type-checks stored parameters', () => {
    const rec = createLocalUnlock(USER, 'd1', 'pw', ak);
    expect(() => openLocalUnlock(USER, 'd1', 'pw', { ...rec, memlimit: 4 * 1024 * 1024 * 1024 })).toThrow(/maximum/);
    expect(() => openLocalUnlock(USER, 'd1', 'pw', { ...rec, opslimit: 1e6 })).toThrow(/maximum/);
    expect(() => openLocalUnlock(USER, 'd1', 'pw', { ...rec, opslimit: Number.NaN })).toThrow(/invalid/);
    expect(() => openLocalUnlock(USER, 'd1', 'pw', { ...rec, opslimit: '3' as unknown as number })).toThrow(/invalid/);
  });

  it('binds the refresh token to user and device', () => {
    const sealed = sealRefreshToken(ak, USER, 'd1', 'bnr_x');
    expect(() => openRefreshToken(ak, OTHER, 'd1', sealed)).toThrow(DecryptionError);
    expect(() => openRefreshToken(ak, USER, 'd2', sealed)).toThrow(DecryptionError);
  });
});

describe('TOTP edge cases', () => {
  it('rejects empty, too short and too long secrets', () => {
    expect(() => parseTotp('A')).toThrow(TotpFormatError);
    expect(() => parseTotp('otpauth://totp/x?secret=A')).toThrow(TotpFormatError);
    expect(() => base32Decode('A'.repeat(206))).toThrow(TotpFormatError);
  });

  it('rejects malformed label encoding with a format error', () => {
    expect(() => parseTotp('otpauth://totp/%E0%A4%A?secret=GEZDGNBVGY3TQOJQ')).toThrow(TotpFormatError);
  });

  it('handles labels without issuer', () => {
    const p = parseTotp('otpauth://totp/alice?secret=GEZDGNBVGY3TQOJQ');
    expect(p.account).toBe('alice');
    expect(p.issuer).toBeUndefined();
  });
});

describe('passphrase limits', () => {
  const words = Array.from({ length: 2048 }, (_, i) => `w${i}`);
  it('requires ≥ 64 bits, a separator and a de-duplicated list', () => {
    const base = { capitalize: false, includeNumber: false };
    expect(() => generatePassphrase(words, { ...base, words: 5, separator: '-' })).toThrow(/weak/);
    expect(() => generatePassphrase(words, { ...base, words: 6, separator: '' })).toThrow(/separator/);
    const dupes = [...Array<string>(2000).fill('same'), ...words.slice(0, 100)];
    expect(() => generatePassphrase(dupes, { ...base, words: 8, separator: '-' })).toThrow(/small/);
  });
});
