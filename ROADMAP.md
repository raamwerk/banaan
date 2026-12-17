# Roadmap

Work that is **still to be done**, organised by feature. What Banaan can already do is listed in
[FEATURES.md](FEATURES.md); how things work lives in [ARCHITECTURE.md](ARCHITECTURE.md),
[DESIGN.md](DESIGN.md) and [SECURITY.md](SECURITY.md).

Legend: ⬜ planned · 🟡 started (part of it exists) · 💭 under consideration, not decided

> Keep this file current in the same change as the code (CLAUDE.md §4). When a feature ships,
> remove it here and add it to FEATURES.md (if users or operators notice it); when part of a
> feature ships, reword the row to what is left. When a new idea comes up, add it.

## Summary

The foundation is done: one personal vault per user with logins, TOTP and notes, synced through a
self-hosted Cloudflare Worker, readable offline, on web, Windows and Android. The biggest gaps are
**AutoFill and a browser extension**, **sharing**, **offline editing**, **PIN unlock**,
**encrypted export/import**, **account maintenance** (password change, key rotation) and
**real-device testing** of the native apps. **iOS, macOS and Linux** are planned.

## AutoFill & browser extension

Filling in passwords where people need them is what makes a password manager usable day to day.
Each of these puts vault data into another app or page, so each needs its own security design in
SECURITY.md before it is built (which keys the extension or service holds, how it matches sites to
logins, phishing resistance).

| Feature | Status | Notes |
|---|---|---|
| Android Autofill service | ⬜ | Native Android Autofill Framework service (with inline keyboard suggestions); needs native Kotlin code in the Capacitor shell |
| Browser extension for Chromium (Chrome, Edge) | ⬜ | Manifest V3; fill and save logins, TOTP codes, generator |
| Browser extension for Firefox | 💭 | Mostly the Chromium code, with Firefox's MV3 differences and its own store review |
| Browser extension for Safari | 💭 | A Safari Web Extension wrapped in a macOS/iOS app; depends on the macOS and iOS apps |
| iOS AutoFill (Credential Provider) | 💭 | Depends on the iOS app |
| Passkeys: store passkeys and sign in with them | 💭 | Act as a WebAuthn credential provider (extension, Android, later iOS) |

## Accounts & sign-in

| Feature | Status | Notes |
|---|---|---|
| Change master password (while signed in) | ⬜ | Only possible today via the recovery flow |
| Regenerate recovery key (authenticated) | ⬜ | SECURITY.md §9 |
| Account Key rotation (re-wrap everything) | ⬜ | SECURITY.md §4, §9 |
| Admin: list / disable / remove users | ⬜ | Only invites and own sessions are manageable today |
| Delete own account | ⬜ | |
| Rename username | ⬜ | Username is the OPAQUE identifier, needs re-registration |
| Second factor (TOTP / WebAuthn) for sign-in | ⬜ | Explicitly out of v1 scope |

## Unlocking

| Feature | Status | Notes |
|---|---|---|
| PIN quick-unlock | ⬜ | Designed: in-memory only, 5 attempts → full lock (SECURITY.md §9) |
| Biometric unlock / OS keystore | 💭 | Possible upgrade path for PIN |

## Vault items

| Feature | Status | Notes |
|---|---|---|
| Trash / restore deleted items | ⬜ | Deleting is permanent today (after confirmation) |
| Password strength per item | ⬜ | The meter (zxcvbn-ts) is only used for the master password today |
| Open website links in the Windows app | ⬜ | Web and Android open links; the desktop app offers copy instead (no opener permission) |
| Item history (previous passwords) | ⬜ | |
| Custom fields | ⬜ | KeePass custom fields are folded into notes today |
| Attachments / files | ⬜ | Would need storage beyond D1 free limits; not planned for the default deployment |
| Folders / tags | ⬜ | |
| Other item types (cards, identities, SSH keys…) | 💭 | |
| Password health report (reused / weak / old) | 💭 | |
| Breach checks (k-anonymity) | 💭 | Would send hash prefixes to a third party; needs a decision |

## Vaults & sharing

| Feature | Status | Notes |
|---|---|---|
| Create / rename / switch vaults in the app | 🟡 | The server API for multiple vaults and members with roles exists (`POST /vaults`, `vault_members`; [api.md](docs/architecture/api.md), [data-model.md](docs/architecture/data-model.md)); the app only uses the personal vault |
| Share a vault with other users (sealed vault keys) | ⬜ | Designed in [crypto-key-hierarchy.md](docs/architecture/crypto-key-hierarchy.md) |
| Public-key fingerprints for out-of-band verification | ⬜ | Needed before sharing ships (SECURITY.md §9) |
| Member roles in the app (owner / write / read), remove member | ⬜ | The read-only role is already enforced by the server |
| Emergency access | 💭 | A trusted contact can request access; granted after a waiting period unless you decline. Builds on the sealed vault keys used for sharing |
| One-time secure share links | 💭 | Share one secret with someone without an account through an expiring, end-to-end encrypted link (key in the URL fragment, never sent to the server) |

