import { recoveryFinishMessage } from '@banaan/protocol/constants';
import {
  type Account,
  AccountKeyBundle,
  KsfId,
  LoginFinishRequest,
  LoginStartRequest,
  RecoveryFinishRequest,
  RecoveryStartRequest,
  RefreshRequest,
  RegisterFinishRequest,
  RegisterStartRequest,
  type RegistrationCredential,
} from '@banaan/protocol';
import { Hono } from 'hono';
import type { AppEnv, Env } from '../env';
import { randomToken, safeEqual, sha256Hex, verifyEd25519 } from '../lib/crypto';
import { assert } from '../lib/guard';
import { body, clientIp, fail, now } from '../lib/http';
import { opaqueServer, serverSetup } from '../lib/opaque';
import { enforce, LIMITS } from '../lib/rate-limit';
import { newSession, requireAuth, rotateRefresh } from '../lib/sessions';

const DEFAULT_KSF: KsfId = 'argon2id-m65536-t3-p4';
const LOGIN_STATE_TTL_MS = 60_000;
const RECOVERY_CHALLENGE_TTL_MS = 5 * 60_000;

interface UserRow {
  id: string;
  username: string;
  is_admin: number;
  opaque_record: string;
  ksf: string;
  password_epoch: number;
  keys: string;
  recovery_verifier: string;
}

export function toAccount(row: UserRow): Account {
  return {
    userId: row.id,
    username: row.username,
    isAdmin: row.is_admin === 1,
    ksf: KsfId.parse(row.ksf),
    passwordEpoch: row.password_epoch,
    keys: AccountKeyBundle.parse(JSON.parse(row.keys)),
  };
}

export async function loadUser(db: D1Database, where: { id: string } | { username: string }) {
  const [col, val] = 'id' in where ? ['id', where.id] : ['username', where.username];
  return db.prepare(`SELECT * FROM users WHERE ${col} = ?1`).bind(val).first<UserRow>();
}

const INVITE_VALID = 'EXISTS (SELECT 1 FROM invites WHERE code_hash = ?1 AND used_at IS NULL AND expires_at > ?2)';

/** Checks (without consuming) that a registration credential is currently valid. */
async function credentialValid(env: Env, credential: RegistrationCredential): Promise<boolean> {
  if (credential.kind === 'bootstrap') {
    const anyUser = await env.DB.prepare('SELECT 1 AS x FROM users LIMIT 1').first();
    if (anyUser) return false;
    if (!env.BOOTSTRAP_TOKEN || env.BOOTSTRAP_TOKEN.length < 32) return false;
    return safeEqual(credential.token, env.BOOTSTRAP_TOKEN);
  }
  const ok = await env.DB.prepare(`SELECT ${INVITE_VALID} AS ok`)
    .bind(await sha256Hex(credential.code), now())
    .first<{ ok: number }>();
  return ok?.ok === 1;
}

/** OPAQUE library calls throw on malformed input; that is a client error, not a 500 (review L4). */
function opaqueCall<T>(fn: () => T, code: 'bad_request' | 'login_failed' = 'bad_request'): T {
  try {
    return fn();
  } catch {
    fail(code);
  }
}

export const auth = new Hono<AppEnv>();

auth.post('/register/start', async (c) => {
  const req = await body(c, RegisterStartRequest);
  await enforce(c.env.DB, LIMITS.registerIp(clientIp(c)), LIMITS.registerUser(req.username));
  if (!(await credentialValid(c.env, req.credential))) fail('registration_failed');
  const server = await opaqueServer();
  const setup = serverSetup(c.env.OPAQUE_SERVER_SETUP);
  const { registrationResponse } = opaqueCall(() =>
    server.createRegistrationResponse({
      serverSetup: setup,
      userIdentifier: req.username,
      registrationRequest: req.registrationRequest,
    }),
  );
  return c.json({ registrationResponse, ksf: DEFAULT_KSF });
});

