import { z } from 'zod';
import { ERROR_CODES, MAX_BATCH, MAX_RECORD_CHARS } from './constants';

export * from './constants';

/**
 * Banaan HTTP API contract, shared by client and server. See docs/architecture/api.md.
 * Every request body is validated with these schemas on the server; size limits are part of
 * the contract (SECURITY.md §6).
 */


// --- primitives ----------------------------------------------------------------------------

const B64URL = /^[A-Za-z0-9_-]+$/;
export const b64 = (max: number) => z.string().min(1).max(max).regex(B64URL, 'base64url');

export const Id = z.uuid({ version: 'v4' });
export const Username = z
  .string()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9._-]+$/, 'lower-case letters, digits, dot, dash, underscore');

/** OPAQUE protocol messages (base64url, a few hundred bytes). */
const OpaqueMessage = b64(2048);
/** base64url of exactly n bytes (no padding). */
export const b64Bytes = (n: number) => z.string().length(Math.ceil((n * 4) / 3)).regex(B64URL, 'base64url');
/** Envelope (1 version + 24 nonce + 16 tag) around a 32-byte key, or a 64-byte Ed25519 secret key. */
const WrappedKey = b64Bytes(1 + 24 + 32 + 16);
const WrappedSignKey = b64Bytes(1 + 24 + 64 + 16);
const PublicKey = b64Bytes(32);
const Signature = b64Bytes(64);
const AuthKey = b64Bytes(32);
const Ciphertext = b64(MAX_RECORD_CHARS);
export const KsfId = z.literal('argon2id-m65536-t3-p4');
export type KsfId = z.infer<typeof KsfId>;
export const DeviceName = z.string().trim().min(1).max(64);

// --- shared shapes -------------------------------------------------------------------------

export const AccountKeyBundle = z.object({
  wrappedAccountKeyPassword: WrappedKey,
  wrappedAccountKeyRecovery: WrappedKey,
  boxPublicKey: PublicKey,
  signPublicKey: PublicKey,
  boxPublicKeySignature: Signature,
  wrappedBoxPrivateKey: WrappedKey,
  wrappedSignPrivateKey: WrappedSignKey,
});
export type AccountKeyBundle = z.infer<typeof AccountKeyBundle>;

export const Account = z.object({
  userId: Id,
  username: Username,
  isAdmin: z.boolean(),
  ksf: KsfId,
  /** Increments on every password change/recovery; devices with an older epoch must log in again. */
  passwordEpoch: z.number().int().nonnegative(),
  keys: AccountKeyBundle,
});
export type Account = z.infer<typeof Account>;

export const Tokens = z.object({
  sessionId: Id,
  accessToken: z.string().regex(/^bna_[A-Za-z0-9_-]{43}$/),
  accessExpiresAt: z.number().int(),
  refreshToken: z.string().regex(/^bnr_[A-Za-z0-9_-]{43}$/),
  refreshExpiresAt: z.number().int(),
});
export type Tokens = z.infer<typeof Tokens>;

export const NewVault = z.object({
  id: Id,
  wrappedVaultKey: WrappedKey,
  encryptedMeta: Ciphertext,
});
export type NewVault = z.infer<typeof NewVault>;

export const Role = z.enum(['owner', 'write', 'read']);
export type Role = z.infer<typeof Role>;

export const Vault = z.object({
  id: Id,
  role: Role,
  revision: z.number().int().nonnegative(),
  wrappedVaultKey: WrappedKey,
  encryptedMeta: Ciphertext,
  updatedAt: z.number().int(),
});
export type Vault = z.infer<typeof Vault>;

export const ItemRecord = z.object({
  id: Id,
  revision: z.number().int().positive(),
  /** null when deleted (tombstone). */
  ciphertext: Ciphertext.nullable(),
  updatedAt: z.number().int(),
});
export type ItemRecord = z.infer<typeof ItemRecord>;

// --- instance ------------------------------------------------------------------------------

export const InstanceInfo = z.object({
  protocol: z.literal(1),
  /** "bootstrap" until the first (admin) account exists, then "invite". */
  registration: z.enum(['bootstrap', 'invite']),
});
export type InstanceInfo = z.infer<typeof InstanceInfo>;

// --- registration --------------------------------------------------------------------------

export const RegistrationCredential = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('bootstrap'), token: z.string().min(16).max(128) }),
  z.object({ kind: z.literal('invite'), code: z.string().min(16).max(64) }),
]);
export type RegistrationCredential = z.infer<typeof RegistrationCredential>;

