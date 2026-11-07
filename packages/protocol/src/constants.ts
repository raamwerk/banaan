/**
 * Zod-free protocol constants, safe to import on the client's UI thread without pulling in
 * the schema library. The schemas in index.ts reference these values.
 */
export const API_PREFIX = '/api';
export const PROTOCOL_VERSION = 1;
/** D1 free plan allows 50 queries per Worker invocation (auth + membership + bump + items). */
export const MAX_BATCH = 40;
/** Total request size cap for a batch, to stay within the free-plan CPU budget. */
export const MAX_BATCH_BYTES = 1024 * 1024;
export const ITEMS_PAGE = 500;
/** Item / metadata ciphertext ≤ 64 KiB → 87,382 base64url characters. */
export const MAX_RECORD_CHARS = 87_382;

export const ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'rate_limited',
  'registration_failed',
  'login_failed',
  'recovery_failed',
  'payload_too_large',
  'server_error',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * Message signed with the account's Ed25519 key to authorise recovery/finish (crypto audit #2, L3):
 * proves the caller unwrapped the Account Key, not merely that it holds the recovery auth key.
 * Fields are newline-joined; none of them can contain a newline (ids, base64url values).
 */
export function recoveryFinishMessage(f: {
  userId: string;
  challengeId: string;
  challenge: string;
  registrationRecord: string;
  wrappedAccountKeyPassword: string;
  newWrappedAccountKeyRecovery: string;
  newRecoveryAuthKey: string;
}): string {
  return [
    'banaan/v1/recovery-finish',
    f.userId,
    f.challengeId,
    f.challenge,
    f.registrationRecord,
    f.wrappedAccountKeyPassword,
    f.newWrappedAccountKeyRecovery,
    f.newRecoveryAuthKey,
  ].join('\n');
}