## Sync & offline

| Feature | Status | Notes |
|---|---|---|
| Offline edits queued and replayed | ⬜ | Phase 2 in [sync-protocol.md](docs/architecture/sync-protocol.md) |
| Conflict resolution UI ("conflicted copy") | ⬜ | Today a conflicting save fails and asks to retry |
| Signed per-vault manifest against rollback/withholding | ⬜ | SECURITY.md §9 |
| Live/background sync (push, periodic) | 💭 | Free-tier request budget to consider |

## Password generator

| Feature | Status | Notes |
|---|---|---|
| Passphrase generator | ⬜ | Needs a vetted word list (EFF large list, CC BY 3.0, proposed — undecided) |

## Import & export

| Feature | Status | Notes |
|---|---|---|
| KeePass: groups, attachments, entry history | ⬜ | The KeePass import flattens groups and drops attachments and history today |
| Encrypted Banaan export / import (backup) | ⬜ | Planned in v1 extras |
| Other importers (Bitwarden, 1Password, CSV…) | 💭 | |
| Plaintext export | 💭 | Needs a security decision |

## Look & feel

| Feature | Status | Notes |
|---|---|---|
| Dark "night banana" theme | ⬜ | [DESIGN.md](DESIGN.md) |
| Localisation (languages other than English) | ⬜ | |

## Platforms

| Feature | Status | Notes |
|---|---|---|
| Test the Windows app by hand | ⬜ | Builds locally and in CI (`desktop.yml`, manual), but has never been launched and tested |
| Run the Android app on a device or emulator | ⬜ | Debug APK builds locally and in CI (`android.yml`, manual); never run |
| Code signing (Windows, Android release) | ⬜ | Forks add their own keys as CI secrets ([platform-shells.md](docs/architecture/platform-shells.md)) |
| Auto-update for desktop | ⬜ | |
| Native sensitive-clipboard bridges (Android, Windows) | ⬜ | SECURITY.md §9 |
| macOS desktop (Tauri) | ⬜ | Tauri supports it; needs a CI build, the `tauri://localhost` origin (already in the default `ALLOWED_ORIGINS`), real-device testing and Apple code signing/notarisation |
| Linux desktop (Tauri) | ⬜ | Tauri supports it (WebKitGTK); needs a CI build, packaging (AppImage / deb / rpm) and testing |
| iOS (Capacitor) | ⬜ | Capacitor supports it; needs an `ios/` project, the lock-on-background and screenshot protection equivalents of Android's (SECURITY.md §8), a Mac to build, and Apple signing |

## Self-hosting & operations

| Feature | Status | Notes |
|---|---|---|
| Server backup / restore guidance for operators | ⬜ | |
| Usage / health view for admins | 💭 | |

## Project & quality

Work on the project itself rather than on features. Not listed in FEATURES.md.

| Item | Status | Notes |
|---|---|---|
| Independent external security audit | ⬜ | Required before trusting real secrets (README, SECURITY.md) |
| Accessibility (WCAG 2.2 AA) | 🟡 | First audit 2026-11-10; open issues are tracked in [ACCESSIBILITY.md](ACCESSIBILITY.md) |
| First real run of the dependency skill's PR flow | ⬜ | The `deps` skill, audit and update modes ([dependency-policy.md](docs/dependency-policy.md)) are tested locally; opening a PR has not been tried yet |
| Scheduled dependency runs (Claude Code cloud scheduled tasks) | ⬜ | Schedule `deps audit` and `deps update` |
| Vulnerability scan in CI (`pnpm audit`, osv-scanner) | 💭 | The skills scan on schedule; a CI gate would also catch new advisories on every PR |
| Dependency guard in CI | 💭 | Run `main`'s `release-age.mjs guard` in a CI job on `deps/*` PRs, so its result no longer depends on the agent that ran it (SECURITY.md §10) |
| Wider dependency guard | 💭 | Also reject, in `deps` runs: `package.json` `scripts` changes (workspace lifecycle scripts run regardless of `allowBuilds`), non-exact `overrides` values, `tarball:`/git resolutions in the lockfile; consider `blockExoticSubdeps: true` under the guard |
| gitleaks in the local workflow | ⬜ | Configured (`.gitleaks.toml`) and run in CI; not installed locally |
