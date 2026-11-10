import { API_PREFIX, PROTOCOL_VERSION } from '@banaan/protocol';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv, Env } from './env';
import { fail, now } from './lib/http';
import { invites, sessions } from './routes/admin';
import { auth } from './routes/auth';
import { vaults } from './routes/vaults';

export const app = new Hono<AppEnv>().basePath(API_PREFIX);

// Security headers on every API response (SECURITY.md §6).
app.use('*', async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
  h.set('Cache-Control', 'no-store');
  h.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
});

app.use(
  '*',
  cors({
    origin: (origin, c) => {
      const allowed = (c.env.ALLOWED_ORIGINS ?? '')
        .split(',')
        .map((o: string) => o.trim())
        .filter(Boolean);
      return allowed.includes(origin) ? origin : null;
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
    credentials: false,
  }),
);

// Default body limit; routes with larger payloads set their own.
app.use('*', async (c, next) => {
  // The batch route sets its own (larger) limit.
  if (c.req.method === 'POST' && c.req.path.endsWith('/items/batch')) return next();
  return bodyLimit({ maxSize: 128 * 1024, onError: () => fail('payload_too_large') })(c, next);
});

app.get('/instance', async (c) => {
  const anyUser = await c.env.DB.prepare('SELECT 1 AS x FROM users LIMIT 1').first();
  return c.json({ protocol: PROTOCOL_VERSION, registration: anyUser ? 'invite' : 'bootstrap' });
});

app.route('/auth', auth);
app.route('/vaults', vaults);
app.route('/invites', invites);
app.route('/sessions', sessions);

app.notFound(() => fail('not_found'));

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  // Never log request data, tokens or messages (SECURITY.md §6) — only the error class.
  console.error('unhandled error', err.name);
  return c.json({ error: 'server_error' }, 500);
});

/** Daily cleanup of expired rows (keeps D1 small and within free-tier limits). */
async function cleanup(env: Env): Promise<void> {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM pending_logins WHERE expires_at <= ?1').bind(t),
    env.DB.prepare('DELETE FROM recovery_challenges WHERE expires_at <= ?1').bind(t),
    env.DB.prepare('DELETE FROM sessions WHERE refresh_expires_at <= ?1').bind(t),
    env.DB.prepare('DELETE FROM retired_refresh_tokens WHERE expires_at <= ?1').bind(t),
    env.DB.prepare('DELETE FROM invites WHERE used_at IS NULL AND expires_at <= ?1').bind(t),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start <= ?1').bind(t - 24 * 60 * 60_000),
  ]);
}

export default {
  fetch: app.fetch,
  scheduled: async (_event, env, ctx) => {
    ctx.waitUntil(cleanup(env));
  },
} satisfies ExportedHandler<Env>;
