import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import * as opaque from '@serenity-kit/opaque';

// Tests run inside workerd with a local D1. Secrets are generated per run, never committed.
export default defineConfig(async () => {
  await opaque.ready;
  const migrations = await readD1Migrations('./migrations');
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            OPAQUE_SERVER_SETUP: opaque.server.createSetup(),
            BOOTSTRAP_TOKEN: 'test-bootstrap-token-0123456789abcdef0123456789',
            ALLOWED_ORIGINS: 'http://tauri.localhost,https://localhost',
            TEST_MIGRATIONS: migrations,
          },
        },
      }),
    ],
    test: {
      include: ['test/**/*.spec.ts'],
      setupFiles: ['./test/apply-migrations.ts'],
      testTimeout: 60_000,
    },
  };
});
