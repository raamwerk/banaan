# HTTP API

All routes are under `/api`. Bodies are JSON and are validated by the zod schemas in
`packages/protocol/src/index.ts` (the single source of truth for shapes and size limits).
Binary values are base64url without padding. Errors are always `{ "error": "<code>" }` with a
generic code and no details.

Authentication: `Authorization: Bearer bna_…` (access token). No cookies.

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /instance` | — | `{ protocol, registration: "bootstrap" \| "invite" }` |
| `POST /auth/register/start` | credential | OPAQUE registration response |
| `POST /auth/register/finish` | credential | create account + personal vault + session |
| `POST /auth/login/start` | — | OPAQUE login response + `loginId` |
| `POST /auth/login/finish` | — | session + account |
| `POST /auth/refresh` | refresh token | rotate tokens (reuse revokes the session) |
| `POST /auth/logout` | access | delete the current session |
| `GET /auth/account` | access | account (keys bundle, `passwordEpoch`) |
| `POST /auth/recovery/start` | recovery auth key | AK wrapped by RWK, key bundle, OPAQUE registration response, single-use challenge |
| `POST /auth/recovery/finish` | recovery auth key + Ed25519 signature (account key) over the challenge and all new values | new password + new recovery key, revoke all sessions |
| `GET /sessions` | access | own sessions |
| `DELETE /sessions/:id` | access | revoke one of your own sessions |
| `POST /invites` | admin | create invite (code returned once) |
| `GET /invites` | admin | list invites (no codes) |
| `DELETE /invites/:id` | admin | revoke an unused invite |
| `GET /vaults` | access | vaults you are a member of, with wrapped VK and encrypted meta |
| `POST /vaults` | access | create a vault (you become owner) |
| `GET /vaults/:id/items?since=N` | member | items with `revision > N`, including tombstones; paginated (`hasMore`, next `since` = `revision`) |
| `PUT /vaults/:id/items/:itemId` | write | create (`baseRevision: 0`) or update (`baseRevision` = current) |
| `DELETE /vaults/:id/items/:itemId` | write | tombstone (`baseRevision` = current) |
| `POST /vaults/:id/items/batch` | write | create up to 40 items atomically (imports) |

Status codes: 400 `bad_request` / `registration_failed` / `recovery_failed`, 401 `unauthorized` /
`login_failed`, 403 `forbidden`, 404 `not_found` (also for vaults you are not a member of),
409 `conflict`, 413 `payload_too_large`, 429 `rate_limited`, 500 `server_error`.

## Limits

- Item / metadata ciphertext ≤ 64 KiB (87,382 base64url chars). Request body ≤ 128 KiB (batch ≤ 1 MiB).
- Batch ≤ 40 items: the D1 free plan allows 50 queries per Worker invocation. Clients chunk imports
  by count and by size.
- Item pulls return at most 500 items per page. A page always ends on a revision boundary, so
  continuing with `since = revision` never skips items. `recovery/start` also returns the account
  key bundle, which the client verifies.
- Malformed OPAQUE messages are answered with `400 bad_request`.
- Rate limits: see [SECURITY.md §6](../../SECURITY.md#6-server-hardening-cloudflare-worker).
