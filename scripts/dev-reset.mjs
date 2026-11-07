// Wipes the LOCAL development state of the Worker (the local D1 database that
// `pnpm dev` persists under apps/server/.wrangler/state), so the next `pnpm dev`
// starts with an empty instance and shows first-run setup again.
//
// Local only: it never talks to Cloudflare. It keeps apps/server/.dev.vars, so the
// local setup token stays the same. Stop `pnpm dev` first (files are locked while
// wrangler runs, notably on Windows).
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const state = join(repo, 'apps', 'server', '.wrangler', 'state');
const shown = relative(repo, state).replaceAll('\\', '/');

if (!existsSync(state)) {
  console.log(`Nothing to reset: ${shown} does not exist.`);
  process.exit(0);
}

try {
  rmSync(state, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
} catch (err) {
  const code = err && typeof err === 'object' && 'code' in err ? err.code : 'unknown';
  console.error(`Could not delete ${shown} (${code}). Is \`pnpm dev\` still running? Stop it and try again.`);
  process.exit(1);
}

console.log(`Deleted ${shown}. Run \`pnpm dev\` to start with an empty local instance.`);
console.log('The local setup token is unchanged (BOOTSTRAP_TOKEN in apps/server/.dev.vars).');
console.log('If this browser had signed in before, clear the site data for localhost:4200 too.');
