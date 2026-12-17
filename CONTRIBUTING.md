# Contributing to Banaan

Read [CLAUDE.md](CLAUDE.md) first: it holds the rules for security, deployment details,
documentation and code conventions, and applies to people as much as to AI agents.

## Commit messages

Banaan uses [Conventional Commits 1.0](https://www.conventionalcommits.org/en/v1.0.0/). Every
commit on `main` is a squash merge whose header is the pull request's title, and CI checks that
title (see [Pull requests](#pull-requests)). A PR's own commits are squashed away, so CI doesn't
check them, but follow the convention there too; `node scripts/check-commits.mjs origin/main`
checks your branch locally.

```
<type>(<scope>): <summary>

<body: what and why, wrapped at ~72 columns>

<footers, e.g. BREAKING CHANGE: …, Co-Authored-By: …>
```

### Header

- **type** (required), one of:

  | Type | For |
  |---|---|
  | `feat` | a new feature or user-visible capability |
  | `fix` | a bug fix |
  | `security` | a fix or hardening for a security issue (including vulnerable dependencies) |
  | `perf` | a performance improvement |
  | `refactor` | a code change that neither fixes a bug nor adds a feature |
  | `style` | formatting only, no code change |
  | `test` | adding or fixing tests |
  | `docs` | documentation only |
  | `build` | build system, tooling and dependencies |
  | `ci` | CI workflows |
  | `chore` | anything else that changes no shipped code (repo housekeeping) |
  | `revert` | reverting an earlier commit (say which in the body) |

- **scope** (optional): the part of the repository the change is about. One of `client`, `server`,
  `desktop`, `mobile`, `crypto`, `protocol`, `importers`, `e2e`, `deps`, `deps-dev`, `skills`,
  `agents`, `repo` (root tooling and config). `deps-dev` is the scope Dependabot gives dev
  dependencies. Several are separated by commas (`feat(client,server): …`); leave the scope out
  when a change spans the whole project.
- **`!`** after the type/scope marks a breaking change (`feat(protocol)!: …`); explain it in a
  `BREAKING CHANGE:` footer.
- **summary**: imperative mood ("add", not "added"), lower-case first word (except names and code
  such as `SECURITY.md` or `ng update`), no full stop at the end. The whole header is at most
  **72 characters**.

### Body and footers

- Separated from the header by a blank line. Explain what changed and why, not how; list notable
  details as bullets. Mention reviews (SECURITY.md §11) and docs that were updated.
- Footers: `BREAKING CHANGE: …`, `Refs: …`, `Co-Authored-By: Name <email>`.
- Never put secrets, tokens, account ids, domains or other deployment details in a commit message
  (CLAUDE.md §2).

### Examples

```
feat(client): add PIN quick-unlock
fix(server): reject reused refresh tokens in the same batch
security(deps): override @xmldom/xmldom to 0.8.15 (GHSA-…)
build(deps): update Angular 22.2.6 → 22.3.1
docs: describe the recovery kit in README.md
ci: run gitleaks over the full history on manual runs
```

Merge commits keep git's default message (the script skips them).

## Pull requests

Pull requests are **squash-merged** (the repository allows no other merge method), so each PR
becomes one commit on `main`. The repository's squash settings make the **PR title** that commit's
header and the **PR description** its body, however many commits the PR has, so the PR title must
follow the same convention (type, scope, ≤ 72 characters) and the description should read well in
`git log`: trim long generated text, such as Dependabot release notes, in the merge box, but don't
edit the title there: nothing checks it after the merge. The individual commit messages do not
reach `main`. The `PR title` workflow checks the title on every PR
and whenever it is edited (`node scripts/check-commits.mjs --title`, reading `PR_TITLE`). The
` (#123)` GitHub appends to a squash commit does not count towards the 72 characters. PRs
authored by Dependabot are exempt from the length limit only (their generated titles can't be
shortened); every other rule applies to them.

## Identity

Commit with an identity that does not expose a personal e-mail address, for example your GitHub
noreply address (`git config user.email <id>+<login>@users.noreply.github.com`).
