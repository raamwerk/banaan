import { fail, now } from './http';

/**
 * Fixed-window rate limiting in D1 (SECURITY.md §6). Works on the Workers free plan without
 * paid products. Once a key is over its limit, further calls in the same window do NOT write
 * (API review M2), so rejected traffic cannot burn the daily D1 write quota.
 */
export interface Limit {
  key: string;
  max: number;
  windowMs: number;
}

const MIN = 60_000;
const HOUR = 60 * MIN;

export const LIMITS = {
  loginUser: (u: string): Limit => ({ key: `login:u:${u}`, max: 10, windowMs: 15 * MIN }),
  loginIp: (ip: string): Limit => ({ key: `login:ip:${ip}`, max: 30, windowMs: 15 * MIN }),
  registerIp: (ip: string): Limit => ({ key: `register:ip:${ip}`, max: 10, windowMs: HOUR }),
  registerFinishIp: (ip: string): Limit => ({ key: `register-finish:ip:${ip}`, max: 10, windowMs: HOUR }),
  registerUser: (u: string): Limit => ({ key: `register:u:${u}`, max: 5, windowMs: HOUR }),
  recoveryIp: (ip: string): Limit => ({ key: `recovery:ip:${ip}`, max: 10, windowMs: HOUR }),
  recoveryUser: (u: string): Limit => ({ key: `recovery:u:${u}`, max: 10, windowMs: HOUR }),
  refreshIp: (ip: string): Limit => ({ key: `refresh:ip:${ip}`, max: 120, windowMs: 15 * MIN }),
  inviteAdmin: (userId: string): Limit => ({ key: `invite:${userId}`, max: 20, windowMs: 24 * HOUR }),
};

export function rateLimitStatement(db: D1Database, limit: Limit): D1PreparedStatement {
  const windowStart = Math.floor(now() / limit.windowMs) * limit.windowMs;
  return db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
         window_start = excluded.window_start
       WHERE rate_limits.window_start <> excluded.window_start OR rate_limits.count < ?3
       RETURNING count`,
    )
    .bind(limit.key, windowStart, limit.max);
}

/** Applies all limits in one D1 batch; fails with 429 if any is exceeded. */
export async function enforce(db: D1Database, ...limits: Limit[]): Promise<void> {
  const results = await db.batch<{ count: number }>(limits.map((l) => rateLimitStatement(db, l)));
  limits.forEach((l, i) => {
    // No row returned = the conditional update was skipped = already at the limit.
    const count = results[i]?.results[0]?.count ?? Number.POSITIVE_INFINITY;
    if (count > l.max) fail('rate_limited');
  });
}
