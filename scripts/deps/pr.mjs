#!/usr/bin/env node
// Finds, opens or updates the pull request of a dependency skill (docs/dependency-policy.md §8).
// Uses only GitHub's REST API through `gh api`: in Claude Code cloud sessions `gh pr …` (GraphQL)
// is blocked by the GitHub proxy, REST is not.
//
//   node scripts/deps/pr.mjs find <branch>                       prints "<number> <url>" of the open PR, or nothing
//   node scripts/deps/pr.mjs upsert <branch> <title> <body-file>  opens a ready PR to main, or updates title and body
//
// The repository comes from GITHUB_REPOSITORY or the `origin` remote URL (last two path segments).
import { execFileSync } from 'node:child_process';

const BASE = 'main';
const gh = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8' }).trim();

function repo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  let url;
  try {
    url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    console.error('pr.mjs: no `origin` remote and no GITHUB_REPOSITORY; cannot open a pull request.');
    process.exit(4);
  }
  const m = /[/:]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url);
  if (!m) throw new Error('cannot derive owner/repo from the origin remote');
  return `${m[1]}/${m[2]}`;
}

const slug = repo();
if (!/^[\w.-]+\/[\w.-]+$/.test(slug)) throw new Error(`unexpected repository slug: ${slug}`);
const owner = slug.split('/')[0];
// Only the dependency skills' own branches (docs/dependency-policy.md §8).
const BRANCH = /^deps\/(audit|update)(-\d{8})?$/;
const find = (branch) =>
  gh(`repos/${slug}/pulls?state=open&base=${BASE}&head=${encodeURIComponent(`${owner}:${branch}`)}`, '--jq', '.[0] | select(.) | "\\(.number) \\(.html_url)"');

const [cmd, branch, title, bodyFile] = process.argv.slice(2);
if (branch && !BRANCH.test(branch)) {
  console.error(`pr.mjs: refusing branch ${JSON.stringify(branch)}; only deps/audit or deps/update (optionally -yyyymmdd)`);
  process.exit(2);
}
if (cmd === 'find' && branch) {
  const found = find(branch);
  if (found) console.log(found);
} else if (cmd === 'upsert' && branch && title && bodyFile) {
  const found = find(branch);
  if (found) {
    const [number] = found.split(' ');
    gh(`repos/${slug}/pulls/${number}`, '-X', 'PATCH', '-f', `title=${title}`, '-F', `body=@${bodyFile}`, '--jq', '.html_url');
    console.log(`updated ${found}`);
  } else {
    const url = gh(`repos/${slug}/pulls`, '-X', 'POST', '-f', `title=${title}`, '-f', `head=${branch}`, '-f', `base=${BASE}`, '-F', 'draft=false', '-F', `body=@${bodyFile}`, '--jq', '"\\(.number) \\(.html_url)"');
    console.log(`opened ${url}`);
  }
} else {
  console.error('usage: pr.mjs find <branch> | upsert <branch> <title> <body-file>');
  process.exit(2);
}
