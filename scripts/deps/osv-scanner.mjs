#!/usr/bin/env node
// Runs the pinned osv-scanner release (https://github.com/google/osv-scanner):
//
//   node scripts/deps/osv-scanner.mjs <osv-scanner arguments…>
//
// The binary is cached in a user-only directory outside the repository and node_modules (so code
// from dependencies run by tests or builds in the same session cannot easily swap it), verified
// against the SHA-256 recorded below on every call, and then started directly, so checking and
// running happen back to back. A mismatch is refused. Used by the dependency skills
// (.claude/skills/deps); see docs/dependency-policy.md.
//
// Updating the pin: pick a release at least 14 days old (policy §3), copy the lines for these
// platforms from its osv-scanner_SHA256SUMS asset, and update VERSION and SHA256 together.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const VERSION = '2.7.1'; // released 2026-11-09
const SHA256 = {
  linux_amd64: 'fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8',
  linux_arm64: '983d22fbad9724514e3fcc6acc83b5fa64c5ffa6b0d9f510028f22c1b223ff81',
  darwin_amd64: 'b8420d5485ba792626315f1bf9a5a2046e971d38eea75bf9090c38852dbc3b1b',
  darwin_arm64: 'b22c02877a811c8f78956e8643efa554932b7378f590d13f8e97d4e9448a29f3',
  windows_amd64: '7121dcf420aefbbf89a7f0050c4d3094e079ff93afd334dfc96f16b02ec85800',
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
