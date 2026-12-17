#!/usr/bin/env node
// Release-age and config checks for the dependency policy (docs/dependency-policy.md). The cooldown
// is read from `minimumReleaseAge` in pnpm-workspace.yaml, so pnpm and these checks never disagree.
//
//   node scripts/deps/release-age.mjs npm <name> <version>     publish date of an npm version
//   node scripts/deps/release-age.mjs crate <name> <version>   publish date of a crates.io version
//   node scripts/deps/release-age.mjs crate-versions <name>    stable, non-yanked versions old enough, newest first
//   node scripts/deps/release-age.mjs action <owner/repo> <tag> GitHub release age + the commit SHA its tag points to
//   node scripts/deps/release-age.mjs prune                    drop expired minimumReleaseAgeExclude entries
//   node scripts/deps/release-age.mjs guard [<base-ref>] [--skill deps-audit|deps-update]
//       fail if the security settings were loosened vs. base (default origin/main); with --skill,
//       also fail if process files other than that skill's own SKILL.md changed, and for
//       deps-update if cooldown exceptions were added
//
// npm/crate/action print "<published> <age in days> ok|too-new …" and exit 0 when old enough,
// 3 when too new. Inputs are validated and URL-encoded: names, versions and tags come from
// third parties.
//
// The skills run a copy of this script taken from origin/main (so a PR branch cannot weaken its
// own checks) with DEPS_REPO_ROOT pointing at the checkout.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.DEPS_REPO_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workspaceFile = join(root, 'pnpm-workspace.yaml');
const lf = (text) => text.replace(/\r\n/g, '\n');
const workspace = lf(readFileSync(workspaceFile, 'utf8'));
const ageMinutes = (yaml) => Number(/^minimumReleaseAge:\s*(\d+)\s*$/m.exec(yaml)?.[1]);
const minutes = ageMinutes(workspace);
if (!minutes) throw new Error('minimumReleaseAge not found in pnpm-workspace.yaml');
const cooldownMs = minutes * 60_000;
const UA = { 'User-Agent': 'banaan-dependency-policy (release-age check)' };

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
const CRATE = /^[A-Za-z0-9_-]+$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const EXCLUDE = new RegExp(`^(${NPM_NAME.source.slice(1, -1)})@(${SEMVER.source.slice(1, -1)})$`);

function check(value, pattern, what) {
  if (typeof value !== 'string' || !pattern.test(value)) {
    console.error(`release-age: invalid ${what}: ${JSON.stringify(value)}`);
    process.exit(2);
  }
  return value;
}

async function json(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}
const ghApi = (path, jq) => execFileSync('gh', ['api', path, '--jq', jq], { encoding: 'utf8' }).trim();

async function npmPublished(name, version) {
  check(name, NPM_NAME, 'npm package name');
  check(version, SEMVER, 'version');
  const doc = await json(`https://registry.npmjs.org/${name.replaceAll('/', '%2F')}`);
  // `time` also has keys such as "created" and "modified": only accept a real, published version.
  if (!doc.versions?.[version] || !doc.time?.[version]) throw new Error(`npm: ${name}@${version} is not a published version`);
  return doc.time[version];
}
async function cratePublished(name, version) {
  check(name, CRATE, 'crate name');
  check(version, SEMVER, 'version');
  const { version: v } = await json(`https://crates.io/api/v1/crates/${encodeURIComponent(name)}/${encodeURIComponent(version)}`);
  if (v.num !== version || v.yanked) throw new Error(`crates.io: ${name}@${version} is missing or yanked`);
  return v.created_at;
}

const isOld = (published) => Date.now() - Date.parse(published) >= cooldownMs;
function report(published, extra = '') {
  const days = ((Date.now() - Date.parse(published)) / 86_400_000).toFixed(1);
  console.log(`${published} ${days} ${isOld(published) ? 'ok' : 'too-new'}${extra}`);
  process.exit(isOld(published) ? 0 : 3);
}

