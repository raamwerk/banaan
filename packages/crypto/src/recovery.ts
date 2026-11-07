import { concat } from './encoding';
import { sodium } from './sodium';

/**
 * Recovery key (SECURITY.md §4.4): 32 random bytes + 2-byte BLAKE2b checksum,
 * Crockford base32, grouped by 5 for legibility.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const KEY_BYTES = 32;
const CHECK_BYTES = 2;
const CHECKSUM_LABEL = new TextEncoder().encode('banaan/v1/recovery-checksum');

export class RecoveryKeyFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecoveryKeyFormatError';
  }
}

function checksum(key: Uint8Array): Uint8Array {
  return sodium().crypto_generichash(CHECK_BYTES, key, CHECKSUM_LABEL);
}

function base32Encode(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(buffer >> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string, expectedBytes: number): Uint8Array {
  const out = new Uint8Array(expectedBytes);
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (const ch of text) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new RecoveryKeyFormatError('invalid character');
    buffer = (buffer << 5) | v;
    bits += 5;
    if (bits >= 8) {
      if (o >= expectedBytes) throw new RecoveryKeyFormatError('too long');
      out[o++] = (buffer >> (bits - 8)) & 0xff;
      bits -= 8;
    }
    buffer &= (1 << bits) - 1;
  }
  if (o !== expectedBytes || buffer !== 0) throw new RecoveryKeyFormatError('wrong length');
  return out;
}

export function generateRecoveryKey(): Uint8Array {
  return sodium().randombytes_buf(KEY_BYTES);
}

export function formatRecoveryKey(key: Uint8Array): string {
  if (key.length !== KEY_BYTES) throw new Error('invalid recovery key');
  const text = base32Encode(concat(key, checksum(key)));
  return text.match(/.{1,5}/g)!.join('-');
}

/** Accepts lower case, spaces/dashes, and Crockford's ambiguous letters (I/L→1, O→0). */
export function parseRecoveryKey(input: string): Uint8Array {
  const normalized = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  const raw = base32Decode(normalized, KEY_BYTES + CHECK_BYTES);
  const key = raw.slice(0, KEY_BYTES);
  if (!sodium().memcmp(checksum(key), raw.subarray(KEY_BYTES))) {
    throw new RecoveryKeyFormatError('checksum mismatch');
  }
  return key;
}
