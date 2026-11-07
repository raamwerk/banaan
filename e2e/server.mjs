// Starts a fresh, fully local Banaan instance for e2e tests: builds the web client (unless
// E2E_SKIP_BUILD=1), applies D1 migrations to a throw-away state directory and runs
// `wrangler dev --local` with a test-only bootstrap token. No Cloudflare account involved.
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const E2E_PORT = 8799;
export const E2E_BOOTSTRAP_TOKEN = 'e2e-bootstrap-token-0123456789abcdef-not-a-secret';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const server = join(repo, 'apps', 'server');
const state = join(here, '.state');
const shell = process.platform === 'win32';

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.env['E2E_SKIP_BUILD'] !== '1') run('pnpm', ['run', 'build:web'], repo);
  run('node', ['scripts/vendor-opaque.mjs'], server);
  run('node', ['scripts/dev-config.mjs'], server);
  rmSync(state, { recursive: true, force: true });
  run('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state], server);
  const child = spawn(
    'npx',
    [
      'wrangler', 'dev', '--local', '--port', String(E2E_PORT), '--persist-to', state,
      '--var', `BOOTSTRAP_TOKEN:${E2E_BOOTSTRAP_TOKEN}`,
    ],
    { cwd: server, stdio: 'inherit', shell },
  );
  const stop = () => child.kill();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', (code) => process.exit(code ?? 0));
}
