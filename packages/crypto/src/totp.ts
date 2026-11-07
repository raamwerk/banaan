/**
 * TOTP (RFC 6238) code generation for items, using WebCrypto HMAC (SECURITY.md §2).
 * Accepts raw base32 secrets or otpauth://totp URIs.
 */
export type TotpAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512';

export interface TotpParams {
  secret: Uint8Array;
  algorithm: TotpAlgorithm;
  digits: number;
  period: number;
  issuer?: string;
  account?: string;
}

export class TotpFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TotpFormatError';
  }
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32 (case-insensitive, spaces and padding ignored). */
export function base32Decode(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '');
  // ≥ 1 byte (2 chars) and ≤ 128 bytes (205 chars); checked before decoding (audit L2).
  if (clean.length < 2) throw new TotpFormatError('secret too short');
  if (clean.length > 205) throw new TotpFormatError('secret too long');
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new TotpFormatError('invalid base32 secret');
    buffer = ((buffer << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((buffer >> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  if (out.length === 0) throw new TotpFormatError('secret too short');
  return new Uint8Array(out);
}

function parseAlgorithm(value: string | null): TotpAlgorithm {
  switch ((value ?? 'SHA1').toUpperCase().replace('-', '')) {
    case 'SHA1':
      return 'SHA-1';
    case 'SHA256':
      return 'SHA-256';
    case 'SHA512':
      return 'SHA-512';
    default:
      throw new TotpFormatError('unsupported algorithm');
  }
}

function parseIntParam(value: string | null, fallback: number, allowed: (n: number) => boolean): number {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw new TotpFormatError('invalid parameter');
  const n = Number(value);
  if (!allowed(n)) throw new TotpFormatError('invalid parameter');
  return n;
}

export function parseTotp(input: string): TotpParams {
  const text = input.trim();
  if (!/^otpauth:/i.test(text)) {
    return { secret: base32Decode(text), algorithm: 'SHA-1', digits: 6, period: 30 };
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new TotpFormatError('invalid otpauth URI');
  }
  if (url.host.toLowerCase() !== 'totp') throw new TotpFormatError('only TOTP is supported');
  const secret = url.searchParams.get('secret');
  if (!secret) throw new TotpFormatError('missing secret');
  let label: string;
  try {
    label = decodeURIComponent(url.pathname.replace(/^\//, ''));
  } catch {
    throw new TotpFormatError('invalid label encoding');
  }
  const [labelIssuer, account] = label.includes(':') ? label.split(/:(.*)/s, 2) : [undefined, label];
  const issuer = url.searchParams.get('issuer') ?? labelIssuer;
  return {
    secret: base32Decode(secret),
    algorithm: parseAlgorithm(url.searchParams.get('algorithm')),
    digits: parseIntParam(url.searchParams.get('digits'), 6, (n) => n >= 6 && n <= 8),
    period: parseIntParam(url.searchParams.get('period'), 30, (n) => n >= 10 && n <= 300),
    ...(issuer ? { issuer } : {}),
    ...(account ? { account: account.trim() } : {}),
  };
}

export async function totpCode(params: TotpParams, timeMs: number = Date.now()): Promise<string> {
  const counter = Math.floor(timeMs / 1000 / params.period);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setBigUint64(0, BigInt(counter));
  const key = await crypto.subtle.importKey(
    'raw',
    params.secret as BufferSource,
    { name: 'HMAC', hash: params.algorithm },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const offset = mac[mac.length - 1]! & 0x0f;
  const bin =
    ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return (bin % 10 ** params.digits).toString().padStart(params.digits, '0');
}

/** Seconds remaining in the current TOTP period. */
export function totpRemaining(params: Pick<TotpParams, 'period'>, timeMs: number = Date.now()): number {
  return params.period - (Math.floor(timeMs / 1000) % params.period);
}