export const RegisterStartRequest = z.object({
  username: Username,
  credential: RegistrationCredential,
  registrationRequest: OpaqueMessage,
});
export const RegisterStartResponse = z.object({ registrationResponse: OpaqueMessage, ksf: KsfId });

export const RegisterFinishRequest = z.object({
  username: Username,
  userId: Id,
  credential: RegistrationCredential,
  registrationRecord: OpaqueMessage,
  ksf: KsfId,
  keys: AccountKeyBundle,
  recoveryAuthKey: AuthKey,
  personalVault: NewVault,
  deviceName: DeviceName,
});
export type RegisterFinishRequest = z.infer<typeof RegisterFinishRequest>;

export const SessionResponse = z.object({ tokens: Tokens, account: Account });
export type SessionResponse = z.infer<typeof SessionResponse>;

// --- login ---------------------------------------------------------------------------------

export const LoginStartRequest = z.object({ username: Username, startLoginRequest: OpaqueMessage });
export const LoginStartResponse = z.object({ loginId: Id, loginResponse: OpaqueMessage, ksf: KsfId });
export const LoginFinishRequest = z.object({
  loginId: Id,
  finishLoginRequest: OpaqueMessage,
  deviceName: DeviceName,
});

export const RefreshRequest = z.object({ refreshToken: Tokens.shape.refreshToken });

// --- recovery ------------------------------------------------------------------------------

export const RecoveryStartRequest = z.object({
  username: Username,
  recoveryAuthKey: AuthKey,
  registrationRequest: OpaqueMessage,
});
export const RecoveryStartResponse = z.object({
  userId: Id,
  wrappedAccountKeyRecovery: WrappedKey,
  keys: AccountKeyBundle,
  registrationResponse: OpaqueMessage,
  ksf: KsfId,
  /** Single-use challenge (5 min) that recovery/finish must sign with the account signing key. */
  challengeId: Id,
  challenge: b64Bytes(32),
});
export const RecoveryFinishRequest = z.object({
  username: Username,
  recoveryAuthKey: AuthKey,
  registrationRecord: OpaqueMessage,
  ksf: KsfId,
  wrappedAccountKeyPassword: WrappedKey,
  /** The recovery key is rotated on use. */
  newWrappedAccountKeyRecovery: WrappedKey,
  newRecoveryAuthKey: AuthKey,
  deviceName: DeviceName,
  challengeId: Id,
  /** Ed25519 signature (account signing key) over recoveryFinishMessage(...). */
  signature: Signature,
});

// --- sessions ------------------------------------------------------------------------------

export const SessionInfo = z.object({
  id: Id,
  deviceName: DeviceName,
  createdAt: z.number().int(),
  lastUsedAt: z.number().int(),
  current: z.boolean(),
});
export const SessionList = z.object({ sessions: z.array(SessionInfo) });

// --- invites -------------------------------------------------------------------------------

export const CreateInviteRequest = z.object({ expiresInDays: z.number().int().min(1).max(30).default(7) });
export const CreatedInvite = z.object({ id: Id, code: z.string(), expiresAt: z.number().int() });
export const InviteInfo = z.object({
  id: Id,
  createdAt: z.number().int(),
  expiresAt: z.number().int(),
  used: z.boolean(),
});
export const InviteList = z.object({ invites: z.array(InviteInfo) });

// --- vaults & items ------------------------------------------------------------------------

export const VaultList = z.object({ vaults: z.array(Vault) });

export const ItemsResponse = z.object({
  /** Pass as `since` for the next page; equals the vault revision when hasMore is false. */
  revision: z.number().int().nonnegative(),
  items: z.array(ItemRecord),
  hasMore: z.boolean(),
});
export type ItemsResponse = z.infer<typeof ItemsResponse>;

export const PutItemRequest = z.object({
  ciphertext: Ciphertext,
  /** 0 to create; otherwise the revision this edit is based on (optimistic concurrency). */
  baseRevision: z.number().int().nonnegative(),
});
export const DeleteItemRequest = z.object({ baseRevision: z.number().int().positive() });
export const WriteItemResponse = z.object({ revision: z.number().int().positive() });

export const BatchCreateRequest = z.object({
  items: z
    .array(z.object({ id: Id, ciphertext: Ciphertext }))
    .min(1)
    .max(MAX_BATCH),
});
export const BatchCreateResponse = z.object({ revision: z.number().int().positive() });

// --- errors --------------------------------------------------------------------------------

export const ErrorCode = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCode>;
export const ErrorResponse = z.object({ error: ErrorCode });