auth.post('/register/finish', async (c) => {
  const req = await body(c, RegisterFinishRequest);
  await enforce(c.env.DB, LIMITS.registerFinishIp(clientIp(c)));
  const db = c.env.DB;
  const t = now();
  // Cheap pre-check for an early error; the authoritative check is the in-batch assert below.
  if (!(await credentialValid(c.env, req.credential))) fail('registration_failed');
  const verifier = await sha256Hex(req.recoveryAuthKey);
  const session = await newSession(db, req.userId, req.deviceName);

  // ONE D1 transaction. The first statements ASSERT that the credential is still valid (which
  // aborts the whole batch otherwise) and consume it; everything after is unconditional.
  // Re-using an existing userId fails on the users primary key, a taken username on its UNIQUE
  // constraint (API review H1).
  const statements: D1PreparedStatement[] = [];
  const isAdmin = req.credential.kind === 'bootstrap' ? 1 : 0;
  const codeHash = req.credential.kind === 'invite' ? await sha256Hex(req.credential.code) : '';
  if (req.credential.kind === 'bootstrap') {
    statements.push(
      db.prepare(`INSERT INTO instance (k, v) VALUES ('admin_claimed', ?1)`).bind(req.userId),
      assert(db, 'NOT EXISTS (SELECT 1 FROM users)'),
    );
  } else {
    statements.push(assert(db, INVITE_VALID, codeHash, t));
  }
  statements.push(
    db
      .prepare(
        `INSERT INTO users (id, username, is_admin, opaque_record, ksf, password_epoch, keys, recovery_verifier, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, ?8)`,
      )
      .bind(req.userId, req.username, isAdmin, req.registrationRecord, req.ksf, JSON.stringify(req.keys), verifier, t),
  );
  if (req.credential.kind === 'invite') {
    // Consumed after the user row exists (used_by has a foreign key to users).
    statements.push(
      db
        .prepare('UPDATE invites SET used_by = ?1, used_at = ?2 WHERE code_hash = ?3 AND used_at IS NULL')
        .bind(req.userId, t, codeHash),
    );
  }
  statements.push(
    db
      .prepare(
        'INSERT INTO vaults (id, revision, encrypted_meta, created_by, created_at, updated_at) VALUES (?1, 0, ?2, ?3, ?4, ?4)',
      )
      .bind(req.personalVault.id, req.personalVault.encryptedMeta, req.userId, t),
    db
      .prepare(`INSERT INTO vault_members (vault_id, user_id, role, wrapped_vault_key) VALUES (?1, ?2, 'owner', ?3)`)
      .bind(req.personalVault.id, req.userId, req.personalVault.wrappedVaultKey),
    session.statement,
  );
  try {
    await db.batch(statements);
  } catch {
    fail('registration_failed');
  }
  const user = await loadUser(db, { id: req.userId });
  if (!user) fail('server_error');
  return c.json({ tokens: session.tokens, account: toAccount(user) });
});

auth.post('/login/start', async (c) => {
  const req = await body(c, LoginStartRequest);
  await enforce(c.env.DB, LIMITS.loginIp(clientIp(c)), LIMITS.loginUser(req.username));
  const user = await loadUser(c.env.DB, { username: req.username });
  const server = await opaqueServer();
  const setup = serverSetup(c.env.OPAQUE_SERVER_SETUP);
  // Unknown users get a fake but indistinguishable response (registrationRecord: null).
  const { serverLoginState, loginResponse } = opaqueCall(() =>
    server.startLogin({
      serverSetup: setup,
      userIdentifier: req.username,
      registrationRecord: user?.opaque_record ?? null,
      startLoginRequest: req.startLoginRequest,
      identifiers: { client: req.username },
    }),
  );
  const loginId = crypto.randomUUID();
  await c.env.DB.prepare(
    'INSERT INTO pending_logins (id, username, user_id, state, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)',
  )
    .bind(loginId, req.username, user?.id ?? null, serverLoginState, now() + LOGIN_STATE_TTL_MS)
    .run();
  return c.json({ loginId, loginResponse, ksf: user ? KsfId.parse(user.ksf) : DEFAULT_KSF });
});

auth.post('/login/finish', async (c) => {
  const req = await body(c, LoginFinishRequest);
  const db = c.env.DB;
  // Single use: the state is deleted whether or not login succeeds.
  const pending = await db
    .prepare('DELETE FROM pending_logins WHERE id = ?1 RETURNING username, user_id, state, expires_at')
    .bind(req.loginId)
    .first<{ username: string; user_id: string | null; state: string; expires_at: number }>();
  if (!pending || pending.expires_at <= now()) fail('login_failed');
  const server = await opaqueServer();
  // Always run finishLogin (also for fake records) so known and unknown users cost the same (review L3).
  opaqueCall(
    () =>
      server.finishLogin({
        serverLoginState: pending.state,
        finishLoginRequest: req.finishLoginRequest,
        identifiers: { client: pending.username },
      }),
    'login_failed',
  );
  if (!pending.user_id) fail('login_failed');
  const user = await loadUser(db, { id: pending.user_id });
  if (!user || user.username !== pending.username) fail('login_failed');
  const session = await newSession(db, user.id, req.deviceName);
  await session.statement.run();
  return c.json({ tokens: session.tokens, account: toAccount(user) });
});

auth.post('/refresh', async (c) => {
  const req = await body(c, RefreshRequest);
  await enforce(c.env.DB, LIMITS.refreshIp(clientIp(c)));
  return c.json({ tokens: await rotateRefresh(c.env.DB, req.refreshToken) });
});

auth.post('/logout', requireAuth, async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?1').bind(c.var.auth.sessionId).run();
  return c.body(null, 204);
});

auth.get('/account', requireAuth, async (c) => {
  const user = await loadUser(c.env.DB, { id: c.var.auth.userId });
  if (!user) fail('unauthorized');
  return c.json(toAccount(user));
});

// --- recovery (SECURITY.md §4.4) -------------------------------------------------------------

