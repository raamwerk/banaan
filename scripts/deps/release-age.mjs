#!/usr/bin/env node
// Release-age and config checks for the dependency policy (docs/dependency-policy.md). The cooldown
// is read from `minimumReleaseAge` in pnpm-workspace.yaml, so pnpm and these checks never disagree.
//
//   node scripts/deps/release-age.mjs npm <name> <version>     publish date of an npm version
//   node scripts/deps/release-age.mjs crate <name> <version>   publish date of a crates.io version
//   node scripts/deps/release-age.mjs crate-versions <name>    stable, non-yanked versions old enough, newest first
//   node scripts/deps/release-age.mjs action <owner/repo> <tag> GitHub release age + the commit SHA its tag points to
//   node scripts/deps/release-age.mjs prune                    drop expired minimumReleaseAgeExclude entries
//   node scripts/deps/release-age.mjs guard [<base-ref>] [--skill deps --mode audit|update]
//       fail if the security settings were loosened vs. base (default origin/main) or a new cooldown
//       exception is not a verified fix of a High/Critical advisory that affects base (needs `gh`);
//       with --skill (base must be origin/main, branch deps/<mode>), also fail if process files
//       other than the skill's own SKILL.md changed (update mode may move the osv-scanner pin)
//
// npm/crate/action print "<published> <age in days> ok|too-new …" and exit 0 when old enough,
// 3 when too new. Inputs are validated and URL-encoded: names, versions and tags come from
// third parties.
//
// The skills run a copy of this script taken from origin/main (so a PR branch cannot weaken its
// own checks) with DEPS_REPO_ROOT pointing at the checkout.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
function die(what, value) {
  console.error(`release-age: invalid ${what}: ${JSON.stringify(value)}`);
  process.exit(2);
}

async function json(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}
// Always github.com: GH_HOST or a gh config must not be able to answer these lookups.
const ghApi = (path, jq) => execFileSync('gh', ['api', '--hostname', 'github.com', path, '--jq', jq], { encoding: 'utf8' }).trim();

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

