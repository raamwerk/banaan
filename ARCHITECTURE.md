# Banaan architecture

Banaan is a zero-knowledge password manager. One Angular client runs on the web, on the desktop
(Tauri) and on Android (Capacitor). A small Cloudflare Worker stores **only ciphertext**. Anyone
can self-host it on their own Cloudflare account within the free tier.

This document is the overview. Details live in [docs/architecture/](docs/architecture); security
decisions are in [SECURITY.md](SECURITY.md) and the visual design is in [DESIGN.md](DESIGN.md).
What works today is listed in [FEATURES.md](FEATURES.md); what is still planned is in
[ROADMAP.md](ROADMAP.md).

```
             ┌──────────────────────────── client (one Angular codebase) ───────────────────────────┐
             │  UI thread (Angular, signals, zoneless)          Crypto Web Worker                    │
             │  ─ screens, routing, animations                  ─ libsodium (XChaCha20, Argon2id,     │
             │  ─ SessionService (state machine)  ◄── RPC ──►     X25519, Ed25519, BLAKE2b)           │
             │  ─ VaultStore (decrypted signals)                ─ OPAQUE client                       │
             │  ─ IndexedDB cache (ciphertext only)             ─ all keys, KeePass import, generator │
             └───────────────┬───────────────────────────────────────────────────────────────────────┘
       Web (same origin)     │ HTTPS, JSON, Bearer tokens          Tauri (Windows)
       Capacitor (Android)   ▼                                     shells host the same build
             ┌──────────── Cloudflare Worker (Hono) ────────────┐
             │ /api: OPAQUE auth, sessions, invites, vaults,    │──► D1 (SQLite): OPAQUE records, wrapped
             │       items (revision sync), rate limits         │    keys, ciphertext, hashed tokens
             │ static assets: the web client + CSP headers      │
             └──────────────────────────────────────────────────┘
```

## Repository layout

| Path | What it is |
|---|---|
| `apps/client` | Angular 22 app: the shared core and UI for every platform, styled with Tailwind CSS (build time only). |
| `apps/server` | Cloudflare Worker (Hono + D1) that also serves the web client as static assets. |
| `apps/desktop` | Tauri v2 shell with no native permissions. |
| `apps/mobile` | Capacitor shell (Android), hardened manifest. |
| `packages/crypto` | Key hierarchy and primitives on libsodium; OPAQUE client glue; TOTP; generator. |
| `packages/protocol` | API contract: zod schemas and types, plus zod-free constants. |
| `packages/importers` | KeePass KDBX importer (runs only on the device). |
| `e2e` | Playwright tests against a fully local worker. |
| `docs/architecture` | Detailed design documents (linked below). |
| `docs/dependency-policy.md` | How dependencies are updated and vulnerabilities fixed (cooldown, trust, reviews, PRs). |
| `scripts/deps` | Helpers for the `deps` dependency skill: pinned osv-scanner, release-age checks, PR upsert via GitHub REST. |

## Key ideas

1. **Zero knowledge.** The master password never leaves the device, not even in hashed form
   (OPAQUE, see [auth-opaque.md](docs/architecture/auth-opaque.md)). Every item and vault name is
   encrypted on the client under keys derived from a random Account Key
   ([crypto-key-hierarchy.md](docs/architecture/crypto-key-hierarchy.md)).
2. **The crypto worker owns the keys.** The UI thread never holds key material. It asks the
   worker to encrypt and decrypt, and the worker also runs Argon2id so the UI stays smooth
   ([client.md](docs/architecture/client.md)).
3. **Offline first, read-only for now.** The client mirrors ciphertext in IndexedDB and can unlock
   offline with a device-local Argon2id wrap. Writes go to the server with optimistic concurrency
   ([sync-protocol.md](docs/architecture/sync-protocol.md)).
4. **A cheap, account-agnostic server.** The Worker fits the free plan: OPAQUE costs about 3 ms of
   CPU, there is no server-side password hashing, D1 statements are batched, and nothing ties the code
   to a particular Cloudflare account. Deployment config is generated into git-ignored files
   ([self-hosting.md](docs/architecture/self-hosting.md)).
5. **Multi-user instances.** The first account (created with a one-time bootstrap token) is the
   admin and invites others. The data model already supports shared vaults with roles; sharing
   UI and key exchange come next ([data-model.md](docs/architecture/data-model.md)).
6. **One UI everywhere.** Each shell hosts the same build. Only the layout adapts (phone, tablet,
   desktop), and the look and motion are identical ([DESIGN.md](DESIGN.md),
   [platform-shells.md](docs/architecture/platform-shells.md)).

## Request flow (unlocking on a known device)

1. The user types their master password. The worker runs Argon2id(password, device salt), which
   unwraps the Account Key, then the private keys. The public keys are verified against the
   private keys.
2. The UI renders the vault from the encrypted cache (decrypted in the worker) and the peel opens.
3. In the background, the worker decrypts the sealed refresh token. The client rotates its session
   (`/api/auth/refresh`, serialized across tabs), then pulls item changes since the last cached revision.

## Detailed documents

- [crypto-key-hierarchy.md](docs/architecture/crypto-key-hierarchy.md): keys, envelope, contexts, flows
- [auth-opaque.md](docs/architecture/auth-opaque.md): OPAQUE usage, identifiers, costs
- [api.md](docs/architecture/api.md): HTTP endpoints and limits
- [data-model.md](docs/architecture/data-model.md): D1 tables
- [sync-protocol.md](docs/architecture/sync-protocol.md): revisions, delta sync, conflicts
- [client.md](docs/architecture/client.md): client structure, worker RPC, state machine, storage
- [platform-shells.md](docs/architecture/platform-shells.md): Tauri and Capacitor
- [self-hosting.md](docs/architecture/self-hosting.md): deploying to your own Cloudflare account
- [testing.md](docs/architecture/testing.md): unit, worker, client and e2e tests; local mocks
