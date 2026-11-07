import type { Tokens } from '@banaan/protocol';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env';
import { randomToken, sha256Hex } from './crypto';
import { fail, now } from './http';

/** Token lifetimes (SECURITY.md §5). */
export const ACCESS_TTL_MS = 15 * 60_000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;

export interface IssuedSession {
  tokens: Tokens;
  statement: D1PreparedStatement;
}

/** Creates a new session; the caller executes `statement` (usually inside a batch). */
export async function newSession(db: D1Database, userId: string, deviceName: string): Promise<IssuedSession> {
  const t = now();
  const tokens: Tokens = {
    sessionId: crypto.randomUUID(),
    accessToken: randomToken('bna_'),
    accessExpiresAt: t + ACCESS_TTL_MS,
    refreshToken: randomToken('bnr_'),
    refreshExpiresAt: t + REFRESH_TTL_MS,
  };
  const [accessHash, refreshHash] = await Promise.all([sha256Hex(tokens.accessToken), sha256Hex(tokens.refreshToken)]);
  const statement = db
    .prepare(
      `INSERT INTO sessions (id, user_id, device_name, access_hash, access_expires_at, refresh_hash,
         refresh_expires_at, created_at, last_used_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)`,
    )
    .bind(tokens.sessionId, userId, deviceName, accessHash, tokens.accessExpiresAt, refreshHash, tokens.refreshExpiresAt, t);
  return { tokens, statement };
}

/**
 * Rotates a refresh token. Presenting a retired (already rotated) token revokes the session
 * (reuse detection, SECURITY.md §5).
 */
export async function rotateRefresh(db: D1Database, refreshToken: string): Promise<Tokens> {
  const t = now();
  const hash = await sha256Hex(refreshToken);
  const session = await db
    .prepare('SELECT id, user_id, refresh_expires_at FROM sessions WHERE refresh_hash = ?1')
    .bind(hash)
    .first<{ id: string; user_id: string; refresh_expires_at: number }>();
  if (!session) {
    const retired = await db
      .prepare('SELECT session_id FROM retired_refresh_tokens WHERE hash = ?1')
      .bind(hash)
      .first<{ session_id: string }>();
    if (retired) {
      await db.prepare('DELETE FROM sessions WHERE id = ?1').bind(retired.session_id).run();
    }
    fail('unauthorized');
  }
  if (session.refresh_expires_at <= t) {
    await db.prepare('DELETE FROM sessions WHERE id = ?1').bind(session.id).run();
    fail('unauthorized');
  }
  const tokens: Tokens = {
    sessionId: session.id,
    accessToken: randomToken('bna_'),
    accessExpiresAt: t + ACCESS_TTL_MS,
    refreshToken: randomToken('bnr_'),
    refreshExpiresAt: t + REFRESH_TTL_MS,
  };
  const [accessHash, refreshHash] = await Promise.all([sha256Hex(tokens.accessToken), sha256Hex(tokens.refreshToken)]);
  const [update] = await db.batch([
    // Conditional on the old hash so two concurrent rotations cannot both succeed.
    db
      .prepare(
        `UPDATE sessions SET access_hash = ?1, access_expires_at = ?2, refresh_hash = ?3,
           refresh_expires_at = ?4, last_used_at = ?5 WHERE id = ?6 AND refresh_hash = ?7`,
      )
      .bind(accessHash, tokens.accessExpiresAt, refreshHash, tokens.refreshExpiresAt, t, session.id, hash),
    db
      .prepare('INSERT OR IGNORE INTO retired_refresh_tokens (hash, session_id, expires_at) VALUES (?1, ?2, ?3)')
      .bind(hash, session.id, session.refresh_expires_at),
  ]);
  if (update?.meta.changes !== 1) fail('unauthorized');
  return tokens;
}

/** Requires a valid access token; sets `c.var.auth`. */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header('authorization') ?? '';
  const match = /^Bearer (bna_[A-Za-z0-9_-]{43})$/.exec(header);
  if (!match) fail('unauthorized');
  const hash = await sha256Hex(match[1]!);
  const row = await c.env.DB.prepare(
    `SELECT s.id AS session_id, s.user_id, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.access_hash = ?1 AND s.access_expires_at > ?2`,
  )
    .bind(hash, now())
    .first<{ session_id: string; user_id: string; is_admin: number }>();
  if (!row) fail('unauthorized');
  c.set('auth', { userId: row.user_id, sessionId: row.session_id, isAdmin: row.is_admin === 1 });
  await next();
});

export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.auth?.isAdmin) fail('forbidden');
  await next();
});
