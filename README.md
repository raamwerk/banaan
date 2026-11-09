# 🍌 Banaan

An open-source (MIT), self-hostable, **zero-knowledge** password manager. It runs on the web, on
Windows (Tauri) and on Android (Capacitor), with iOS, macOS and Linux planned, and you can host it
on **your own Cloudflare account on the free plan**.

> **Status:** early development, not yet independently audited. Don't trust it with real secrets
> yet. See [SECURITY.md](SECURITY.md).

- **Zero knowledge.** Your master password never leaves your device (OPAQUE). Items, names and URLs are
  encrypted on your device (XChaCha20-Poly1305 via libsodium).
- **Multi-user.** The first account is the admin and invites others. Every user's vault is isolated.
- **Offline unlock** from an encrypted on-device cache. **TOTP** codes built in. Password
  generator. **KeePass (.kdbx) import**, done entirely on your device.
- **A recovery key** instead of an admin "reset": nobody, including the server, can read your vault.

Everything that works today is listed in [FEATURES.md](FEATURES.md); what is coming next (AutoFill,
a browser extension, sharing, …) is in [ROADMAP.md](ROADMAP.md).

## Quick start (local, no Cloudflare account needed)

```bash
pnpm install
pnpm dev          # local Worker + D1 on :8787, Angular on :4200
```

Open <http://localhost:4200>. The first-admin setup token is printed when
`apps/server/.dev.vars` is generated (it is the `BOOTSTRAP_TOKEN` line in that file). To start
over with an empty local instance, stop `pnpm dev` and run `pnpm dev:reset`. To work on the UI only, run `pnpm dev:mock`; its token is in
`apps/client/src/app/core/api/mock-api.ts`.

## Host your own

See [docs/architecture/self-hosting.md](docs/architecture/self-hosting.md):

```bash
npx wrangler login
pnpm cf:setup
```

## Develop

```bash
pnpm lint && pnpm typecheck
pnpm test          # packages + worker (workerd) + Angular (ng test)
pnpm e2e           # Playwright against a local instance
```

Read [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md) and [SECURITY.md](SECURITY.md)
before contributing, and [CONTRIBUTING.md](CONTRIBUTING.md) for commit messages. What works today: [FEATURES.md](FEATURES.md); what is still to come: [ROADMAP.md](ROADMAP.md).
AI agents: see [CLAUDE.md](CLAUDE.md).

## License

MIT © 2026 Valentijn Baakman