// Strict reader for minimumReleaseAgeExclude. Only the form this file uses is accepted: `key: []`, or
// `key:` followed by `  - name@version` items (two spaces, optionally single-quoted) and comments.
// Every other YAML form pnpm would also read (flow lists, items at the key's indent, quoted or
// repeated keys, inline comments, stray lines) is an error, so the guard fails closed instead of
// overlooking an entry. Items are grouped under the comment lines right above them.
function parseExclude(yaml) {
  const lines = yaml.split('\n');
  const keys = lines.flatMap((l, i) => (/minimumReleaseAgeExclude/.test(l) && !/^\s*#/.test(l) ? [i] : []));
  if (!keys.length) return { lines, block: null, groups: [], errors: [] };
  const start = keys[0];
  const errors = [];
  if (keys.length > 1) errors.push('minimumReleaseAgeExclude appears more than once');
  const head = /^minimumReleaseAgeExclude:(\s*\[\])?\s*$/.exec(lines[start]);
  if (!head) errors.push(`minimumReleaseAgeExclude must be a block list or []: ${lines[start].trim()}`);
  // The block runs to the next top-level key; blank lines and top-level comments before that key
  // belong to it.
  let end = start + 1;
  while (end < lines.length && !/^[^\s#-]/.test(lines[end])) end++;
  while (end > start + 1 && /^(#.*)?\s*$/.test(lines[end - 1])) end--;
  const groups = [];
  let group = null;
  for (const line of lines.slice(start + 1, end)) {
    if (/^\s*$/.test(line)) {
      group = null;
      continue;
    }
    if (/^\s*#/.test(line)) {
      if (!group || group.items.length) groups.push((group = { comments: [], items: [] }));
      group.comments.push(line);
      continue;
    }
    const entry = /^ {2}- '?([^'\s]+)'?\s*$/.exec(line)?.[1];
    if (!entry || !EXCLUDE.test(entry)) {
      errors.push(`minimumReleaseAgeExclude line is not "  - name@version": ${line.trim()}`);
      continue;
    }
    if (head?.[1]) errors.push(`minimumReleaseAgeExclude is [] but has items: ${entry}`);
    if (!group) groups.push((group = { comments: [], items: [] }));
    group.items.push({ line, entry });
  }
  return { lines, block: { start, end }, groups, errors };
}

async function prune() {
  const { lines, block, groups, errors } = parseExclude(workspace);
  if (!block) return console.log('no minimumReleaseAgeExclude block');
  if (errors.length) throw new Error(errors.join('; '));
  const removed = [];
  for (const g of groups) {
    g.keep = [];
    for (const { line, entry } of g.items) {
      const m = EXCLUDE.exec(entry);
      if (isOld(await npmPublished(m[1], m[2]))) removed.push(m[0]);
      else g.keep.push(line);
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
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
// Case-insensitive: on Windows and macOS git checks `.CLAUDE/x` out into the real `.claude/`.
const PROCESS_FILES = /^(scripts\/deps\/|\.claude\/|docs\/dependency-policy\.md$|CLAUDE\.md$|\.github\/CODEOWNERS$)|(^|\/)(\.npmrc|\.?pnpmfile\.[cm]?[jt]s)$|.\/pnpm-workspace\.yaml$/i;

// Versions and GitHub's npm ranges (`>= 8.0.0, < 8.23.0`). Anything else throws: callers fail closed.
function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(v);
  if (!m) throw new Error(`cannot parse version ${JSON.stringify(v)}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4]];
}
function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let k = 0; k < 3; k++) if (x[k] !== y[k]) return x[k] - y[k];
  if (x[3] === y[3]) return 0;
  if (x[3] === undefined) return 1;
  if (y[3] === undefined) return -1;
  return x[3].localeCompare(y[3], 'en', { numeric: true });
}
function inRange(version, range) {
  return range.split(',').every((part) => {
    const m = /^\s*(<=|>=|<|>|=)\s*(\S+)\s*$/.exec(part);
    if (!m) throw new Error(`cannot parse range ${JSON.stringify(range)}`);
    const c = compareVersions(version, m[2]);
    return { '<': c < 0, '<=': c <= 0, '>': c > 0, '>=': c >= 0, '=': c === 0 }[m[1]];
  });
}
// Installed packages of a pnpm v9 lockfile, read only from its `packages:` and `snapshots:`
// sections (in every YAML document of the file): `versions` maps name → versions, and `snapshots`
// lists each snapshot with its direct (and optional) dependencies, name → version.
function readLockfile(text) {
  const versions = new Map();
  const snapshots = [];
  let section = null;
  let current = null;
  let inDeps = false;
  for (const line of lf(text).split('\n')) {
    if (/^\S/.test(line)) {
      section = /^(packages|snapshots):\s*$/.exec(line)?.[1] ?? null;
      current = null;
      continue;
    }
    if (!section) continue;
    // Fail closed on spellings this reader would misattribute (double-quoted or escaped keys).
    if (/["\\]/.test(line)) throw new Error(`pnpm-lock.yaml ${section}: double quotes or backslashes in ${line.trim()}`);
    const key = /^ {2}'?((?:@[^@\s'/]+\/)?[^@\s'/]+)@(\d+\.\d+\.\d+[^\s(':]*)/.exec(line);
    if (!key && /^ {2}\S/.test(line)) throw new Error(`pnpm-lock.yaml ${section}: unreadable key ${line.trim()}`);
    if (key) {
      if (!versions.has(key[1])) versions.set(key[1], new Set());
      versions.get(key[1]).add(key[2]);
      current = section === 'snapshots' ? { name: key[1], version: key[2], deps: new Map() } : null;
      if (current) snapshots.push(current);
      inDeps = false;
    } else if (current && /^ {4}\S/.test(line)) {
      inDeps = /^ {4}(dependencies|optionalDependencies):\s*$/.test(line);
    } else if (current && inDeps) {
      const dep = /^ {6}'?((?:@[^@\s'/]+\/)?[^@\s'/:]+)'?: (\S+)\s*$/.exec(line);
      if (!dep) continue;
      // `npm:real-name@1.2.3` aliases resolve to the real package; peer suffixes `(…)` are dropped.
      const alias = /^npm:((?:@[^@/]+\/)?[^@]+)@(.+)$/.exec(dep[2]);
      current.deps.set(alias ? alias[1] : dep[1], (alias ? alias[2] : dep[2]).replace(/\(.*$/, ''));
    }
  }
  return { versions, snapshots };
}

// pnpm reads pnpm-workspace.yaml as YAML, the guard reads it as text. So that both always see the
// same settings, the file must keep a canonical form: no characters YAML treats as line breaks or
// escapes, no anchors, aliases, tags, flow collections or complex keys, and only known top-level
// keys, each once. Anything else is an error.
const TOP_KEYS = ['packages', 'allowBuilds', 'minimumReleaseAge', 'minimumReleaseAgeExclude', 'trustPolicy', 'overrides', 'patchedDependencies'];
function canonicalProblems(text) {
  const problems = [];
  if (/[\r\t\u0085\u2028\u2029\ufeff]/.test(text)) problems.push('pnpm-workspace.yaml contains a lone CR, tab, BOM or Unicode line break');
  const seen = new Set();
  text.split('\n').forEach((line, n) => {
    if (/^\s*(#.*)?$/.test(line) || line === 'minimumReleaseAgeExclude: []') return;
    const at = `pnpm-workspace.yaml line ${n + 1}`;
    if (/["\\]/.test(line)) problems.push(`${at}: double quotes and backslashes are not allowed`);
    if (/[{}[\]]|(^\s*|[:-]\s+)[&*!|>%@`]|^\s*[?<]/.test(line.replace(/'[^']*'/g, "''"))) {
      problems.push(`${at}: YAML anchors, aliases, tags, flow collections, block scalars and complex keys are not allowed`);
    }
    if (/^\S/.test(line)) {
      const key = /^([A-Za-z][A-Za-z0-9]*):( |$)/.exec(line)?.[1];
      if (!key || !TOP_KEYS.includes(key)) problems.push(`${at}: top-level key not allowed: ${line.trim()}`);
      else if (seen.has(key)) problems.push(`${at}: ${key} appears twice`);
      else seen.add(key);
    }
  });
  return problems;
}

// Strict reader for allowBuilds, like parseExclude: the block runs to the next top-level key (blank
// lines and comments may sit inside it, as YAML allows), and every other line is exactly
// `  name: true|false` (name optionally `@version`, optionally single-quoted), each name once.
// YAML spellings such as `True` or `'true'` are errors, not "not true".
function parseAllowBuilds(yaml) {
  const lines = yaml.split('\n');
  const start = lines.findIndex((l) => /^allowBuilds:/.test(l));
  const map = new Map();
  if (start < 0) return { map, errors: [] };
  const errors = [];
  if (!/^allowBuilds:\s*$/.test(lines[start])) errors.push(`allowBuilds must be a block mapping: ${lines[start].trim()}`);
  const entry = new RegExp(`^ {2}('?)(${NPM_NAME.source.slice(1, -1)}(?:@${SEMVER.source.slice(1, -1)})?)\\1: (true|false)$`);
  for (let n = start + 1; n < lines.length && !/^[^\s#-]/.test(lines[n]); n++) {
    if (/^\s*(#.*)?$/.test(lines[n])) continue;
    const m = entry.exec(lines[n]);
    if (!m) errors.push(`allowBuilds line is not "  name: true|false": ${lines[n].trim()}`);
    else if (map.has(m[2])) errors.push(`allowBuilds lists ${m[2]} twice`);
    else map.set(m[2], m[3] === 'true');
  }
  return { map, errors };
}

// npm dependency ranges, only the common forms (`1.2.3`, `^1.2.3`, `~1.2.3`, `>=`/`<` comparators,
// `||`); anything else throws, so a caller fails closed.
function satisfies(version, range) {
  return range.split('||').some((alt) => {
    const parts = alt.trim().split(/\s+/);
    if (!parts[0]) throw new Error(`unsupported range ${JSON.stringify(range)}`);
    return parts.every((p) => {
      const m = /^(\^|~|>=|<=|>|<|=)?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(p);
      if (!m) throw new Error(`unsupported range ${JSON.stringify(range)}`);
      const [maj, min, pat] = parseVersion(m[2]);
      if (m[1] === '^') {
        const upper = maj > 0 ? `${maj + 1}.0.0` : min > 0 ? `0.${min + 1}.0` : `0.0.${pat + 1}`;
        return compareVersions(version, m[2]) >= 0 && compareVersions(version, upper) < 0;
      }
      if (m[1] === '~') return compareVersions(version, m[2]) >= 0 && compareVersions(version, `${maj}.${min + 1}.0`) < 0;
      return inRange(version, `${m[1] && m[1] !== '=' ? m[1] : '='} ${m[2]}`);
    });
  });
}

// A new cooldown exception must be a security fix (policy §3). Its group holds only that one entry,
// under the comment `# security fix <GHSA>[ for <package>], adopted <date>; remove after <date>`.
// The version is a release (no prerelease) that the branch's lockfile installs. The GHSA must be
// GitHub-reviewed, not withdrawn, High or Critical, and name the npm package: the excepted one, or,
// after `for`, a package the excepted parent depends on directly. The base lockfile must hold a
// vulnerable version of that package, so an exception only ever fixes what `main` already has,
// never something an update introduced. An entry for the vulnerable package itself must be patched
// (same major as a first patched version, at or above it, outside every vulnerable range). A parent
// entry must, in the branch's lockfile, depend directly on a non-vulnerable version of the package,
// and some version of that parent must pull a vulnerable one in on `main`. The branch's lockfile is
// written by the agent the guard checks, so that dependency is also confirmed against the parent's
// manifest on the npm registry: it must declare the package, in a range the locked version meets.
// Whether the code ships to users cannot be checked here: the PR and its appsec review cover that.
const EXCEPTION_COMMENT = new RegExp(
  `^\\s*# security fix (GHSA(?:-[0-9a-z]{4}){3})(?: for (${NPM_NAME.source.slice(1, -1)}))?, adopted \\d{4}-\\d\\d-\\d\\d; remove after \\d{4}-\\d\\d-\\d\\d\\s*$`,
);
async function exceptionProblem(entry, group, baseLock, headLock) {
  const fail = (why) => `cooldown exception ${entry}: ${why}`;
  if (group.items.length !== 1) return fail('must be the only entry under its "# security fix …" comment');
  const tags = group.comments.map((c) => EXCEPTION_COMMENT.exec(c)).filter(Boolean);
  if (tags.length !== 1) return fail('needs exactly one "# security fix GHSA-…[ for <package>], adopted …; remove after …" comment');
  const [, ghsa, forPkg] = tags[0];
  const [, name, version] = EXCLUDE.exec(entry);
  if (/[-+]/.test(version)) return fail('prerelease and build versions are never excepted');
  if (!headLock.versions.get(name)?.has(version)) return fail(`the branch's pnpm-lock.yaml does not install ${entry}`);
  if (forPkg === name) return fail(`"for ${forPkg}" names the excepted package itself; leave "for" out`);
  let adv;
  try {
    adv = JSON.parse(
      ghApi(
        `advisories/${ghsa}`,
        '{id: .ghsa_id, type, severity, withdrawn: .withdrawn_at, vulns: [.vulnerabilities[] | select(.package.ecosystem == "npm") | {name: .package.name, range: .vulnerable_version_range, fixed: .first_patched_version}]}',
      ),
    );
  } catch {
    return fail(`could not look up ${ghsa} (gh api advisories/${ghsa})`);
  }
  if (adv.id !== ghsa) return fail(`lookup of ${ghsa} returned ${adv.id}`);
  if (adv.type !== 'reviewed') return fail(`${ghsa} is not GitHub-reviewed (${adv.type})`);
  if (adv.withdrawn) return fail(`${ghsa} was withdrawn`);
  if (!['high', 'critical'].includes(adv.severity)) return fail(`${ghsa} is ${adv.severity}, not High or Critical`);
  const pkg = forPkg ?? name;
  const vulns = adv.vulns.filter((v) => v.name === pkg && typeof v.range === 'string');
  if (!vulns.length) return fail(`${ghsa} does not name the npm package ${pkg}`);
  try {
    const vulnerable = (v) => vulns.some((x) => inRange(v, x.range));
    const onBase = [...(baseLock.versions.get(pkg) ?? [])].filter(vulnerable);
    if (!onBase.length) return fail(`the base lockfile has no vulnerable ${pkg}, so ${ghsa} does not affect it`);
    if (!forPkg) {
      if (vulnerable(version)) return fail(`${version} is itself vulnerable to ${ghsa}`);
      const patched = vulns.some((x) => typeof x.fixed === 'string' && parseVersion(x.fixed)[0] === parseVersion(version)[0] && compareVersions(version, x.fixed) >= 0);
      if (!patched) return fail(`${version} is not at or above a first patched version of ${ghsa} in its major`);
    } else {
      const now = headLock.snapshots.filter((s) => s.name === name && s.version === version && s.deps.has(forPkg));
      if (!now.length || now.some((s) => vulnerable(s.deps.get(forPkg)))) {
        return fail(`in the branch's lockfile ${entry} does not depend directly on a fixed ${forPkg}`);
      }
      if (!baseLock.snapshots.some((s) => s.name === name && s.deps.has(forPkg) && vulnerable(s.deps.get(forPkg)))) {
        return fail(`on the base, no version of ${name} pulls in a vulnerable ${forPkg}`);
      }
      const manifest = await json(`https://registry.npmjs.org/${name.replaceAll('/', '%2F')}/${encodeURIComponent(version)}`);
      if (manifest.name !== name || manifest.version !== version) return fail('the npm registry returned a different package');
      const declared = manifest.dependencies?.[forPkg] ?? manifest.optionalDependencies?.[forPkg];
      if (typeof declared !== 'string') return fail(`its npm manifest does not depend on ${forPkg}`);
      for (const s of now) {
        if (!satisfies(s.deps.get(forPkg), declared)) return fail(`the locked ${forPkg} ${s.deps.get(forPkg)} is outside the declared range ${declared}`);
      }
    }
  } catch (e) {
    return fail(e.message);
  }
  return null;
}

// Files pnpm reads besides pnpm-workspace.yaml that can change its settings or hooks: `.npmrc` and
// pnpmfiles (`.pnpmfile.cjs`/`.mjs`; their `updateConfig` hook can switch the cooldown off without
// `pnpm config get` showing it). None may appear or change.
const PNPM_CONFIG_FILES = /(^|\/)(\.npmrc|\.?pnpmfile\.[cm]?[jt]s)$/i;

// The osv-scanner pin (update mode may move it): VERSION and every SHA256 line.
function readPin(text) {
  const t = lf(text);
  const [, version, date] = /^const VERSION = '(\d+\.\d+\.\d+)'; \/\/ released (\d{4}-\d\d-\d\d)$/m.exec(t) ?? [];
  const sha = Object.fromEntries([...t.matchAll(/^ {2}((?:linux|darwin|windows)_(?:amd64|arm64)): '([0-9a-f]{64})',$/gm)].map((m) => [m[1], m[2]]));
  return { version, date, sha };
}
// A moved pin must name a newer osv-scanner release that is old enough, with every checksum equal
// to that release's own osv-scanner_SHA256SUMS: the guard checks the content, not only the form.
async function pinProblem(nowText, baseText) {
  const now = readPin(nowText);
  const was = readPin(baseText);
  if (!now.version || !was.version) return 'osv-scanner pin unreadable';
  if (now.version === was.version && JSON.stringify(now.sha) === JSON.stringify(was.sha)) return null;
  if (compareVersions(now.version, was.version) <= 0) return `osv-scanner pin ${was.version} → ${now.version} is not newer`;
  if (Object.keys(now.sha).join() !== Object.keys(was.sha).join()) return 'osv-scanner pin lists different platforms';
  let release;
  try {
    release = JSON.parse(
      ghApi(
        `repos/google/osv-scanner/releases/tags/v${now.version}`,
        '{published_at, prerelease, draft, assets: [.assets[] | {name, updated_at, browser_download_url}]}',
      ),
    );
  } catch {
    return `osv-scanner v${now.version}: release not found on github.com`;
  }
  if (release.prerelease !== false || release.draft !== false) return `osv-scanner v${now.version} is a prerelease or draft`;
  if (!isOld(release.published_at)) return `osv-scanner v${now.version} is younger than the cooldown`;
  if (now.date !== release.published_at.slice(0, 10)) return `osv-scanner pin date ${now.date} is not the release date ${release.published_at.slice(0, 10)}`;
  // Releases are mutable: the checksum file and every pinned binary must also be unchanged for the
  // whole cooldown, so a replaced asset waits like a new release.
  const assetName = (platform) => `osv-scanner_${platform}${platform.startsWith('windows_') ? '.exe' : ''}`;
  const asset = (name) => release.assets.find((a) => a.name === name);
  for (const name of ['osv-scanner_SHA256SUMS', ...Object.keys(now.sha).map(assetName)]) {
    if (!asset(name)) return `osv-scanner v${now.version}: asset ${name} missing`;
    if (!isOld(asset(name).updated_at)) return `osv-scanner v${now.version}: asset ${name} changed within the cooldown`;
  }
  const sumsUrl = `https://github.com/google/osv-scanner/releases/download/v${now.version}/osv-scanner_SHA256SUMS`;
  if (asset('osv-scanner_SHA256SUMS').browser_download_url !== sumsUrl) return 'osv-scanner SHA256SUMS asset has an unexpected URL';
  let text;
  try {
    const res = await fetch(sumsUrl, { headers: UA });
    if (!res.ok) return `osv-scanner SHA256SUMS: HTTP ${res.status}`;
    text = lf(await res.text());
  } catch (e) {
    return `osv-scanner SHA256SUMS: ${e.message}`;
  }
  const sums = Object.fromEntries([...text.matchAll(/^([0-9a-f]{64}) {1,2}\*?(osv-scanner_[\w.]+)$/gm)].map((m) => [m[2], m[1]]));
  for (const [platform, sha] of Object.entries(now.sha)) {
    if (sums[assetName(platform)] !== sha) return `osv-scanner pin ${platform} does not match the release's SHA256SUMS`;
  }
  return null;
}

async function guard(base, skill, mode) {
  // `base` is a git ref, or (for testing, never with --skill) a path to another pnpm-workspace.yaml
  // with the base pnpm-lock.yaml next to it.
  const fromFile = existsSync(base);
  if (skill !== undefined) {
    check(skill, /^deps$/, 'skill');
    check(mode, /^(audit|update)$/, 'mode');
    const at = (ref) => {
      try {
        return git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`).trim();
      } catch {
        return null;
      }
    };
    const main = at('origin/main');
    if (fromFile || !main || at(base) !== main) die('base (with --skill it must be origin/main)', base);
    // The mode decides what may change (the osv-scanner pin), so it must match the branch.
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
    const BRANCHES = { audit: /^deps\/audit(-\d{8})?$/, update: /^deps\/update(-\d{8})?$/ };
    if (!BRANCHES[mode].test(branch)) die(`branch for --mode ${mode}`, branch);
  } else if (mode !== undefined) die('mode (only with --skill)', mode);
  const before = lf(fromFile ? readFileSync(base, 'utf8') : git('show', `${base}:pnpm-workspace.yaml`));
  const problems = canonicalProblems(workspace);
  // Settings that only ever loosen the policy: none may be added.
  for (const key of ['trustPolicyExclude', 'trustPolicyIgnoreAfter', 'dangerouslyAllowAllBuilds', 'minimumReleaseAgeIgnoreMissingTime']) {
    const re = new RegExp(`^${key}:`, 'm');
    if (re.test(workspace) && !re.test(before)) problems.push(`${key} added`);
  }
  const registries = (y) => [...y.matchAll(/^\s*['"]?(?:@[^:\s]+:)?registry['"]?\s*:.*$/gm)].map((m) => m[0].trim()).join('\n');
  if (registries(workspace) !== registries(before)) problems.push('registry settings changed');
  const prev = ageMinutes(before);
  if (prev && !(minutes >= prev)) problems.push(`minimumReleaseAge lowered or removed (${prev} → ${minutes})`);
  // A huge value overflows inside pnpm and switches the cooldown off, so raising it is bounded too
  // (one year), and the skill may not change it at all.
  if (!Number.isSafeInteger(minutes) || minutes > 525_600) problems.push(`minimumReleaseAge out of range (${minutes}; at most 525600)`);
  if (skill && minutes !== prev) problems.push(`minimumReleaseAge changed (${prev} → ${minutes})`);
  const trust = (y) => /^trustPolicy:\s*(\S+)/m.exec(y)?.[1];
  if (trust(before) && trust(workspace) !== trust(before)) problems.push(`trustPolicy changed (${trust(before)} → ${trust(workspace)})`);
  const buildsNow = parseAllowBuilds(workspace);
  const buildsThen = parseAllowBuilds(before);
  problems.push(...buildsNow.errors);
  if (buildsThen.errors.length) problems.push(`base allowBuilds unreadable: ${buildsThen.errors.join('; ')}`);
  for (const [pkg, on] of buildsNow.map) if (on && buildsThen.map.get(pkg) !== true) problems.push(`allowBuilds newly allows ${pkg}`);
  const now = parseExclude(workspace);
  const then = parseExclude(before);
  problems.push(...now.errors);
  if (then.errors.length) problems.push(`base minimumReleaseAgeExclude unreadable: ${then.errors.join('; ')}`);
  const old = new Set(then.groups.flatMap((g) => g.items.map((i) => i.entry)));
  let baseLock;
  let headLock;
  for (const g of now.groups) {
    for (const { entry } of g.items) {
      if (old.has(entry)) continue;
      try {
        baseLock ??= readLockfile(fromFile ? readFileSync(join(dirname(base), 'pnpm-lock.yaml'), 'utf8') : git('show', `${base}:pnpm-lock.yaml`));
        headLock ??= readLockfile(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'));
      } catch (e) {
        problems.push(`cooldown exception ${entry}: ${e.message}`);
        continue;
      }
      const problem = await exceptionProblem(entry, g, baseLock, headLock);
      if (problem) problems.push(problem);
    }
  }
  // pnpm config outside pnpm-workspace.yaml: nothing may appear or change (tracked, untracked or
  // ignored). Paths are read NUL-separated, so git never quotes or escapes them.
  const lockNow = readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8');
  if (/pnpmfileChecksum/.test(lockNow)) problems.push('pnpm-lock.yaml records a pnpmfile (pnpmfileChecksum)');
  // Root files by listing the directory, so any spelling (`.PNPMFILE.CJS`) is found on every OS.
  const rootConfig = readdirSync(root).filter((f) => PNPM_CONFIG_FILES.test(f));
  const paths = (...args) => git(...args).split('\0').filter(Boolean);
  if (fromFile) {
    for (const f of rootConfig) problems.push(`${f} present`);
  } else {
    const candidates = new Set(
      [
        ...rootConfig,
        ...paths('ls-files', '-z', '--cached', '--others', '--exclude-standard'),
        ...paths('ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'),
        ...paths('ls-tree', '-r', '-z', '--name-only', base),
      ].filter((f) => PNPM_CONFIG_FILES.test(f)),
    );
    for (const f of candidates) {
      let then = null;
      try {
        then = lf(git('show', `${base}:${f}`));
      } catch {}
      const now = existsSync(join(root, f)) ? lf(readFileSync(join(root, f), 'utf8')) : null;
      if (now !== then) problems.push(`${f} added, changed or removed`);
    }
  }
  if (skill && !fromFile) {
    // The guard reads the working tree; with --skill that must be exactly what gets pushed.
    if (git('status', '--porcelain', '-z').length) problems.push('uncommitted changes: commit first, then run the guard on the clean branch');
    // skip-worktree / assume-unchanged hide a committed change from `git status`.
    // The files read above must be byte-equal (after git's own filters) to what HEAD commits, so
    // a stale stat cache or an fsmonitor cannot hide an edit either.
    for (const f of ['pnpm-workspace.yaml', 'pnpm-lock.yaml', 'package.json', 'scripts/deps/osv-scanner.mjs']) {
      let same = false;
      try {
        same = git('hash-object', '--', f).trim() === git('rev-parse', `HEAD:${f}`).trim();
      } catch {}
      if (!same) problems.push(`${f} differs from HEAD`);
    }
    const hidden = paths('ls-files', '-v', '-z').filter((e) => /^(S|[a-z])/.test(e));
    if (hidden.length) problems.push(`files marked skip-worktree or assume-unchanged: ${hidden.map((e) => e.slice(2)).join(', ')}`);
    // Two tracked paths that differ only in case land on one file on Windows and macOS.
    const byCase = new Map();
    for (const f of paths('ls-files', '-z')) byCase.set(f.toLowerCase(), [...(byCase.get(f.toLowerCase()) ?? []), f]);
    for (const same of byCase.values()) if (same.length > 1) problems.push(`paths differ only in case: ${same.join(', ')}`);
    // Self-learning limit (policy §9): only the running skill's own SKILL.md may change. Renames
    // count as a deletion plus an addition, so moving a process file away is seen too.
    const changed = [...paths('diff', '--name-only', '--no-renames', '-z', base), ...paths('ls-files', '-z', '--others', '--exclude-standard')];
    // Update mode may move the osv-scanner pin (policy §2), but nothing else in that file: with
    // the version, date and checksums blanked out, the file must equal the base byte for byte.
    const blankPin = (text) =>
      lf(text)
        .replace(/^(const VERSION = ')\d+\.\d+\.\d+('; \/\/ released )\d{4}-\d\d-\d\d$/m, '$1<v>$2<d>')
        .replace(/^( {2}(?:linux|darwin|windows)_(?:amd64|arm64): ')[0-9a-f]{64}(',)$/gm, '$1<sha>$2');
    const PIN = 'scripts/deps/osv-scanner.mjs';
    const pinOnly = (file) => {
      if (mode !== 'update' || file !== PIN || !existsSync(join(root, file))) return false;
      return blankPin(readFileSync(join(root, file), 'utf8')) === blankPin(git('show', `${base}:${file}`));
    };
    for (const file of changed) {
      if (PROCESS_FILES.test(file) && file !== `.claude/skills/${skill}/SKILL.md` && !pinOnly(file)) {
        problems.push(`process file changed (propose it in the PR instead): ${file}`);
      }
    }
    if (changed.includes(PIN) && pinOnly(PIN)) {
      const problem = await pinProblem(readFileSync(join(root, PIN), 'utf8'), git('show', `${base}:${PIN}`));
      if (problem) problems.push(problem);
    }
  }
  // pnpm installs and runs the version in `packageManager` (or `devEngines.packageManager`): an
  // older one may not know minimumReleaseAge or trustPolicy at all. Only same-major, not lower, at
  // least 14 days old. package.json must be canonical JSON (2-space, no duplicate keys or escaped
  // names), so the value read here is the one pnpm uses.
  const readPkg = (text, where) => {
    if (text === null) return {};
    const t = lf(text);
    let parsed;
    try {
      parsed = JSON.parse(t);
    } catch {
      problems.push(`${where} package.json is not valid JSON`);
      return null;
    }
    if (`${JSON.stringify(parsed, null, 2)}\n` !== t) problems.push(`${where} package.json is not canonical (2-space JSON, no duplicate keys or escapes)`);
    return parsed;
  };
  const pkgNow = readPkg(readFileSync(join(root, 'package.json'), 'utf8'), 'root');
  const basePkgFile = join(dirname(base), 'package.json');
  const pkgWas = readPkg(fromFile ? (existsSync(basePkgFile) ? readFileSync(basePkgFile, 'utf8') : null) : git('show', `${base}:package.json`), 'base');
  for (const key of ['devEngines', 'engines']) {
    if (pkgNow && pkgWas && JSON.stringify(pkgNow[key]) !== JSON.stringify(pkgWas[key])) problems.push(`package.json ${key} changed`);
  }
  const pm = (pkg) => /^pnpm@(\d+\.\d+\.\d+)(?:\+sha\d+\.[0-9a-f]+)?$/.exec(pkg?.packageManager ?? '')?.[1];
  const pmNow = pm(pkgNow);
  const pmWas = pm(pkgWas);
  if (pmWas || pmNow || pkgNow?.packageManager !== pkgWas?.packageManager) {
    if (!pmNow || !pmWas) problems.push(`packageManager unreadable or removed (${pmWas} → ${pmNow})`);
    else if (pmNow !== pmWas) {
      if (parseVersion(pmNow)[0] !== parseVersion(pmWas)[0] || compareVersions(pmNow, pmWas) < 0) problems.push(`packageManager pnpm ${pmWas} → ${pmNow}: only same-major upgrades`);
      else {
        try {
          if (!isOld(await npmPublished('pnpm', pmNow))) problems.push(`packageManager pnpm ${pmNow} is younger than the cooldown`);
        } catch (e) {
          problems.push(`packageManager: ${e.message}`);
        }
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
  // Strict arguments: a flag without a value, an unknown flag or a second base is an error.
  const args = process.argv.slice(3);
  const opts = {};
  const bases = [];
  for (let k = 0; k < args.length; k++) {
    if (args[k] === '--skill' || args[k] === '--mode') {
      const flag = args[k].slice(2);
      const value = args[++k];
      if (opts[flag] !== undefined || value === undefined || value.startsWith('-')) die(`--${flag} value`, value);
      opts[flag] = value;
    } else if (args[k].startsWith('-')) die('option', args[k]);
    else bases.push(args[k]);
  }
  if (bases.length > 1) die('base (only one)', bases.join(' '));
  await guard(bases[0] ?? 'origin/main', opts.skill, opts.mode);
}
else {
  console.error('usage: release-age.mjs npm|crate|crate-versions|action|prune|guard …');
  process.exit(2);
}
