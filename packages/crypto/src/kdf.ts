import { utf8 } from './encoding';
import { sodium } from './sodium';

/** Domain-separation labels for keyed-BLAKE2b subkey derivation (SECURITY.md §4.2). */
export const KDF_LABEL = {
  passwordWrap: 'banaan/v1/kdf/password-wrap',
  recoveryWrap: 'banaan/v1/kdf/recovery-wrap',
  recoveryAuth: 'banaan/v1/kdf/recovery-auth',
} as const;
export type KdfLabel = (typeof KDF_LABEL)[keyof typeof KDF_LABEL];

/** subkey = BLAKE2b-256(key = ikm, message = label). ikm must be 32..64 bytes. */
export function deriveSubkey(ikm: Uint8Array, label: KdfLabel): Uint8Array {
  if (ikm.length < 32 || ikm.length > 64) throw new Error('invalid input key length');
  return sodium().crypto_generichash(32, utf8(label), ikm);
}

/**
 * OPAQUE key-stretching parameters (SECURITY.md §3). Memory is in KiB.
 * The id is stored per user so parameters can be raised later.
 */
export const OPAQUE_KSF = {
  id: 'argon2id-m65536-t3-p4',
  config: { 'argon2id-custom': { iterations: 3, memory: 65536, parallelism: 4 } },
} as const;
export type OpaqueKsfId = typeof OPAQUE_KSF.id;

/** Local-unlock Argon2id parameters (SECURITY.md §4.5). */
export interface LocalKdfParams {
  alg: 'argon2id13';
  opslimit: number;
  memlimit: number;
  salt: Uint8Array;
}

export const LOCAL_KDF_DEFAULT = { opslimit: 3, memlimit: 64 * 1024 * 1024 } as const;
/**
 * Bounds accepted when reading stored params: the minimum stops a tampered store from weakening
 * them; the maximum stops it from hanging/crashing the worker on every unlock (audit L3).
 */
const LOCAL_KDF_MIN = { opslimit: 3, memlimit: 64 * 1024 * 1024 } as const;
const LOCAL_KDF_MAX = { opslimit: 16, memlimit: 1024 * 1024 * 1024 } as const;

export function newLocalKdfParams(): LocalKdfParams {
  const s = sodium();
  return {
    alg: 'argon2id13',
    ...LOCAL_KDF_DEFAULT,
    salt: s.randombytes_buf(s.crypto_pwhash_SALTBYTES),
  };
}

export function deriveLocalWrapKey(password: string, params: LocalKdfParams): Uint8Array {
  if (params.alg !== 'argon2id13') throw new Error('unsupported local kdf');
  if (!Number.isSafeInteger(params.opslimit) || !Number.isSafeInteger(params.memlimit)) {
    throw new Error('invalid local kdf parameters');
  }
  if (params.opslimit < LOCAL_KDF_MIN.opslimit || params.memlimit < LOCAL_KDF_MIN.memlimit) {
    throw new Error('local kdf parameters below minimum');
  }
  if (params.opslimit > LOCAL_KDF_MAX.opslimit || params.memlimit > LOCAL_KDF_MAX.memlimit) {
    throw new Error('local kdf parameters above maximum');
  }
  const s = sodium();
  if (params.salt.length !== s.crypto_pwhash_SALTBYTES) throw new Error('invalid salt');
  return s.crypto_pwhash(
    32,
    utf8(password.normalize('NFKC')),
    params.salt,
    params.opslimit,
    params.memlimit,
    s.crypto_pwhash_ALG_ARGON2ID13,
  );
}
