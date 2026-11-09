# Roadmap & feature status

This file is the single list of **what Banaan can do today** and **what is still to be built**,
organised by feature. Every feature from the original plan is listed here, built or not.
How things work lives in [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md) and
[SECURITY.md](SECURITY.md); this file links to them.

Legend: ✅ done · 🟡 partly done · ⬜ not started · 💭 idea, not decided

> Keep this file current in the same change as the code (CLAUDE.md §4). When a feature ships,
> flip its status and link where it lives; when a new idea comes up, add it.

## Summary

Phase 1 (foundation + core) is done: one personal vault per user with logins, TOTP and notes,
synced through a self-hosted Cloudflare Worker, readable offline, on web, Windows and Android.
The biggest gaps are **sharing**, **offline editing**, **PIN unlock**, **encrypted
export/import**, **account maintenance** (password change, key rotation) and **real-device
testing** of the native apps. **iOS, macOS and Linux** are planned but not built yet.

## Accounts & sign-in

| Feature | Status | Notes / where |
|---|---|---|
| First user becomes admin (setup token) | ✅ | [auth-opaque.md](docs/architecture/auth-opaque.md), SECURITY.md §3 |
| Join by single-use invite code | ✅ | Admin creates/revokes in Settings → Invites |
| OPAQUE sign-in (password never sent) | ✅ | Argon2id on the client; SECURITY.md §3 |
| Sessions with rotating refresh tokens, reuse detection | ✅ | SECURITY.md §5 |
| See and sign out signed-in devices | ✅ | Settings → Signed-in devices |
| Recovery key + recovery flow (new password) | ✅ | Shown once at sign-up; "Recover your account" on sign-in screen |
| Change master password (while signed in) | ⬜ | Only possible today via the recovery flow |
| Regenerate recovery key (authenticated) | ⬜ | SECURITY.md §9 |
| Account Key rotation (re-wrap everything) | ⬜ | SECURITY.md §4, §9 |
| Admin: list / disable / remove users | ⬜ | Only invites and own sessions are manageable |
| Delete own account | ⬜ | |
| Rename username | ⬜ | Username is the OPAQUE identifier, needs re-registration |
| Second factor (TOTP / WebAuthn) for sign-in | ⬜ | Explicitly out of v1 scope |

## Unlocking

| Feature | Status | Notes / where |
|---|---|---|
| Lock / unlock with master password (offline capable) | ✅ | Local Argon2id wrap; SECURITY.md §4 |
| Auto-lock after inactivity (default 5 min, configurable) | ✅ | Settings → Auto-lock |
| Lock when the mobile app goes to the background | ✅ | `@capacitor/app`; SECURITY.md §8 |
| Manual lock button | ✅ | Top bar and Settings |
| PIN quick-unlock | ⬜ | Designed: in-memory only, 5 attempts → full lock (SECURITY.md §9) |
| Biometric unlock / OS keystore | 💭 | Possible upgrade path for PIN |

## Vault items

| Feature | Status | Notes / where |
|---|---|---|
| Logins (name, username, password, websites, notes) | ✅ | |
| TOTP codes on logins (setup key or `otpauth://`) | ✅ | Live code with countdown |
| Secure notes | ✅ | |
| Favourites | ✅ | |
| Search and filters (All / Logins / Notes / Favourites) | ✅ | Filters tucked behind a button |
| Copy with auto-clear clipboard (30 s) | ✅ | SECURITY.md §7 |
| Open website link | 🟡 | Web and Android only; desktop offers copy instead (no opener permission) |
| Delete item | 🟡 | Permanent after confirmation; no trash / undo |
| Password strength meter | 🟡 | Used for the master password (zxcvbn-ts); not shown per item |
| Trash / restore deleted items | ⬜ | |
| Item history (previous passwords) | ⬜ | |
| Custom fields | ⬜ | KeePass custom fields are folded into notes |
| Attachments / files | ⬜ | Would need storage beyond D1 free limits; not planned for default path |
| Folders / tags | ⬜ | |
| Other item types (cards, identities, SSH keys…) | 💭 | |
| Password health report (reused / weak / old) | 💭 | |
| Breach checks (k-anonymity) | 💭 | Would send hash prefixes to a third party; needs a decision |

