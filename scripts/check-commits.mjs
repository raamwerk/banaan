#!/usr/bin/env node
// Checks commit messages against the convention in CONTRIBUTING.md (Conventional Commits 1.0 with
// Banaan's types and scopes). No dependencies: only git.
//
//   node scripts/check-commits.mjs [<base>] [<head>]
//   node scripts/check-commits.mjs --title        (checks the PR title in the PR_TITLE env var;
//                                                  PR_AUTHOR is the login of the PR's author)
//
// Checks the commits in <base>..<head> (head defaults to HEAD). Without a base, or with an all-zero
// base (a new branch push), it checks every commit reachable from head. Merge commits are skipped.
// PRs are squash-merged, so the PR title becomes the commit header on main; CI only runs `--title`
// (pr-title.yml) before the merge. The range form is for checking a branch locally.
// The " (#123)" suffix GitHub appends to squash commits is not counted.
import { execFileSync } from 'node:child_process';

const TYPES = ['feat', 'fix', 'security', 'perf', 'refactor', 'style', 'test', 'docs', 'build', 'ci', 'chore', 'revert'];
const SCOPES = ['client', 'server', 'desktop', 'mobile', 'crypto', 'protocol', 'importers', 'e2e', 'deps', 'deps-dev', 'skills', 'agents', 'repo'];
const MAX_HEADER = 72;
const HEADER = /^([a-z]+)(?:\(([a-z0-9-]+(?:,[a-z0-9-]+)*)\))?(!)?: (.+)$/;
/** The pull request reference GitHub appends to a squash-merge commit header. */
const PR_SUFFIX = / \(#\d+\)$/;
/** Login of Dependabot's pull requests. Its generated titles (e.g. "... in the npm_and_yarn group
 * across 1 directory") can't be shortened by configuration, so they skip the length check; every
 * other rule still applies. Nobody else can hold this login: it belongs to the GitHub App. */
const DEPENDABOT_LOGIN = 'dependabot[bot]';

/** Problems with one commit message (empty when it follows the convention). */
function check(message, { maxHeader = MAX_HEADER } = {}) {
  const lines = message.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  const header = (lines[0] ?? '').replace(PR_SUFFIX, '');
  const problems = [];
  const m = HEADER.exec(header);
  if (!m) return [`header is not "<type>(<scope>): <summary>": ${header}`];
  const [, type, scopes, , summary] = m;
  if (!TYPES.includes(type)) problems.push(`unknown type "${type}" (use one of ${TYPES.join(', ')})`);
  for (const scope of scopes ? scopes.split(',') : []) {
    if (!SCOPES.includes(scope)) problems.push(`unknown scope "${scope}" (use one of ${SCOPES.join(', ')})`);
  }
  if (header.length > maxHeader) problems.push(`header is ${header.length} characters (max ${maxHeader})`);
  if (/\.$/.test(summary)) problems.push('summary ends with a full stop');
  if (/^[A-Z][a-z]/.test(summary)) problems.push('summary starts with a capital letter (use the imperative, lower case)');
  if (lines.length > 1 && lines[1] !== '') problems.push('no blank line between header and body');
  return problems;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Checks a pull request title, read from the environment so it never passes through a shell. */
function checkTitle() {
  const title = process.env.PR_TITLE ?? '';
  const maxHeader = process.env.PR_AUTHOR === DEPENDABOT_LOGIN ? Infinity : MAX_HEADER;
  const problems = /[\r\n]/.test(title) ? ['title spans several lines'] : check(title, { maxHeader });
  if (problems.length) {
    console.error(`PR title: ${title}\n  - ${problems.join('\n  - ')}`);
    console.error('\nPRs are squash-merged, so the title becomes the commit header on main (CONTRIBUTING.md).');
    process.exit(1);
  }
  console.log('The PR title follows the commit convention.');
}

function main() {
  if (process.argv[2] === '--title') return checkTitle();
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
