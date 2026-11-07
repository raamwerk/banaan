import { beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_PASSWORD_OPTIONS,
  generatePassphrase,
  generatePassword,
  passwordEntropyBits,
} from './generator';
import { sodiumReady } from './sodium';
import { base32Decode, parseTotp, totpCode, totpRemaining, TotpFormatError } from './totp';

beforeAll(async () => {
  await sodiumReady();
});

describe('password generator', () => {
  it('honours length and includes every selected set', () => {
    for (let i = 0; i < 200; i++) {
      const pw = generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length: 12 });
      expect(pw).toHaveLength(12);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/[0-9]/);
      expect(pw).toMatch(/[^A-Za-z0-9]/);
    }
  });

  it('respects disabled sets and ambiguity filter', () => {
    const opts = { ...DEFAULT_PASSWORD_OPTIONS, symbols: false, uppercase: false, avoidAmbiguous: true, length: 64 };
    for (let i = 0; i < 50; i++) expect(generatePassword(opts)).toMatch(/^[a-km-z2-9]+$/);
  });

  it('rejects invalid options', () => {
    expect(() => generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length: 4 })).toThrow();
    expect(() => generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length: 1000 })).toThrow();
    expect(() =>
      generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, lowercase: false, uppercase: false, digits: false, symbols: false }),
    ).toThrow();
  });

  it('is roughly uniform (chi-square sanity check)', () => {
    const opts = { ...DEFAULT_PASSWORD_OPTIONS, uppercase: false, symbols: false, digits: true, lowercase: false, length: 128 };
    const counts = new Map<string, number>();
    for (let i = 0; i < 200; i++) for (const c of generatePassword(opts)) counts.set(c, (counts.get(c) ?? 0) + 1);
    const n = 200 * 128;
    const expected = n / 10;
    const chi = [...counts.values()].reduce((s, o) => s + (o - expected) ** 2 / expected, 0);
    expect(counts.size).toBe(10);
    expect(chi).toBeLessThan(40); // df=9, p≈1e-5
  });

  it('estimates entropy', () => {
    expect(passwordEntropyBits(DEFAULT_PASSWORD_OPTIONS)).toBeGreaterThan(120);
  });

  it('generates passphrases', () => {
    const words = Array.from({ length: 2048 }, (_, i) => `w${i}`);
    const p = generatePassphrase(words, { words: 6, separator: '-', capitalize: true, includeNumber: true });
    expect(p.split('-')).toHaveLength(6);
    expect(p).toMatch(/\d/);
    expect(() => generatePassphrase(words.slice(0, 10), { words: 6, separator: '-', capitalize: false, includeNumber: false })).toThrow();
  });
});

describe('TOTP (RFC 6238 test vectors)', () => {
  const ascii = (s: string) => new TextEncoder().encode(s);
  const sha1 = ascii('12345678901234567890');
  const sha256 = ascii('12345678901234567890123456789012');
  const sha512 = ascii('1234567890123456789012345678901234567890123456789012345678901234');

  it.each([
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    [20000000000, '65353130', '77737706', '47863826'],
  ])('t=%i', async (t, e1, e256, e512) => {
    const ms = t * 1000;
    expect(await totpCode({ secret: sha1, algorithm: 'SHA-1', digits: 8, period: 30 }, ms)).toBe(e1);
    expect(await totpCode({ secret: sha256, algorithm: 'SHA-256', digits: 8, period: 30 }, ms)).toBe(e256);
    expect(await totpCode({ secret: sha512, algorithm: 'SHA-512', digits: 8, period: 30 }, ms)).toBe(e512);
  });

  it('parses otpauth URIs', () => {
    const p = parseTotp('otpauth://totp/ACME%20Co:john@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ACME%20Co&algorithm=SHA256&digits=8&period=60');
    expect(p.issuer).toBe('ACME Co');
    expect(p.account).toBe('john@example.com');
    expect(p.algorithm).toBe('SHA-256');
    expect(p.digits).toBe(8);
    expect(p.period).toBe(60);
    expect(new TextDecoder().decode(p.secret)).toBe('12345678901234567890');
  });

  it('accepts bare base32 secrets with spaces and lower case', () => {
    expect(parseTotp('gezd gnbv gy3t qojq gezd gnbv gy3t qojq').digits).toBe(6);
  });

  it('rejects malformed input', () => {
    expect(() => base32Decode('!!!')).toThrow(TotpFormatError);
    expect(() => parseTotp('otpauth://hotp/x?secret=GEZDGNBV')).toThrow(TotpFormatError);
    expect(() => parseTotp('otpauth://totp/x?secret=GEZDGNBV&digits=12')).toThrow(TotpFormatError);
    expect(() => parseTotp('otpauth://totp/x?secret=GEZDGNBV&algorithm=MD5')).toThrow(TotpFormatError);
    expect(() => parseTotp('otpauth://totp/x')).toThrow(TotpFormatError);
  });

  it('computes remaining seconds', () => {
    expect(totpRemaining({ period: 30 }, 59_000)).toBe(1);
    expect(totpRemaining({ period: 30 }, 60_000)).toBe(30);
  });
});