## Vaults & sharing

| Feature | Status | Notes / where |
|---|---|---|
| Personal vault created at sign-up | ✅ | |
| Server API for multiple vaults and members with roles | 🟡 | `POST /vaults`, `vault_members` exist; [api.md](docs/architecture/api.md), [data-model.md](docs/architecture/data-model.md) |
| Create / rename / switch vaults in the UI | ⬜ | Client only uses the personal vault |
| Share a vault with other users (sealed vault keys) | ⬜ | Designed in [crypto-key-hierarchy.md](docs/architecture/crypto-key-hierarchy.md) |
| Public-key fingerprints for out-of-band verification | ⬜ | Needed before sharing ships (SECURITY.md §9) |
| Member roles in the UI (owner / write / read), remove member | ⬜ | Read-only role already enforced by the server |

## Sync & offline

| Feature | Status | Notes / where |
|---|---|---|
| Revision-based delta sync with conflict detection (409) | ✅ | [sync-protocol.md](docs/architecture/sync-protocol.md) |
| Encrypted local cache, read-only offline | ✅ | IndexedDB, ciphertext only |
| Manual "sync now" | ✅ | Top bar |
| Offline edits queued and replayed | ⬜ | Phase 2 in sync-protocol.md |
| Conflict resolution UI ("conflicted copy") | ⬜ | Today a conflicting save fails and asks to retry |
| Signed per-vault manifest against rollback/withholding | ⬜ | SECURITY.md §9 |
| Live/background sync (push, periodic) | 💭 | Free-tier request budget to consider |

## Password generator

| Feature | Status | Notes / where |
|---|---|---|
| Random passwords (length, character sets, avoid look-alikes) | ✅ | Generator tab and inside the item editor |
| Passphrase generator | ⬜ | Needs a vetted word list (EFF large list, CC BY 3.0, proposed — undecided) |

## Import & export

| Feature | Status | Notes / where |
|---|---|---|
| KeePass KDBX 3/4 import (password + optional key file) | ✅ | Settings → Import; runs in a key-less worker |
| KeePass: TOTP, custom fields (into notes), recycle bin skipped | ✅ | `packages/importers` |
| KeePass: groups, attachments, entry history | ⬜ | Groups are flattened; attachments and history are dropped |
| Encrypted Banaan export / import (backup) | ⬜ | Planned in v1 extras |
| Other importers (Bitwarden, 1Password, CSV…) | 💭 | |
| Plaintext export | 💭 | Needs a security decision |

## Look & feel

| Feature | Status | Notes / where |
|---|---|---|
| Banana theme, two-half peel with unpeel animation, whole-banana logo | ✅ | [DESIGN.md](DESIGN.md) |
| Playful self-hosted fonts (Fredoka headings, Nunito text) | ✅ | DESIGN.md "Visual language", SECURITY.md §10 |
| Tailwind CSS design system with reusable UI components | ✅ | `apps/client/src/app/ui`, DESIGN.md "Building UI" |
| Smooth transitions, respects reduced motion | ✅ | DESIGN.md "Motion" |
| Adaptive layout (bottom nav / side nav, compact → expanded) | ✅ | DESIGN.md "Platforms & layout" |
| Dark "night banana" theme | ⬜ | DESIGN.md |
| Localisation (languages other than English) | ⬜ | |
| Full accessibility audit (screen readers, keyboard) | ⬜ | Labels and focus states exist; never audited |

## Platforms

