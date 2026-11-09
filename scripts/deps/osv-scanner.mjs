#!/usr/bin/env node
// Runs the pinned osv-scanner release (https://github.com/google/osv-scanner):
//
//   node scripts/deps/osv-scanner.mjs <osv-scanner arguments…>
//
// The binary is cached in a user-only directory outside the repository and node_modules (so code
// from dependencies run by tests or builds in the same session cannot easily swap it), verified
// against the SHA-256 recorded below on every call, and then started directly, so checking and
// running happen back to back. A mismatch is refused. Used by the dependency skills
// (.claude/skills/deps-audit, deps-update); see docs/dependency-policy.md.
//
// Updating the pin: pick a release at least 14 days old (policy §3), copy the lines for these
// platforms from its osv-scanner_SHA256SUMS asset, and update VERSION and SHA256 together.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const VERSION = '2.7.0'; // released 2026-10-12
const SHA256 = {
  linux_amd64: '160c6253e2922e9e0a6a9771c5c4c40a4b3c6090b34a3cdd5e80c96cc2e4218b',
  linux_arm64: '4061ef4c021ed3c47f203b818f337e351336cc5cd67c0274fc36bd1dfc728dd7',
  darwin_amd64: 'e82c5df7ab0a42dff29a1cd0660711447b56b4c0483ff66ad8634df10fd81a45',
  darwin_arm64: 'd4926ef8da134332543be276dff157e4c170f99ad91fc48e89448a8816bdf70b',
  windows_amd64: '9964ed64ec9a387391eb4cc006ad5c531154821aef29b793e02c448de4686438',
};

const os = { linux: 'linux', darwin: 'darwin', win32: 'windows' }[process.platform];
const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
const platform = `${os}_${arch}`;
const expected = SHA256[platform];
if (!os || !arch || !expected) {
  console.error(`osv-scanner: no pinned binary for ${process.platform}/${process.arch}`);
  process.exit(1);
}

const asset = `osv-scanner_${platform}${os === 'windows' ? '.exe' : ''}`;
const dir = join(homedir(), '.cache', 'banaan-osv-scanner', VERSION);
const target = join(dir, asset);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

if (!existsSync(target) || sha256(readFileSync(target)) !== expected) {
  const url = `https://github.com/google/osv-scanner/releases/download/v${VERSION}/${asset}`;
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`osv-scanner: download failed (${res.status}) from ${url}`);
    process.exit(1);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  const actual = sha256(bytes);
  if (actual !== expected) {
    console.error(`osv-scanner: SHA-256 mismatch for ${asset}: got ${actual}, expected ${expected}. Refusing to use it.`);
    process.exit(1);
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // A fresh, random temp name opened exclusively: never follows a planted file or symlink.
  const tmp = join(dir, `.${randomBytes(8).toString('hex')}.tmp`);
  writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o700 });
  chmodSync(tmp, 0o700);
  renameSync(tmp, target);
}

// Verify again right before running it.
if (sha256(readFileSync(target)) !== expected) {
  console.error('osv-scanner: cached binary changed after verification. Refusing to run it.');
  process.exit(1);
}
const run = spawnSync(target, process.argv.slice(2), { stdio: 'inherit' });
process.exit(run.status ?? 1);
