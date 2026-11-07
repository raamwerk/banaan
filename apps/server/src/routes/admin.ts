import { CreateInviteRequest, Id } from '@banaan/protocol';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { randomToken, sha256Hex } from '../lib/crypto';
import { body, fail, now, param } from '../lib/http';
import { enforce, LIMITS } from '../lib/rate-limit';
import { requireAdmin, requireAuth } from '../lib/sessions';

const DAY_MS = 24 * 60 * 60_000;

/** Invites (admin only). Codes are shown once and stored as SHA-256 (SECURITY.md §6). */
export const invites = new Hono<AppEnv>();
invites.use('*', requireAuth, requireAdmin);

invites.post('/', async (c) => {
  const req = await body(c, CreateInviteRequest);
  await enforce(c.env.DB, LIMITS.inviteAdmin(c.var.auth.userId));
  const id = crypto.randomUUID();
  const code = randomToken('bni_');
  const t = now();
  const expiresAt = t + req.expiresInDays * DAY_MS;
  await c.env.DB.prepare(
    'INSERT INTO invites (id, code_hash, created_by, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)',
  )
    .bind(id, await sha256Hex(code), c.var.auth.userId, t, expiresAt)
    .run();
  return c.json({ id, code, expiresAt }, 201);
});

invites.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, created_at, expires_at, used_at FROM invites ORDER BY created_at DESC LIMIT 200',
  ).all<{ id: string; created_at: number; expires_at: number; used_at: number | null }>();
  return c.json({
    invites: results.map((r) => ({ id: r.id, createdAt: r.created_at, expiresAt: r.expires_at, used: r.used_at !== null })),
  });
});

invites.delete('/:id', async (c) => {
  const id = param(c.req.param('id'), Id);
  const res = await c.env.DB.prepare('DELETE FROM invites WHERE id = ?1 AND used_at IS NULL').bind(id).run();
  if (res.meta.changes !== 1) fail('not_found');
  return c.body(null, 204);
});

/** The caller's own sessions. */
export const sessions = new Hono<AppEnv>();
sessions.use('*', requireAuth);

sessions.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, device_name, created_at, last_used_at FROM sessions WHERE user_id = ?1 ORDER BY last_used_at DESC',
  )
    .bind(c.var.auth.userId)
    .all<{ id: string; device_name: string; created_at: number; last_used_at: number }>();
  return c.json({
    sessions: results.map((r) => ({
      id: r.id,
      deviceName: r.device_name,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
      current: r.id === c.var.auth.sessionId,
    })),
  });
});

sessions.delete('/:id', async (c) => {
  const id = param(c.req.param('id'), Id);
  const res = await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?1 AND user_id = ?2')
    .bind(id, c.var.auth.userId)
    .run();
  if (res.meta.changes !== 1) fail('not_found');
  return c.body(null, 204);
});
