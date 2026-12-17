# CLAUDE.md — instructions for AI agents working on Banaan

Banaan is an open-source (MIT), self-hostable, zero-knowledge password manager.
Read this file completely before changing anything.

## 1. Security is non-negotiable

We are managing people's passwords. **Make no compromises on security**, ever:
not for convenience, speed of delivery, test ergonomics, or "it's only a demo".

- [SECURITY.md](SECURITY.md) is the authoritative record of every security decision
  (threat model, key hierarchy, algorithms, parameters, storage, platform hardening).
  Read it before touching crypto, auth, the API, storage, or the platform shells.
- Any change that affects security **must update SECURITY.md in the same change**,
  including the rationale. If you deviate from a documented decision, stop and ask.
- Never roll your own cryptographic primitives. Use the libraries listed in
  SECURITY.md (libsodium, @serenity-kit/opaque, WebCrypto) through the wrappers in
  `packages/crypto`. Do not add crypto dependencies without documenting why.
- Never log, persist, or put in URLs: passwords, keys, plaintext vault data,
  tokens, OPAQUE messages, recovery keys or invite codes.
- Plaintext vault data and key material never leave the client. The server only
  ever sees ciphertext, OPAQUE protocol messages, public keys and metadata.
- Tests must not weaken production code paths (no "test mode" flags in shipped
  code that lower KDF cost, skip auth or disable checks). Test-only parameters live
  in test files or explicitly test-only modules that are not bundled in production.

### Review subagents

Project subagents live in [.claude/agents](.claude/agents). Use them:

| Agent | Run it when you change… |
|---|---|
| `crypto-auditor` | `packages/crypto`, key hierarchy, KDF/AEAD usage, OPAQUE flow, recovery, local unlock |
| `api-security-reviewer` | `apps/server` (routes, authz, sessions, rate limits, D1 queries, migrations) |
| `appsec-reviewer` | client code handling secrets, storage, clipboard, CSP, imports, Tauri/Capacitor config |
| `secrets-leak-guard` | before every commit/PR, and whenever config, CI or docs change |

Fix every finding, or record an explicit, reasoned acceptance in SECURITY.md.

### Dependencies

Dependency updates and vulnerability fixes follow [docs/dependency-policy.md](docs/dependency-policy.md)
(14-day cooldown enforced by pnpm, provenance trust policy, Angular only via `ng update`, crypto
packages handled separately). The `deps` skill in `.claude/skills` applies it and opens pull
requests (`deps audit`: fix vulnerabilities only; `deps update`: update everything, then fix what
is left); use it rather than updating by hand.

## 2. No deployment details in the repo — ever

Anyone must be able to host their own instance on **their own** Cloudflare account.
There is **no hard link between this codebase and any specific Cloudflare account**.

- **Never commit** Cloudflare account IDs, zone IDs, D1 database IDs, API tokens,
  Worker/route/custom domains, `*.workers.dev` subdomains, secrets, IP addresses,
  or any other detail of the maintainer's (or anyone's) hosted deployment —
  not in code, config, docs, tests, CI files, comments or commit messages.
- Deployment config is generated locally from `apps/server/wrangler.template.jsonc`
  into the **git-ignored** `apps/server/wrangler.jsonc` by `pnpm cf:setup` /
  `pnpm cf:dev-config`. Never commit the generated file or `.dev.vars`.
- Server secrets (OPAQUE server setup, bootstrap token) are created by the setup
  script and stored with `wrangler secret put`; they never touch the repo.
- CI deploy workflows read everything from the forker's own repository secrets.
- Use placeholders like `example.com` / `<your-account-id>` in documentation.
- Forks may host elsewhere; that is their responsibility. Keep Cloudflare-specific
  code inside `apps/server` and the deployment docs.

## 3. Cloudflare free tier is a hard constraint

The default deployment must run on the Workers Free plan:
~10 ms CPU per request, 100k requests/day, D1 free limits (5 GB, 5M rows read/day,
100k rows written/day), no paid-only products (R2 needs a card → not in default
path; no Email sending). Consequences: no slow password hashing on the server
(that is why we use OPAQUE with client-side Argon2id), keep requests cheap and
batch D1 statements.

## 4. Documentation must stay current

Keep these up to date **in the same change** as the code:

- [ARCHITECTURE.md](ARCHITECTURE.md) — whole-project overview; details in
  [docs/architecture/](docs/architecture) (linked from ARCHITECTURE.md).
- [DESIGN.md](DESIGN.md) — visual design, banana theme, motion, platform layouts.
- [SECURITY.md](SECURITY.md) — every security decision (see §1).
- [FEATURES.md](FEATURES.md) — what works today, for users and operators only (no CI, tooling or
  refactors). Add a feature when it ships.
- [ROADMAP.md](ROADMAP.md) — work still to do. When a feature ships, remove it here (or reword the
  row to what is left) and add it to FEATURES.md; add new ideas instead of dropping them.
  Features only: accessibility issues go to ACCESSIBILITY.md.
- [ACCESSIBILITY.md](ACCESSIBILITY.md) — open accessibility and UI/UX findings. Add a finding a
  review leaves open, remove it when it is fixed.