function action(repo, tag) {
  check(repo, REPO, 'repository');
  check(tag, /^[A-Za-z0-9._+-]+$/, 'tag');
  const t = encodeURIComponent(tag);
  const [tagName, published, immutable] = ghApi(`repos/${repo}/releases/tags/${t}`, '[.tag_name, .published_at, (.immutable // false)] | @tsv').split('\t');
  if (tagName !== tag) throw new Error(`release lookup returned ${tagName}, not ${tag}`);
  // Resolve the tag to its commit (annotated tags point at a tag object first).
  let [type, sha] = ghApi(`repos/${repo}/git/ref/tags/${t}`, '[.object.type, .object.sha] | @tsv').split('\t');
  if (type === 'tag') sha = ghApi(`repos/${repo}/git/tags/${sha}`, '.object.sha');
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`could not resolve ${tag} to a commit`);
  // A tag can be moved after its release was published; an immutable release cannot.
  report(published, ` ${sha} ${immutable === 'true' ? 'immutable' : 'mutable-tag'}`);
}

function excludeBlock(lines) {
  const start = lines.findIndex((l) => /^minimumReleaseAgeExclude:/.test(l));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && /^\s+(#|- )/.test(lines[end])) end++;
  return { start, end };
}
const entryOf = (line) => /^\s+- '?([^'\s]+)'?\s*$/.exec(line)?.[1];

