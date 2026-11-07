import { associatedData, concat } from './encoding';
import { sodium } from './sodium';

/** Envelope format version (SECURITY.md §4.1). */
export const ENVELOPE_V1 = 0x01;
export const KEY_BYTES = 32;
const NONCE_BYTES = 24;
const TAG_BYTES = 16;

export class DecryptionError extends Error {
  constructor() {
    super('decryption failed');
    this.name = 'DecryptionError';
  }
}

export interface Context {
  /** Purpose label, e.g. "item" or "vault-key". */
  purpose: string;
  /** Identifiers bound into the associated data, e.g. [vaultId, itemId]. */
  ids: string[];
}

function adFor(ctx: Context): Uint8Array {
  // The version byte is bound into AD so the envelope cannot be downgraded.
  return concat(new Uint8Array([ENVELOPE_V1]), associatedData(ctx.purpose, ...ctx.ids));
}

function assertKey(key: Uint8Array): void {
  if (key.length !== KEY_BYTES) throw new Error('invalid key length');
}

/** XChaCha20-Poly1305-IETF with a fresh random 192-bit nonce: version ‖ nonce ‖ ct‖tag. */
export function seal(key: Uint8Array, plaintext: Uint8Array, ctx: Context): Uint8Array {
  assertKey(key);
  const s = sodium();
  const nonce = s.randombytes_buf(NONCE_BYTES);
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(plaintext, adFor(ctx), null, nonce, key);
  return concat(new Uint8Array([ENVELOPE_V1]), nonce, ct);
}

export function open(key: Uint8Array, envelope: Uint8Array, ctx: Context): Uint8Array {
  assertKey(key);
  if (envelope.length < 1 + NONCE_BYTES + TAG_BYTES || envelope[0] !== ENVELOPE_V1) {
    throw new DecryptionError();
  }
  const nonce = envelope.subarray(1, 1 + NONCE_BYTES);
  const ct = envelope.subarray(1 + NONCE_BYTES);
  try {
    return sodium().crypto_aead_xchacha20poly1305_ietf_decrypt(null, ct, adFor(ctx), nonce, key);
  } catch {
    throw new DecryptionError();
  }
}

export function randomKey(): Uint8Array {
  return sodium().randombytes_buf(KEY_BYTES);
}

export function wipe(...buffers: (Uint8Array | undefined | null)[]): void {
  const s = sodium();
  for (const b of buffers) if (b) s.memzero(b);
}
