import { z } from 'zod';

/**
 * Item schemas (zod). Imported ONLY by the crypto worker (vault-engine.ts) so the schema library
 * stays out of the UI bundle; the UI uses the types re-exported from model.ts.
 *
 * Plaintext item model. Lives only on the client (encrypted before upload). Decrypted items are
 * validated with these schemas because shared vaults will contain data written by other users.
 */
const Text = (max: number) => z.string().max(max);

const Base = z.object({
  name: Text(256),
  notes: Text(32_768).default(''),
  favorite: z.boolean().default(false),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});

export const LoginItem = Base.extend({
  type: z.literal('login'),
  username: Text(512).default(''),
  password: Text(4096).default(''),
  urls: z.array(Text(2048)).max(20).default([]),
  /** otpauth:// URI or base32 secret; empty when unused. */
  totp: Text(2048).default(''),
});

export const NoteItem = Base.extend({ type: z.literal('note') });

export const Item = z.discriminatedUnion('type', [LoginItem, NoteItem]);
export type Item = z.infer<typeof Item>;
export type LoginItem = z.infer<typeof LoginItem>;
export type NoteItem = z.infer<typeof NoteItem>;
export type ItemType = Item['type'];

export const VaultMeta = z.object({ name: Text(128) });
export type VaultMeta = z.infer<typeof VaultMeta>;