async function prune() {
  const lines = workspace.split('\n');
  const block = excludeBlock(lines);
  if (!block) return console.log('no minimumReleaseAgeExclude block');
  // Groups: leading comment lines followed by their entries.
  const groups = [];
  for (const line of lines.slice(block.start + 1, block.end)) {
    const last = groups.at(-1);
    if (/^\s+#/.test(line) && (!last || last.items.length)) groups.push({ comments: [line], items: [] });
    else if (/^\s+#/.test(line)) last.comments.push(line);
    else (last ?? groups[groups.push({ comments: [], items: [] }) - 1]).items.push(line);
  }
  const removed = [];
  for (const g of groups) {
    g.keep = [];
    for (const item of g.items) {
      const m = EXCLUDE.exec(entryOf(item) ?? '');
      if (!m) throw new Error(`minimumReleaseAgeExclude entry is not an exact name@version: ${item.trim()}`);
      if (isOld(await npmPublished(m[1], m[2]))) removed.push(m[0]);
      else g.keep.push(item);
    }
  }
  const body = groups.filter((g) => g.keep.length).flatMap((g) => [...g.comments, ...g.keep]);
  const head = body.length ? 'minimumReleaseAgeExclude:' : 'minimumReleaseAgeExclude: []';
  writeFileSync(workspaceFile, [...lines.slice(0, block.start), head, ...body, ...lines.slice(block.end)].join('\n'));
  console.log(removed.length ? `removed ${removed.length}: ${removed.join(', ')}` : 'nothing expired');
  const left = body.filter((l) => !/^\s+#/.test(l)).length;
  if (left) console.log(`${left} exception(s) still active; report them in the PR`);
}

// Mechanical guard (policy §9): the skills may never loosen these settings.
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const PROCESS_FILES = /^(scripts\/deps\/|\.claude\/|docs\/dependency-policy\.md$|CLAUDE\.md$|\.npmrc$|\.github\/CODEOWNERS$)/;

function guard(base = 'origin/main', skill) {
  if (skill && !['deps-audit', 'deps-update'].includes(skill)) check(skill, /^$/, 'skill');
  // `base` is a git ref, or (for testing) a path to another pnpm-workspace.yaml.
  const fromFile = existsSync(base);
  const before = lf(fromFile ? readFileSync(base, 'utf8') : git('show', `${base}:pnpm-workspace.yaml`));
  const problems = [];
  // Settings that only ever loosen the policy: none may be added.
  for (const key of ['trustPolicyExclude', 'trustPolicyIgnoreAfter', 'dangerouslyAllowAllBuilds', 'minimumReleaseAgeIgnoreMissingTime']) {
    const re = new RegExp(`^${key}:`, 'm');
    if (re.test(workspace) && !re.test(before)) problems.push(`${key} added`);
  }
  const registries = (y) => [...y.matchAll(/^\s*['"]?(?:@[^:\s]+:)?registry['"]?\s*:.*$/gm)].map((m) => m[0].trim()).join('\n');
  if (registries(workspace) !== registries(before)) problems.push('registry settings changed');
  const prev = ageMinutes(before);
  if (prev && !(minutes >= prev)) problems.push(`minimumReleaseAge lowered or removed (${prev} → ${minutes})`);
  const trust = (y) => /^trustPolicy:\s*(\S+)/m.exec(y)?.[1];
  if (trust(before) && trust(workspace) !== trust(before)) problems.push(`trustPolicy changed (${trust(before)} → ${trust(workspace)})`);
  const builds = (y) => /^allowBuilds:\n((?:[ \t]+.*\n)*)/m.exec(y)?.[1] ?? '';
  if (!builds(workspace) && /^allowBuilds:/m.test(workspace)) problems.push('allowBuilds could not be parsed');
  const allowed = (y) => new Set([...builds(y).matchAll(/^\s+'?([^':]+)'?:\s*true/gm)].map((m) => m[1]));
  for (const pkg of allowed(workspace)) if (!allowed(before).has(pkg)) problems.push(`allowBuilds newly allows ${pkg}`);
  const lines = workspace.split('\n');
  const block = excludeBlock(lines);
  for (const line of block ? lines.slice(block.start + 1, block.end) : []) {
    if (/^\s+#/.test(line)) continue;
    if (!EXCLUDE.test(entryOf(line) ?? '')) problems.push(`minimumReleaseAgeExclude entry without an exact version: ${line.trim()}`);
  }
  if (skill === 'deps-update') {
    const entries = (y) => {
      const ls = y.split('\n');
      const blk = excludeBlock(ls);
      return new Set(blk ? ls.slice(blk.start + 1, blk.end).map(entryOf).filter(Boolean) : []);
    };
    const old = entries(before);
    for (const e of entries(workspace)) if (!old.has(e)) problems.push(`deps-update added a cooldown exception: ${e}`);
  }
  if (!fromFile && git('diff', '--name-only', base, '--', '.npmrc').trim()) problems.push('.npmrc changed');
  if (skill && !fromFile) {
    // Self-learning limit (policy §9): only the running skill's own SKILL.md may change.
    const changed = [...git('diff', '--name-only', base).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')].filter(Boolean);
    // deps-update may move the osv-scanner pin (policy §2), but nothing else in that file.
    const pinOnly = (file) =>
      skill === 'deps-update' &&
      file === 'scripts/deps/osv-scanner.mjs' &&
      git('diff', '-U0', base, '--', file)
        .split('\n')
        .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l))
        .every((l) => /^[+-](const VERSION = '\d+\.\d+\.\d+'; \/\/ released \d{4}-\d\d-\d\d|  (linux|darwin|windows)_(amd64|arm64): '[0-9a-f]{64}',)$/.test(l));
    for (const file of changed) {
      if (PROCESS_FILES.test(file) && file !== `.claude/skills/${skill}/SKILL.md` && !pinOnly(file)) {
        problems.push(`process file changed (propose it in the PR instead): ${file}`);
      }
    }
  }
  if (problems.length) {
    console.error(`guard: security settings loosened vs. ${base}:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`guard: ok (vs. ${base})`);
}

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'npm') report(await npmPublished(a, b));
else if (cmd === 'crate') report(await cratePublished(a, b));
else if (cmd === 'action') action(a, b);
else if (cmd === 'crate-versions') {
  check(a, CRATE, 'crate name');
  const { versions } = await json(`https://crates.io/api/v1/crates/${encodeURIComponent(a)}/versions`);
  for (const v of versions) if (!v.yanked && !v.num.includes('-') && isOld(v.created_at)) console.log(`${v.num} ${v.created_at}`);
} else if (cmd === 'prune') await prune();
else if (cmd === 'guard') {
  const args = process.argv.slice(3);
  const i = args.indexOf('--skill');
  const skill = i >= 0 ? args.splice(i, 2)[1] : undefined;
  guard(args[0], skill);
}
else {
  console.error('usage: release-age.mjs npm|crate|crate-versions|action|prune|guard …');
  process.exit(2);
}
