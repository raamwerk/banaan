// Copies the built web client into apps/mobile/www and adds a CSP <meta> tag (Capacitor serves
// local files, so there are no HTTP response headers). The policy is the web policy with
// connect-src widened to https: because the user chooses their own server at runtime
// (SECURITY.md §8). Run after `pnpm build:web`.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '..', '..', '..', 'dist', 'client', 'browser');
const out = resolve(here, '..', 'www');
if (!existsSync(join(src, 'csp.txt'))) throw new Error('Build the web client first: pnpm build:web');

rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true });
rmSync(join(out, '_headers'), { force: true });
rmSync(join(out, 'robots.txt'), { force: true });

const csp = readFileSync(join(src, 'csp.txt'), 'utf8')
  .trim()
  .replace("connect-src 'self'", "connect-src 'self' https:")
  // frame-ancestors and upgrade-insecure-requests are ignored/invalid in <meta>; Android has no framing.
  .replace(/; frame-ancestors [^;]+/, '')
  .replace('; upgrade-insecure-requests', '');
const indexPath = join(out, 'index.html');
const html = readFileSync(indexPath, 'utf8');
const charset = /<meta charset="utf-8"\s*\/?>/i;
if (!charset.test(html)) throw new Error('unexpected index.html');
// The CSP meta must come before any script (the import map) so that it applies to it.
writeFileSync(indexPath, html.replace(charset, (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${csp}">`));
console.log('prepared apps/mobile/www with CSP meta');
