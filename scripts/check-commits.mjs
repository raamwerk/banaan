#!/usr/bin/env node
// Checks commit messages against the convention in CONTRIBUTING.md (Conventional Commits 1.0 with
// Banaan's types and scopes). No dependencies: only git.
//
//   node scripts/check-commits.mjs [<base>] [<head>]
//
// Checks the commits in <base>..<head> (head defaults to HEAD). Without a base, or with an all-zero
// base (a new branch push), it checks every commit reachable from head. Merge commits are skipped.
import { execFileSync } from 'node:child_process';

const TYPES = ['feat', 'fix', 'security', 'perf', 'refactor', 'style', 'test', 'docs', 'build', 'ci', 'chore', 'revert'];
const SCOPES = ['client', 'server', 'desktop', 'mobile', 'crypto', 'protocol', 'importers', 'e2e', 'deps', 'skills', 'agents', 'repo'];
const MAX_HEADER = 72;
const HEADER = /^([a-z]+)(?:\(([a-z0-9-]+(?:,[a-z0-9-]+)*)\))?(!)?: (.+)$/;

/** Problems with one commit message (empty when it follows the convention). */
function check(message) {
  const lines = message.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  const header = lines[0] ?? '';
  const problems = [];
  const m = HEADER.exec(header);
  if (!m) return [`header is not "<type>(<scope>): <summary>": ${header}`];
  const [, type, scopes, , summary] = m;
  if (!TYPES.includes(type)) problems.push(`unknown type "${type}" (use one of ${TYPES.join(', ')})`);
  for (const scope of scopes ? scopes.split(',') : []) {
    if (!SCOPES.includes(scope)) problems.push(`unknown scope "${scope}" (use one of ${SCOPES.join(', ')})`);
  }
  if (header.length > MAX_HEADER) problems.push(`header is ${header.length} characters (max ${MAX_HEADER})`);
  if (/\.$/.test(summary)) problems.push('summary ends with a full stop');
  if (/^[A-Z][a-z]/.test(summary)) problems.push('summary starts with a capital letter (use the imperative, lower case)');
  if (lines.length > 1 && lines[1] !== '') problems.push('no blank line between header and body');
  return problems;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function main() {
  const [base, head = 'HEAD'] = process.argv.slice(2);
  // After a force push the old base may not exist in this clone: then check everything.
  const known = (rev) => {
    try {
      git('cat-file', '-e', `${rev}^{commit}`);
      return true;
    } catch {
      return false;
    }
  };
  const range = !base || /^0+$/.test(base) || !known(base) ? [head] : [`${base}..${head}`];
  const shas = git('rev-list', '--no-merges', '--reverse', ...range).split('\n').filter(Boolean);
  let failed = 0;
  for (const sha of shas) {
    const problems = check(git('log', '-1', '--format=%B', sha));
    if (problems.length) {
      failed++;
      console.error(`${sha.slice(0, 7)} ${git('log', '-1', '--format=%s', sha).trim()}\n  - ${problems.join('\n  - ')}`);
    }
  }
  if (failed) {
    console.error(`\n${failed} of ${shas.length} commit(s) do not follow the commit convention (CONTRIBUTING.md).`);
    process.exit(1);
  }
  console.log(`${shas.length} commit(s) follow the commit convention.`);
}

main();