A change is not done until the relevant docs are updated.

## 5. Repository map

```
apps/client      Angular app (shared core + UI for web, desktop, mobile)
apps/server      Cloudflare Worker (Hono + D1), also serves the web client
apps/desktop     Tauri v2 shell (Windows primary)
apps/mobile      Capacitor shell (Android primary)
packages/crypto  libsodium-based key hierarchy & primitives (+ OPAQUE client glue)
packages/protocol Shared API contract (zod schemas + types)
packages/importers KeePass KDBX importer
e2e              Playwright end-to-end tests
```

## 6. Commands

```
pnpm install
pnpm dev            # local worker (wrangler dev, local D1) + ng serve, no Cloudflare account needed
pnpm dev:mock       # client only, in-browser mock backend
pnpm dev:reset      # wipe the local D1 used by `pnpm dev` (stop it first); keeps .dev.vars
pnpm test           # all unit tests (packages, worker, Angular via `ng test`)
pnpm e2e            # Playwright against local worker + built client
pnpm lint
pnpm lint:fix       # autofix, e.g. Tailwind classes into canonical form
pnpm typecheck
```

## 7. Conventions

- Angular: standalone components, signals, zoneless, the official `@angular/build`
  builders (`ng test` uses `@angular/build:unit-test` with Vitest). OnPush is Angular 22's
  default change detection: don't declare `changeDetection` on components. Services are
  `@Service()` (auto-provided in root; `{ autoProvided: false }` to provide them yourself), never
  `@Injectable`, and get dependencies with `inject()` (lint enforces the decorator).
- Forms: **Signal Forms** (`@angular/forms/signals`: `form()`, `[formField]`, `[formRoot]`, schema
  rules) only. No `ngModel`, `FormsModule` or reactive forms. Every control is a `*Field`
  component in `ui/fields/` (one file per component) that renders its own label, hint and error:
  it implements `FormValueControl` / `FormCheckboxControl`, injects `FORM_FIELD` for the field
  state, and uses the generated field name as `id` / label `for`. Describe fields in the schema
  with the metadata setters in `ui/fields/field-metadata.ts` (`label`, `hint`, `placeholder`,
  `autocomplete`, …); templates only bind `[formField]`. Never put a bare native input in a
  feature. Never enable the experimental WebMCP form tools (SECURITY.md §7).
- Angular guidance: use the `angular-developer` skill in `.claude/skills` (vendored from
  `angular/skills`, see SECURITY.md §10). Where it conflicts with this file or SECURITY.md (e.g.
  component styles, scaffolding defaults), this file wins. Ignore its install advice: no
  `npx …@latest`, `ng add`, unpinned `npm install` or Angular MCP server; add dependencies only
  with exact versions and a SECURITY.md entry.
- Look and feel is identical across platforms; only layout adapts (see DESIGN.md).
- Styling: Tailwind CSS utilities in templates, theme tokens in `apps/client/src/styles.css`.
  Write classes in Tailwind's canonical form (`bg-ink-900/6`, not `bg-ink-900/[0.06]`); `pnpm lint`
  enforces it and `pnpm lint:fix` rewrites them. Class strings in TS belong in `UPPER_CASE`
  constants or `computed()` so the check sees them.
  **Reusable UI is an Angular component** in `apps/client/src/app/ui` (styled native controls are
  attribute components, e.g. `button[bnButton]`), never a shared CSS class or `@apply` recipe.
  One component or directive per file, named after it (`text-field.ts` → `TextField`); related
  ones share a folder (`ui/fields/`). Trivial one-liners (e.g. marker directives) may share a file.
  Hand-written CSS is only for detailed animations (`src/styles/peel.css`, `motion.css`).
  No component styles and no inline styles (CSP, SECURITY.md §7).
- Advanced features are tucked away; the default UI stays simple.
- Every operation that changes what is on screen should animate smoothly and
  respect `prefers-reduced-motion`.
- **Accessibility is a requirement, not polish**: the client targets **WCAG 2.2 AA** (DESIGN.md
  "Accessibility"). Every change to the UI (`apps/client` templates, `ui/` components,
  `styles.css`, `styles/*.css`, `index.html`) is checked with the `ui-review` skill in
  `.claude/skills` before it is committed: the `ui-a11y-reviewer` agent reviews the code, then the
  running mock client is checked live. Fix every finding, list one the user defers in
  [ACCESSIBILITY.md](ACCESSIBILITY.md), or record an explicit, reasoned acceptance under
  DESIGN.md → Accessibility → Accepted deviations. A shared problem is fixed in
  the `ui/` component, not per screen.
- TypeScript strict everywhere. No `any` in security-relevant code.
- Pin exact versions for security-critical dependencies (crypto, OPAQUE, KDBX).
- Commits follow [CONTRIBUTING.md](CONTRIBUTING.md): Conventional Commits (`type(scope): summary`,
  header ≤ 72 characters), checked in CI by `scripts/check-commits.mjs`. Never use a personal
  e-mail address as the commit identity.