async function verifyRecovery(env: Env, username: string, recoveryAuthKey: string) {
  const user = await loadUser(env.DB, { username });
  // Always hash and compare, so unknown users cost the same as wrong keys.
  const candidate = await sha256Hex(recoveryAuthKey);
  const ok = await safeEqual(candidate, user?.recovery_verifier ?? '0'.repeat(64));
  if (!user || !ok) fail('recovery_failed');
  return { user, verifier: candidate };
}

auth.post('/recovery/start', async (c) => {
  const req = await body(c, RecoveryStartRequest);
  await enforce(c.env.DB, LIMITS.recoveryIp(clientIp(c)), LIMITS.recoveryUser(req.username));
  const { user } = await verifyRecovery(c.env, req.username, req.recoveryAuthKey);
  const server = await opaqueServer();
  const setup = serverSetup(c.env.OPAQUE_SERVER_SETUP);
  const { registrationResponse } = opaqueCall(() =>
    server.createRegistrationResponse({
      serverSetup: setup,
      userIdentifier: user.username,
      registrationRequest: req.registrationRequest,
    }),
  );
  const keys = AccountKeyBundle.parse(JSON.parse(user.keys));
  const challengeId = crypto.randomUUID();
  const challenge = randomToken('bna_').slice(4); // 32 random bytes, base64url
  await c.env.DB.prepare('INSERT INTO recovery_challenges (id, user_id, challenge, expires_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(challengeId, user.id, challenge, now() + RECOVERY_CHALLENGE_TTL_MS)
    .run();
  return c.json({
    userId: user.id,
    wrappedAccountKeyRecovery: keys.wrappedAccountKeyRecovery,
    // The client verifies this bundle against the decrypted private keys (SECURITY.md §4.1).
    keys,
    registrationResponse,
    ksf: DEFAULT_KSF,
    challengeId,
    challenge,
  });
});

auth.post('/recovery/finish', async (c) => {
  const req = await body(c, RecoveryFinishRequest);
  await enforce(c.env.DB, LIMITS.recoveryIp(clientIp(c)), LIMITS.recoveryUser(req.username));
  const { user, verifier } = await verifyRecovery(c.env, req.username, req.recoveryAuthKey);
  const db = c.env.DB;
  const keys = AccountKeyBundle.parse(JSON.parse(user.keys));
  const newKeys = {
    ...keys,
    wrappedAccountKeyPassword: req.wrappedAccountKeyPassword,
    wrappedAccountKeyRecovery: req.newWrappedAccountKeyRecovery,
  };
  // Possession of the recovery auth key is not enough: the caller must also prove it unwrapped the
  // Account Key by signing the request with the account's Ed25519 key (crypto audit #2, L3).
  const challenge = await db
    .prepare('SELECT challenge FROM recovery_challenges WHERE id = ?1 AND user_id = ?2 AND expires_at > ?3')
    .bind(req.challengeId, user.id, now())
    .first<{ challenge: string }>();
  if (!challenge) fail('recovery_failed');
  const message = recoveryFinishMessage({
    userId: user.id,
    challengeId: req.challengeId,
    challenge: challenge.challenge,
    registrationRecord: req.registrationRecord,
    wrappedAccountKeyPassword: req.wrappedAccountKeyPassword,
    newWrappedAccountKeyRecovery: req.newWrappedAccountKeyRecovery,
    newRecoveryAuthKey: req.newRecoveryAuthKey,
  });
  if (!(await verifyEd25519(keys.signPublicKey, req.signature, message))) fail('recovery_failed');
  const session = await newSession(db, user.id, req.deviceName);
  try {
    await db.batch([
      // Only a request holding the CURRENT recovery key proceeds; a losing racer changes nothing (review L1).
      assert(db, 'EXISTS (SELECT 1 FROM users WHERE id = ?1 AND recovery_verifier = ?2)', user.id, verifier),
      // The challenge is single use.
      assert(db, 'EXISTS (SELECT 1 FROM recovery_challenges WHERE id = ?1 AND user_id = ?2)', req.challengeId, user.id),
      db.prepare('DELETE FROM recovery_challenges WHERE user_id = ?1').bind(user.id),
      db
        .prepare(
          `UPDATE users SET opaque_record = ?1, ksf = ?2, keys = ?3, recovery_verifier = ?4,
             password_epoch = password_epoch + 1 WHERE id = ?5`,
        )
        .bind(req.registrationRecord, req.ksf, JSON.stringify(newKeys), await sha256Hex(req.newRecoveryAuthKey), user.id),
      // Revoke every session AND every in-flight login started with the old password (review L2).
      db.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user.id),
      db.prepare('DELETE FROM pending_logins WHERE user_id = ?1').bind(user.id),
      session.statement,
    ]);
  } catch {
    fail('recovery_failed');
  }
  const updated = await loadUser(db, { id: user.id });
  if (!updated) fail('server_error');
  return c.json({ tokens: session.tokens, account: toAccount(updated) });
});
