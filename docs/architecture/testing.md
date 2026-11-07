# Testing

| Suite | Command | Runs |
|---|---|---|
| Crypto, protocol, importers | `pnpm test:packages` | Vitest (Node). Known-answer, tamper, golden-vector, OPAQUE end-to-end and audit regression tests. |
| Worker | `pnpm test:server` | Vitest inside `workerd` via `@cloudflare/vitest-plugin`, against a real local D1 with migrations applied and every table reset per test. Includes race and abuse regression tests. |
| Client | `pnpm test:client` (`ng test`) | Official `@angular/build:unit-test` builder with Vitest + happy-dom. Uses the real crypto engine in-process, the mock server, and memory storage. |
| End-to-end | `pnpm e2e` | Playwright against a fresh local instance: production build + `wrangler dev --local` (real CSP headers, real Worker, real D1). Desktop and phone viewports. |

## Local development without Cloudflare

- `pnpm dev`: local D1 migrations, `wrangler dev --local` on :8787 and `ng serve` on :4200
  (proxying `/api`). Local secrets are generated into git-ignored `apps/server/.dev.vars`, and the
  local bootstrap token is printed when the file is created.
- `pnpm dev:reset`: deletes the local D1 state (`apps/server/.wrangler/state`) so the next
  `pnpm dev` starts empty and shows first-run setup. Stop `pnpm dev` first. It never contacts
  Cloudflare and keeps `.dev.vars`, so the setup token is unchanged. The browser keeps its own
  encrypted cache; clear the site data for `localhost:4200` if it had signed in before.
- `pnpm dev:mock`: client only. The in-browser `MockApi` runs the real OPAQUE server code over
  in-memory state, so a reload starts fresh. Setup token: `MOCK_BOOTSTRAP_TOKEN` in
  `apps/client/src/app/core/api/mock-api.ts`.

## Rules

- Tests never weaken production code paths. Test clients may use light Argon2 parameters, but only
  in test files; `packages/crypto` hard-codes the production parameters.
- KeePass fixtures are generated in the tests; no binary fixtures are committed.
- Playwright uses the locally installed Edge/Chrome (`PLAYWRIGHT_CHANNEL`); CI installs Chromium.
