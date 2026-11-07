import type { ErrorCode } from '@banaan/protocol';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  payload_too_large: 413,
  rate_limited: 429,
  registration_failed: 400,
  login_failed: 401,
  recovery_failed: 400,
  server_error: 500,
};

/** Throws a generic API error. Bodies never contain details (SECURITY.md §6). */
export function fail(code: ErrorCode): never {
  throw new HTTPException(STATUS[code], {
    res: new Response(JSON.stringify({ error: code }), {
      status: STATUS[code],
      headers: { 'content-type': 'application/json' },
    }),
  });
}

/** Parses and validates a JSON body against a protocol schema. */
export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    fail('bad_request');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) fail('bad_request');
  return parsed.data;
}

export function param<S extends z.ZodType>(value: string | undefined, schema: S): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) fail('bad_request');
  return parsed.data;
}

export function now(): number {
  return Date.now();
}

/** Rate-limit bucket of the caller (Cloudflare sets cf-connecting-ip; it cannot be spoofed there). */
export function clientIp(c: Context): string {
  return ipBucket(c.req.header('cf-connecting-ip'));
}

/**
 * Rate-limit bucket for a client address. IPv6 clients are bucketed by /64, because a single
 * host typically controls a whole /64 (API review M3).
 */
export function ipBucket(ip: string | undefined): string {
  if (!ip) return 'no-ip';
  if (!ip.includes(':')) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':') + '::/64';
}

