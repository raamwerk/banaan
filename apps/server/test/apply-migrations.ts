import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

const TABLES = [
  'items', 'vault_members', 'vaults', 'sessions', 'retired_refresh_tokens', 'pending_logins',
  'invites', 'rate_limits', 'recovery_challenges', 'instance', 'users', 'guard',
];

// Every test starts from an empty instance.
beforeEach(async () => {
  await env.DB.batch(TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});
