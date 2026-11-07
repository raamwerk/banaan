import { open, seal } from './aead';
import { fromB64, fromUtf8, toB64, utf8 } from './encoding';
import { sodium } from './sodium';

/** Plaintexts are padded to multiples of this many bytes (SECURITY.md §4.3). */
export const PAD_BLOCK = 256;

function sealJson(key: Uint8Array, value: unknown, purpose: string, ids: string[]): string {
  const s = sodium();
  const padded = s.pad(utf8(JSON.stringify(value)), PAD_BLOCK);
  try {
    return toB64(seal(key, padded, { purpose, ids }));
  } finally {
    s.memzero(padded);
  }
}

function openJson(key: Uint8Array, envelopeB64: string, purpose: string, ids: string[]): unknown {
  const s = sodium();
  const padded = open(key, fromB64(envelopeB64), { purpose, ids });
  try {
    return JSON.parse(fromUtf8(s.unpad(padded, PAD_BLOCK)));
  } finally {
    s.memzero(padded);
  }
}

/** Item content, encrypted under the vault key and bound to (vaultId, itemId). */
export function sealItem(vaultKey: Uint8Array, vaultId: string, itemId: string, value: unknown): string {
  return sealJson(vaultKey, value, 'item', [vaultId, itemId]);
}

export function openItem(vaultKey: Uint8Array, vaultId: string, itemId: string, ciphertext: string): unknown {
  return openJson(vaultKey, ciphertext, 'item', [vaultId, itemId]);
}

/** Vault metadata (name, icon…), encrypted under the vault key and bound to vaultId. */
export function sealVaultMeta(vaultKey: Uint8Array, vaultId: string, value: unknown): string {
  return sealJson(vaultKey, value, 'vault-meta', [vaultId]);
}

export function openVaultMeta(vaultKey: Uint8Array, vaultId: string, ciphertext: string): unknown {
  return openJson(vaultKey, ciphertext, 'vault-meta', [vaultId]);
}
