# Self-hosting on Cloudflare

Banaan runs on **your own** Cloudflare account on the **free plan** (Workers Free + D1). Nothing
in this repository refers to any particular account. All account details are generated into
git-ignored files or stored as Worker secrets.

## One-time setup (from your machine)

```bash
pnpm install
npx wrangler login          # opens a browser, signs in to YOUR Cloudflare account
pnpm cf:setup
```

`pnpm cf:setup` (`apps/server/scripts/cf-setup.mjs`):

1. creates a D1 database named `banaan` in your account;
2. writes `apps/server/wrangler.jsonc` from `wrangler.template.jsonc` (git-ignored);
3. applies the migrations in `apps/server/migrations`;
4. builds the web client and deploys the Worker (it serves the web app and `/api`);
5. creates two secrets if they don't exist yet:
   - `OPAQUE_SERVER_SETUP`: the server's long-term OPAQUE key material. **Never change or delete
     it**, or no user can log in any more. Back it up only if you know how to keep it secret.
   - `BOOTSTRAP_TOKEN`: printed **once**. Open your Worker URL, choose "Create the first account"
     and enter it. That account becomes the admin, and the bootstrap path closes for good.

If listing the existing secrets fails, the script aborts instead of risking an overwrite.

## Updating

```bash
git pull
pnpm install
pnpm cf:deploy              # migrations + build + deploy; never rotates secrets
```

## Deploying from GitHub Actions

Use `.github/workflows/deploy.yml` (manual trigger). Add these secrets to **your fork**:
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `D1_DATABASE_ID`, and `BANAAN_BOOTSTRAP_TOKEN` for
the first deploy. In CI the bootstrap token is never printed.

## Custom domain

Add a route or custom domain to your generated `wrangler.jsonc` (never to the template), or use the
Cloudflare dashboard. Then put your app's native origins (if you change them) into
`ALLOWED_ORIGINS`.

## Free-tier budget

| Limit (free) | Banaan usage |
|---|---|
| ~10 ms CPU per request | OPAQUE server steps ≈ 0.5–3 ms; all KDFs run on clients |
| 100k requests/day | a typical unlock is 3–4 requests; sync is one request per vault, plus pages |
| D1 100k rows written/day | rate-limit counters stop writing once over the limit |
| 50 D1 queries per invocation | batches are capped at 40 items |

## Recommended extras

- A Cloudflare WAF rate-limiting rule (free tier) on `/api/auth/*` as an outer layer.
- Keep the Worker's observability/logs disabled (the template does); Banaan never logs secrets,
  but request metadata is still metadata.