| Feature | Status | Notes / where |
|---|---|---|
| Web app served by the Worker | ✅ | Strict CSP, Trusted Types, SRI |
| Windows desktop (Tauri, NSIS + MSI) | 🟡 | Builds locally and in CI (`desktop.yml`, manual); **never launched or manually tested**; unsigned |
| Android (Capacitor) | 🟡 | Debug APK builds locally and in CI (`android.yml`, manual); **never run on a device/emulator**; no release signing |
| Code signing (desktop, Android release) | ⬜ | Forks add their own keys as CI secrets ([platform-shells.md](docs/architecture/platform-shells.md)) |
| Auto-update for desktop | ⬜ | |
| Native sensitive-clipboard bridges (Android, Windows) | ⬜ | SECURITY.md §9 |
| macOS desktop (Tauri) | ⬜ | Planned. Tauri supports it; needs a CI build, the `tauri://localhost` origin (already in the default `ALLOWED_ORIGINS`), real-device testing and Apple code signing/notarisation |
| Linux desktop (Tauri) | ⬜ | Planned. Tauri supports it (WebKitGTK); needs a CI build, packaging (AppImage / deb / rpm) and testing |
| iOS (Capacitor) | ⬜ | Planned. Capacitor supports it; needs an `ios/` project, the lock-on-background and screenshot protection equivalents of Android's (SECURITY.md §8), a Mac to build, and Apple signing |
| Browser extension / autofill (web, Android Autofill) | 💭 | Not in the original plan |

## Self-hosting & operations

| Feature | Status | Notes / where |
|---|---|---|
| Account-agnostic setup on your own Cloudflare account (`pnpm cf:setup`) | ✅ | [self-hosting.md](docs/architecture/self-hosting.md) |
| Runs on the Workers Free plan (D1, no paid products) | ✅ | CLAUDE.md §3 |
| Manual deploy workflow using the forker's own secrets | ✅ | `.github/workflows/deploy.yml` |
| Rate limiting, uniform errors, scheduled cleanup | ✅ | SECURITY.md §6 |
| Database migrations workflow beyond `0001_init` | 🟡 | Mechanism exists (wrangler migrations); only one migration so far |
| Server backup / restore guidance for operators | ⬜ | |
| Usage / health view for admins | 💭 | |

## Development & quality

| Feature | Status | Notes / where |
|---|---|---|
| Local dev without Cloudflare (`pnpm dev`, `dev:mock`, `dev:reset`) | ✅ | [testing.md](docs/architecture/testing.md) |
| Unit tests (crypto, protocol, importers, worker, client) | ✅ | Vitest, official Angular builder |
| Playwright e2e (sign-up, unlock, items, TOTP, generator, invites, KDBX, layouts) | ✅ | `e2e/` |
| Lint: canonical Tailwind classes with autofix (`pnpm lint:fix`) | ✅ | `eslint.config.mjs`, SECURITY.md §10 |
| Review agents (crypto, API, appsec, secrets) and review log | ✅ | `.claude/agents`, SECURITY.md §11 |
| Signal Forms throughout the client | ✅ | [client.md](docs/architecture/client.md) "Forms" |
| `*Field` controls with label, hint and error, configured by schema metadata | ✅ | `ui/fields/`, client.md "Field controls" |
| Angular agent skill for coding agents | ✅ | `.claude/skills/angular-developer`, SECURITY.md §10 |
| Dependency policy: 14-day cooldown and provenance trust policy enforced by pnpm | ✅ | [dependency-policy.md](docs/dependency-policy.md), `pnpm-workspace.yaml` |
| Self-learning dependency skills (`deps-audit`, `deps-update`) that open PRs | 🟡 | `.claude/skills`, `scripts/deps`; written and tested locally, PR flow not yet run |
| Scheduled dependency runs (Claude Code cloud scheduled tasks) | ⬜ | Schedule both skills |
| Vulnerability scan in CI (`pnpm audit`, osv-scanner) | 💭 | The skills scan on schedule; a CI gate would also catch new advisories on every PR |
| CI workflow (lint, tests, e2e, secret scan) on every push and PR | ✅ | `.github/workflows/ci.yml` |
| Desktop and Android build workflows | 🟡 | Manual runs only (cost); SHA-pinned; first GitHub runs pending |
| Commit convention (Conventional Commits) checked in CI | ✅ | [CONTRIBUTING.md](CONTRIBUTING.md), `scripts/check-commits.mjs` |
| gitleaks in local workflow | 🟡 | Configured (`.gitleaks.toml`) and in CI; not installed locally |
| Independent external security audit | ⬜ | Required before trusting real secrets (README, SECURITY.md) |
