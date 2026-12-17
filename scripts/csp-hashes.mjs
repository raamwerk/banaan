// Post-build: pins the SHA-256 of every inline <script> in the built index.html (Angular's
// subresource-integrity import map) into the CSP, so the policy can stay `script-src 'self'`
// without 'unsafe-inline' (SECURITY.md §7). Also fails the build if index.html contains any inline
// <style> or inline event handler, which our CSP would block.
//
//   node scripts/csp-hashes.mjs [dist/client/browser]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dist/client/browser';
const html = readFileSync(join(dir, 'index.html'), 'utf8');

if (/<style[\s>]/i.test(html)) throw new Error('index.html contains an inline <style>; CSP style-src forbids it');
if (/\son[a-z]+\s*=/i.test(html)) throw new Error('index.html contains an inline event handler; CSP forbids it');

const hashes = [];
// Tag names end like an HTML parser ends them (whitespace, `/` or `>`), and an end tag may carry
// whitespace or junk before its `>` (`</script >`), so no inline script is hashed short.
for (const m of html.matchAll(/<script(?=[\s/>])([^>]*)>([\s\S]*?)<\/script(?=[\s/>])[^>]*>/gi)) {
  const [, attrs, body] = m;
  if (/\ssrc\s*=/i.test(attrs)) continue;
  if (!body.trim()) continue;
  hashes.push(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
}

export const BASE_CSP = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval'${hashes.length ? ' ' + hashes.join(' ') : ''}`,
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
  "require-trusted-types-for 'script'",
  'trusted-types angular angular#bundler default',
].join('; ');

const headersPath = join(dir, '_headers');
const headers = readFileSync(headersPath, 'utf8');
const next = headers.replace(/^(\s*Content-Security-Policy:).*$/m, `$1 ${BASE_CSP}`);
if (next === headers && !headers.includes(BASE_CSP)) throw new Error('_headers has no Content-Security-Policy line');
writeFileSync(headersPath, next);
writeFileSync(join(dir, 'csp.txt'), BASE_CSP + '\n');
console.log(`CSP: pinned ${hashes.length} inline script hash(es)`);
