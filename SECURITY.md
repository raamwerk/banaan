# Banaan security

This document records **every security decision** in Banaan, with rationale. It is
normative: code must match it, and any security-relevant change updates it in the same
change (see [CLAUDE.md](CLAUDE.md)). Detailed constructions live in
[docs/architecture/crypto-key-hierarchy.md](docs/architecture/crypto-key-hierarchy.md) and
[docs/architecture/auth-opaque.md](docs/architecture/auth-opaque.md).

> **Status:** pre-1.0, not yet independently audited. Do not trust it with real secrets until
> an external audit has happened.

Reporting vulnerabilities: please open a private GitHub security advisory on the repository
(Security → Report a vulnerability). Do not file public issues for vulnerabilities.

---

## 1. Goals and threat model

**Zero knowledge.** The server (and anyone who controls or breaches it: the operator, Cloudflare,
an attacker with a D1 dump) must not be able to read vault contents, item names, URLs, usernames
stored in items, or the master password, and must not be able to verify password guesses offline
without performing the full client-side key stretching per guess.

| Adversary | Capabilities | What we guarantee |
|---|---|---|
| Passive network attacker | Observes traffic | TLS (Cloudflare) + nothing secret is sent in password-equivalent form (OPAQUE). |
| Active network attacker without TLS break | — | Same as above; tokens are bearer secrets protected by TLS. |
| Database thief (D1 dump) | Reads every row | Sees only ciphertext, OPAQUE records, public keys, hashed tokens, metadata (sizes, timestamps, counts, vault membership). Offline guessing requires Argon2id per guess **and** the OPAQUE server secret (stored as a Worker secret, not in D1). |
| Malicious / compromised server | Arbitrary responses, keeps logs | Cannot decrypt. **Can**: deny service, withhold or roll back items to older ciphertexts, delete data, observe metadata and access patterns, and (once sharing ships) substitute public keys unless fingerprints are verified. See §9. |
| Stolen device, app locked | Disk image of IndexedDB | Ciphertext + Argon2id-wrapped account key only. Brute force costs Argon2id (64 MiB, t=3) per guess; strength depends on the master password (we enforce a minimum strength). Refresh token is encrypted under the account key. |
| Stolen device, app unlocked | Full access | Out of scope beyond auto-lock (default 5 min idle; immediate on mobile background). |
| Malicious import file | Crafted KDBX | Parsed locally with size limits; data treated as untrusted text. |
| XSS / supply chain in client | Runs code in the app | Mitigated by strict CSP, Trusted Types, no inline scripts/styles, pinned dependencies, no third-party origins. A successful client compromise defeats any client-side encryption; this is the highest-value target and is reviewed accordingly. |

Non-goals (documented limits): metadata privacy (the server knows how many items you have,
their sizes rounded to 256 bytes, and when you change them); protection against a compromised
OS or a keylogger; availability against a malicious operator.

## 2. Cryptographic libraries

| Purpose | Library | Why |
|---|---|---|
| Symmetric encryption, Argon2id for local unlock, X25519/Ed25519, keyed BLAKE2b, padding, CSPRNG | **libsodium** via `libsodium-wrappers-sumo` (exact pin) | One extensively audited, misuse-resistant library with the same behaviour on every platform (web, Tauri WebView, Android WebView, Node for tests). XChaCha20-Poly1305 has a 192-bit nonce, so random nonces are safe without counters, unlike AES-GCM's 96-bit nonce. `sumo` is needed for `crypto_pwhash` (Argon2id). We deliberately did **not** mix WebCrypto AES-GCM with separate JS libraries: fewer libraries means fewer implementations to audit and no per-platform differences. |
| Password authentication (aPAKE) | **OPAQUE** via `@serenity-kit/opaque` (exact pin; Rust `opaque-ke` compiled to WASM) | See §3. |
| TOTP (HMAC-SHA1/256/512) | **WebCrypto** `crypto.subtle` | Required by RFC 6238; libsodium has no HMAC-SHA1. Not used for anything secret-at-rest. |
| Token hashing on the server | **WebCrypto** SHA-256 (Workers runtime) | Tokens have 256 bits of entropy; a fast hash is appropriate and fits the CPU budget. |
| KeePass import | `kdbxweb` + `hash-wasm` (Argon2d/id for KDBX4) + `@xmldom/xmldom` (XML parser in the import worker) | Only to *read* the user's own KDBX file locally. |

We never implement primitives ourselves. All usage goes through `packages/crypto`.

## 3. Authentication: OPAQUE

**Decision:** OPAQUE (RFC 9807 / CFRG), ristretto255, with Argon2id as the key-stretching
function on the client, via `@serenity-kit/opaque`.

**Why:**
- The server never receives the password or a password-equivalent, not even at registration.
- A database dump is not enough to mount an offline dictionary attack; the attacker also needs
  the OPAQUE server setup secret (a Worker secret), and then still pays Argon2id per guess.
- The slow part (Argon2id) runs on the **client**. Cloudflare's free tier gives ~10 ms of CPU per
  request; a server-side Argon2/bcrypt/scrypt would not fit. Measured server cost of OPAQUE
  operations is ~0.5–3 ms.
- Rejected alternatives: *derived auth hash* (Bitwarden-style; the server would need a slow hash
  or a pepper to resist offline attacks, and the client sends a password-equivalent);
  *SRP-6a* (older, weaker security proofs, verifier enables offline attack after a dump).

**Parameters:** key stretching `argon2id` with **memory 64 MiB, iterations 3, parallelism 4**
(RFC 9106 §4 second recommended option, identical to serenity-kit's `memory-constrained` preset;
RFC 9106's first option, 2 GiB, is infeasible on phones). The parameter set has an id
(`ksf: "argon2id-m65536-t3-p4"`) stored per user, so it can be raised later via re-registration.
**The client never takes key-stretching parameters from the server:** it always uses the fixed
`OPAQUE_KSF` from `packages/crypto`, and the protocol only accepts known parameter ids, so a
malicious server cannot downgrade them.

**Details:**
- `userIdentifier` = normalized username (NFKC, lower-case, `[a-z0-9._-]{3,64}`). The username is
  also bound into the protocol as the OPAQUE client identifier on both sides.
- Passwords are **NFKC-normalized** (never trimmed) before OPAQUE and before local Argon2id, so the
  same password typed on different platforms yields the same keys.
- The OPAQUE **server setup** (long-term server keypair + OPRF seed) is created by
  `cf-setup.mjs` (`pnpm cf:setup` locally, or the Deploy workflow in the runner), piped straight
  into `wrangler secret put`, and stored only as the Worker secret `OPAQUE_SERVER_SETUP`. It is
  never printed, written to disk or readable back from Cloudflare, so there is no copy to leak and
  also none to restore: deleting the secret or the Worker locks every user out (operators are told
  so in self-hosting.md).
- Login state between `login/start` and `login/finish` is stored server-side in D1, is
  single-use, bound to the username, and expires after 60 s.
- **User enumeration:** for unknown usernames the server runs `startLogin` with a null record,
  which produces a response indistinguishable from a real one; `finish` then fails the same way
  as a wrong password. Registration and invite errors are generic.
- A wrong password fails on the client (`finishLogin` returns nothing); the client still calls
  nothing further. Repeated failures are rate limited server-side (§6).
- The WASM is vendored for Workers by `apps/server/scripts/vendor-opaque.mjs`, which extracts it
  from the pinned package and **verifies the SHA-256 of both the WASM and the JS glue**, failing
  closed (Workers forbid compiling WASM from bytes at runtime; the WASM must be a deploy-time module).
- Registration errors are generic (`registration_failed`) whether the credential is invalid or the
  username is taken. Registration start already requires a valid credential, so anonymous callers
  cannot probe usernames.

## 4. Key hierarchy

Full construction: [docs/architecture/crypto-key-hierarchy.md](docs/architecture/crypto-key-hierarchy.md).

```
master password ──OPAQUE (client Argon2id)──► export_key (64 B, per account+password)
export_key ──BLAKE2b-keyed("banaan/v1/kdf/password-wrap")──► Password Wrap Key (PWK)
Recovery Key (RK, 256-bit random) ──BLAKE2b-keyed(...recovery-wrap)──► Recovery Wrap Key (RWK)
                                  └─BLAKE2b-keyed(...recovery-auth)──► Recovery Auth Key (server stores SHA-256)
Account Key (AK, 256-bit random)  wrapped by PWK, by RWK, and per device by the Local Wrap Key
  ├─ X25519 private key (sharing)        wrapped by AK
  ├─ Ed25519 private key (signing)       wrapped by AK
  ├─ Vault Key(s) (VK, 256-bit random)   wrapped by AK (own vaults) / sealed to X25519 (shared, later)
  │     ├─ vault metadata                encrypted by VK
  │     └─ items                         encrypted by VK
  └─ refresh token at rest               encrypted by AK
```

**Why a random Account Key:** changing the password or using the recovery key only re-wraps AK;
vault data is never re-encrypted. Losing both the password and the recovery key means the data
is unrecoverable; this is intentional (no backdoor, no admin recovery).

### 4.1 Encryption envelope

Every ciphertext uses **XChaCha20-Poly1305-IETF** (`crypto_aead_xchacha20poly1305_ietf_*`) and is
serialized as `version (1 byte = 0x01) ‖ nonce (24 bytes) ‖ ciphertext‖tag`, base64url without
padding in JSON.
- **Nonces:** 24 random bytes from libsodium's CSPRNG per encryption. With 192-bit nonces the
  collision probability is negligible for any realistic number of messages.
- **Associated data (AD):** every encryption binds a purpose label and identifiers:
  the raw version byte `0x01`, then `"banaan/v1/" + purpose` followed by each identifier, each part
  length-prefixed (u16 BE) so the encoding is unambiguous. This prevents the server from swapping
  ciphertexts between items, vaults, users, devices or purposes. The complete list of contexts is
  in [crypto-key-hierarchy.md](docs/architecture/crypto-key-hierarchy.md#contexts-purpose--identifiers).
- Because the version byte is covered by the AD, it cannot be downgraded.
- The Account Key encrypts several kinds of data directly (private keys, vault keys, the refresh
  token). They are separated only by AD purpose labels, which is sound for an AEAD with random nonces.
- **Public-key integrity:** when an account is opened, both public keys are recomputed from the
  decrypted (authenticated) private keys and compared with the server's copy, and the
  self-signature is verified. A server cannot substitute its own keypair.

### 4.2 Subkey derivation

Subkeys are derived with **keyed BLAKE2b-256** (`crypto_generichash(32, label, key)`), a PRF, using
fixed domain-separation labels (`banaan/v1/kdf/...`). Each label is used for exactly one purpose.

### 4.3 Padding

Item and metadata plaintexts are padded with `sodium_pad` to a multiple of **256 bytes** before
encryption, so the server learns only coarse sizes.

### 4.4 Recovery key

- 32 random bytes, displayed once at signup as Crockford base32 in groups, with a 2-byte BLAKE2b
  checksum to catch typos, plus a printable "emergency kit". It is never sent to the server.
- The server stores `SHA-256(RecoveryAuthKey)` as a verifier. Recovery: the client proves
  possession by sending RecoveryAuthKey, receives AK wrapped by RWK, unwraps it locally, then
  performs a fresh OPAQUE registration for the new password and uploads the AK re-wrapped by the
  new PWK.
- **Proof of the Account Key:** knowing the recovery auth key is not enough to complete
  recovery. `recovery/start` returns a single-use, 5-minute challenge. `recovery/finish` must carry
  an Ed25519 signature, made with the account's signing key, over the challenge and every
  replacement value (new OPAQUE record, new wraps, new verifier). Only someone who actually
  unwrapped AK holds that key, so an observer who captured the auth key cannot replace the
  account's credentials.
- **The recovery key is rotated on every use:** the client generates a new one, uploads the new
  RWK wrap and the new verifier in the same request, and shows a new emergency kit. Every session
  is revoked and `passwordEpoch` goes up by one.
- **Rotation is enforced by the server only.** AK itself never changes, so the *old* recovery key
  (and the old password) can still open AK from any *earlier* copy of the wraps: a database backup,
  a D1 dump, or another device's local unlock record. Rotating after a suspected exposure therefore
  protects against an attacker holding only the old key, not one who also has an old copy of the
  data. Full Account-Key rotation (new AK, re-wrap everything) is planned (§9).
- **The new kit is never silently lost.** If the server may already have committed a new recovery
  key but the client could not confirm it (network error, 5xx, or a local failure afterwards), the
  client keeps and shows the new kit with a warning instead of discarding it.
- With 256 bits of entropy, a fast verifier hash is safe. The verifier comparison runs for unknown
  usernames too, against a dummy value.
- Checksum: `BLAKE2b` with a 2-byte output, keyed with `"banaan/v1/recovery-checksum"`.

### 4.5 Local (offline) unlock

A device that has logged in once stores AK wrapped by a **Local Wrap Key** =
`crypto_pwhash(Argon2id13, password, 16-byte random device salt, opslimit 3, memlimit 64 MiB)`.
libsodium's Argon2id runs with parallelism 1 (fixed by libsodium); OPAQUE's uses p=4. Stored
parameters are bounded on read: below the minimum is rejected (no weakening), above
opslimit 16 or memlimit 1 GiB is rejected (no denial of service), and non-integers are rejected.
This allows offline unlock (the OPAQUE export key needs the server). Stealing the device's storage
therefore allows offline guessing at Argon2id cost; this is the inherent price of offline access
and is mitigated by the password strength requirement. After a password change elsewhere, the old
password keeps unlocking this device's cache until it syncs, at which point the device is forced
to log in again.

### 4.6 Memory hygiene

Long-lived key material (AK, VKs, private keys) is held as `Uint8Array` inside the crypto Web
Worker and is `sodium.memzero`'d on lock and on **every** error path (registration, login, local
unlock, recovery and `openAccount` all wipe what they created when anything fails). Secrets of an
unfinished flow (password, export key, recovery key) expire from the worker after 2 minutes.
If the worker does not acknowledge a lock within 2 s, or errors, it is **terminated** and
replaced, which is a guaranteed wipe. Some secrets unavoidably pass through
JS strings, which cannot be wiped: the master password (from the input field), the OPAQUE export
key (the serenity-kit API returns base64), the recovery key text and auth key, the refresh token,
and JSON item plaintext. We keep those lifetimes short, never persist them unencrypted, and drop
all decrypted state on lock. JS cannot guarantee that copies made by the engine are erased.

## 5. Sessions and tokens

- After OPAQUE login the server issues an **access token** (15 min) and a **refresh token**
  (30 days, rotated on every use). Both are 32 random bytes, base64url, prefixed `bna_` / `bnr_`
  so leaks are recognizable by scanners.
- The server stores only `SHA-256(token)`. Tokens are sent as `Authorization: Bearer`, never as
  cookies (so there is no CSRF surface, and Tauri/Capacitor origins work the same as the web).
- **Refresh token reuse detection:** presenting an already-rotated refresh token revokes the whole
  session. Rotation is conditional on the old hash, so two concurrent refreshes cannot both
  succeed. Clients serialize refreshes across tabs with the Web Locks API, so honest clients never
  trigger reuse detection.
- Access tokens live in memory only. The refresh token is stored on the device **encrypted under
  AK**, so a locked device holds no usable bearer credential.
- Users can list and revoke their sessions. Recovery and password change revoke all sessions.

## 6. Server hardening (Cloudflare Worker)

- **Registration:** the first account must present the **bootstrap token** (Worker secret
  `BOOTSTRAP_TOKEN`, generated by `pnpm cf:setup` and shown to the operator once, or taken from
  `BANAAN_BOOTSTRAP_TOKEN` in CI so it never appears in logs). That account becomes admin and the
  bootstrap path closes permanently (a fixed `admin_claimed` primary key). Everyone else needs an
  **invite code**: 256-bit random (`bni_` prefix), stored as SHA-256, single-use, valid for 1–30
  days (default 7). This prevents someone else from claiming a freshly deployed instance.
- **Atomic multi-step writes:** D1 batches are transactions, but a conditional statement that
  matches no rows does not abort them. Every check that must hold for a write (invite still
  unused, admin not yet claimed, recovery key still current, caller still has write access) is
  therefore an in-batch **assert** (`apps/server/src/lib/guard.ts`): a NOT NULL violation that rolls
  back the whole batch. The register/finish race that this prevents is described in §11.
- An invite's validity is tracked by `used_at`, not `used_by`. Deleting a user therefore never makes
  their invite reusable.
- **Rate limiting** (D1 fixed-window counters; works on the free plan, no paid products):
  - login: 10 per 15 min per username, 30 per 15 min per IP;
  - registration start: 10 per hour per IP and 5 per hour per username;
  - registration finish: 10 per hour per IP;
  - recovery (start and finish share counters): 10 per hour per IP and per username;
  - refresh: 120 per 15 min per IP;
  - invite creation: 20 per day per admin.

  IPv6 clients are bucketed per **/64**. Once a key is over its limit, further requests in that
  window **do not write** to D1, so rejected traffic cannot burn the free-tier write quota.
  Over-limit responses are a generic `429`. Accepted trade-offs:
  - Per-username limits let an attacker temporarily block logins for a known username; this is
    accepted as the lesser evil against online guessing.
  - Authenticated users have no per-user write limits (invited users are trusted).

  Operators can add Cloudflare's free WAF rate-limiting rule as an extra outer layer.
- **Free-plan limits:**
  - at most 50 D1 queries per invocation, so item batches are capped at 40 items and 1 MiB;
  - item pulls are paginated (500 per page, ending on a revision boundary) to stay within CPU limits.
- **Validation:** every request body/param is validated with the shared zod schemas
  (`packages/protocol`), with exact lengths for keys, signatures and auth keys and explicit size
  limits (item ciphertext ≤ 64 KiB, request ≤ 128 KiB, batch ≤ 1 MiB). Malformed OPAQUE messages
  get `400`. All SQL uses bound parameters.
- **Authorization:** every vault/item route checks the caller's membership first (non-members
  get `404`, read-only members get `403` on writes), and every write batch re-asserts write
  membership inside the transaction. Admin routes require `is_admin`, which is read live on every
  request.
- **Login timing:** `login/finish` always runs the OPAQUE server finish, including for fake records,
  so known and unknown usernames cost the same.
- **Recovery** deletes every session and every pending login of the account in the same
  transaction, so a login started with the old password cannot complete afterwards.
- **Invite holders** can probe whether a username is taken: a taken username fails without
  consuming the invite. Anonymous callers cannot, because registration requires a valid
  credential from the first request.
- **Headers:** `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on API responses, CSP on assets (§7).
- **CORS:** only origins in the `ALLOWED_ORIGINS` var (defaults: the native app origins
  `http://tauri.localhost`, `tauri://localhost`, `https://localhost`). The web client is same-origin.
- **Logging:** no request bodies, tokens or OPAQUE messages are logged.

## 7. Client hardening

- **Content Security Policy** (web: `_headers` on the Worker's static assets, generated by
  `scripts/csp-hashes.mjs`; Tauri: `tauri.conf.json`; Android: a `<meta>` inserted by
  `apps/mobile/scripts/prepare-web.mjs`):
  `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-<import map>'; style-src 'self';
  img-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self';
  object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none';
  upgrade-insecure-requests; require-trusted-types-for 'script'; trusted-types angular angular#bundler default`.
  - `'wasm-unsafe-eval'` is required for the libsodium, OPAQUE and Argon2 WASM. It allows compiling
    WASM, not JS `eval`. There is no `'unsafe-inline'` and no `'unsafe-eval'`.
  - The only inline script is Angular's subresource-integrity **import map**. Its SHA-256 is
    computed after every build and pinned in the CSP. The build fails if `index.html` gains an inline
    `<style>` or an event handler. Critical-CSS inlining is disabled for the same reason.
  - **No inline styles:** component styles are forbidden (enforced by lint). Styling is Tailwind CSS
    utility classes in templates, compiled at build time into the one static, SRI-protected
    stylesheet; there is no styling runtime and no CSS-in-JS. So `style-src 'self'` works
    without nonces on every platform. Angular `[class]`/`[style.--x]` bindings use the DOM and
    CSSOM, which CSP allows.
  - **Native shells** use `connect-src 'self' https:` (Tauri also allows `ipc:`), because the user
    enters their own server at runtime. The rest of the policy is identical.
  - Other headers on the web: HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
    `Referrer-Policy: no-referrer`, COOP and CORP `same-origin`, and a restrictive
    `Permissions-Policy` (including `clipboard-read=()`).
  - **Crawlers:** a deployed instance must not be indexed or archived. `robots.txt` disallows
    everything, and `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex` is sent on
    static assets (`_headers`) and on every API response. The header covers crawlers that ignore
    `robots.txt`; it is hygiene against discovery, not an access control. `robots.txt` is stripped
    from the Capacitor bundle.
- **Trusted Types** are enforced. Angular uses its own policies. Banaan adds a narrow `default`
  policy (`src/trusted-types.ts`) that only creates *script URLs* for same-origin
  `worker-*.js` files emitted by our build; it defines no HTML or script conversions. Two
  dependencies (wasm-bindgen glue in OPAQUE, kdbxweb's webpack shim) probe `Function("return this")`
  to find the global object. Trusted Types blocks this, they fall back to `globalThis`, and the
  console notice is expected.
- **Subresource integrity** for the page's scripts, including lazily loaded chunks (import map).
  Web Workers are not covered: browsers apply neither import maps nor an integrity option to a
  worker's top-level script or to its imports. Workers are same-origin and served with the same
  headers. The stylesheet is SRI-protected too; the fonts it references (`media/*.woff2`) cannot
  carry integrity (browsers have none for `@font-face`), but their URLs come from that protected
  stylesheet, are same-origin and content-hashed, and sit in the same trust boundary as the
  scripts (§9).
- **No third-party origins:** no CDNs, analytics or telemetry, and no third-party font services. The
  two fonts (Fredoka, Nunito) are bundled into the build and served from our own origin
  (`font-src 'self'` on web, Tauri and Android), so loading them reveals nothing to anyone else.
- **XSS:** Angular templates only (auto-escaping). Lint bans `innerHTML`, `outerHTML`,
  `insertAdjacentHTML`, `bypassSecurityTrust*`, `eval`, `new Function`, `localStorage` and
  `sessionStorage`. Item URLs are opened only for `http:`/`https:`, with `noopener noreferrer`.
- **Storage:** IndexedDB holds only ciphertext, wrapped keys, a random device id and preferences
  (auto-lock, clipboard timeout, server URL). Nothing sensitive goes in localStorage, sessionStorage,
  cookies or URLs. The router uses hash URLs that never contain secrets (invite codes and recovery
  keys are typed, never linked).
- **Locked means empty:** while locked (and while the recovery kit is shown) the app shell is not
  rendered at all, so no vault UI exists in the DOM or the tab order. Locking takes effect
  synchronously in the UI (state, access token, rendering) before the worker is wiped, so a busy
  or stuck worker can never delay it. A lock epoch prevents in-flight saves, syncs or token
  refreshes from putting decrypted items or a new access token back after a lock. Exception: a
  recovery kit that is being shown stays on screen after a lock, because it is the only copy of a
  key the server already rotated to. Locking wipes the worker's keys,
  drops the access token and clears every decrypted signal.
- **Auto-lock:** default 5 minutes idle, measured on the wall clock so a suspended device locks
  on wake. The mobile app locks immediately when it goes to the background. Configurable under
  Settings → Advanced.
- **Clipboard:** copied secrets are cleared after 30 s. Browsers only allow clipboard writes while
  Banaan is focused; a clear that fails (because the user switched apps to paste) stays pending and
  is retried as soon as Banaan regains focus or becomes visible, and on every lock. Banaan never
  reads the clipboard. **Limitation:** OS-level clipboard history (Windows Clipboard History and
  cloud sync, Android keyboard clipboards and the Android 13+ preview) may keep a copy; native
  clipboard bridges that mark copies as sensitive are planned (§9).
- **Password policy:** the master password needs at least 12 characters **and** a zxcvbn score ≥ 3
  (zxcvbn-ts, computed locally, dictionaries lazy-loaded).
- **Crypto off the UI thread:** every key operation runs in a dedicated module Web Worker. The worker
  exposes an allowlist of methods; errors cross the boundary only as their class name. The UI bundle
  contains no libsodium.
- **KeePass import:** the untrusted `.kdbx` file is parsed in a **separate, short-lived worker
  that holds no Banaan keys**. It is terminated after every import, on error, or after a 3-minute
  timeout, so a malicious file (huge KDF settings, a decompression bomb, a parser bug) can at worst
  hang or crash that worker. The file size (64 MiB, key file 1 MiB) is checked before the file is
  read, and buffers are transferred, not copied. The decrypted entries come back to the UI thread,
  which renders decrypted items anyway, and are validated and encrypted in the crypto worker.
  Limits inside the parser: 10,000 entries, field lengths capped, Argon2 bounded (≤ 1 GiB,
  ≤ 1000 iterations), recycle bin skipped. `kdbxweb` is patched
  (`patches/kdbxweb@2.1.1.patch`) only to stub Node's `crypto` module in browsers.
- **Server responses are untrusted:** every server value that reaches a key operation (key
  bundle, user/vault/item ids, OPAQUE messages, wrapped keys, vault and item records) is
  schema-validated in the crypto worker. Returned identities (user id, username, password epoch)
  are cross-checked against what the client asked for.
- **Tokens across tabs:** refresh-token rotation is serialized with the Web Locks API.
- **Forms:** Angular Signal Forms (`@angular/forms/signals`, stable since v22). Form state is
  plain component signals in memory, like before: password, setup-token/invite-code and
  recovery-key fields are cleared after every successful submit and whenever the auth screen
  changes mode; after a failed attempt they stay so the user can correct and retry. The password
  strength estimate counts only for the exact password and username it was computed for, so an
  older estimate can never let a weak master password through. The server address must be
  `https:` or `http:` to exactly `localhost`/`127.0.0.1`, without credentials (parsed with `URL`).
  On native shells the address can be changed again ("Change server", `SessionService.changeServer`)
  only in the signed-out `signin`/`setup` states with **no stored account, no pending recovery
  kit and no sign-in, sign-up or recovery in flight** (`authInFlight`): a stored account's keys and refresh token belong to its server, so switching would need a
  sign-out first. The new address goes through the same validation. Submit buttons stay enabled
  while a form is invalid (UI review 2026-11-10): Signal Forms still runs the submit action only
  for a valid form, so this changes feedback, not what is accepted.
  The item editor keeps unsaved edits across syncs and always saves against the revision it
  loaded, so a newer version from another device is never overwritten silently: the server
  rejects the stale revision, the editor rebases the draft on the latest version and only a
  second, explicit save (after a banner saying so) replaces it. Also, the whole app shell (with
  every vault form) leaves the DOM on lock. `[formRoot]` prevents the native submit, so
  `form-action 'none'` still holds. Every control is a `*Field` component (`ui/fields/`)
  whose `autocomplete` comes from the form schema and defaults to `off`;
  only the auth screen's username and passwords ask for autofill. `off` is a request, not a
  guarantee: Chromium browsers may still offer to save or fill `type=password` inputs. Accepted
  residual risk on the web (Tauri's WebView2 autosave is off, Android WebView doesn't save
  passwords): a browser could offer to store an item or KeePass password under the Banaan origin.
  To keep that unlikely, only the auth screen and the item editor are native `<form>`s; the
  KeePass import runs Signal Forms' `submit()` from a plain button, so there is no native
  submission to trigger a "save password" prompt. After a successful import the KeePass password
  and key file are both cleared (kept after a failure for a retry). All text controls set `spellcheck="false"`,
  `autocorrect="off"` and `autocapitalize="off"` without exception, notes and item names
  included: field contents may be secrets, and browser "enhanced" spell checking sends text to a
  remote service. Control ids are Signal Forms' generated field names (form structure only, never
  values). Angular's
  experimental **WebMCP** integration (`experimentalWebMcpTool`, `provideExperimentalWebMcpForms`),
  which exposes forms to in-browser AI agents, is **never** enabled: it would offer password and
  vault fields to third-party agent tooling.

## 8. Platform shells

- **Tauri (desktop):** item links are not opened on desktop (there is no opener or navigation
  permission); users copy them instead. The CSP is the one from §7 with `ipc:`,
  `http://ipc.localhost` and `https:` in `connect-src`, and without `upgrade-insecure-requests`
  (the app itself is served from `http://tauri.localhost` on Windows). A separate `devCsp`, used
  only by `tauri dev`, additionally allows the local Worker (`http://localhost:8787`) and the dev
  server's live-reload socket; release builds never include it,
  `freezePrototype`, `withGlobalTauri: false`. **No capabilities/permissions** are granted to the web
  view; there are no custom commands and no plugins. Release builds use LTO, are stripped, and abort
  on panic. `Cargo.lock` (generated by the first build, then committed) pins crate versions.
- **Capacitor (Android):**
  - backups: `allowBackup="false"`, plus data-extraction rules that exclude everything from cloud
    backups and device transfer;
  - network: `usesCleartextTraffic="false"`, and a network-security config that trusts only system
    CAs (no user-installed CAs);
  - screen: `FLAG_SECURE` blocks screenshots, recording and recents previews;
  - WebView: debugging disabled, logging off, mixed content off;
  - plugins: only `@capacitor/app`, used to lock on background (lazy-loaded only on Android);
  - the template's unused `FileProvider` and Cordova `<access origin="*">` were removed.

  Capacitor serves files from `https://localhost`, which is in the default `ALLOWED_ORIGINS`.
- **Signing:** desktop installers and Android release builds are unsigned in this repository.
  Forks must sign with their own keys, kept as CI secrets.

## 9. Known limitations (accepted, documented)

- **Rollback / withholding:** a malicious server can serve older ciphertext of an item or hide
  items. Planned mitigation: a signed per-vault manifest (Ed25519) with monotonic revision.
- **Public key substitution (sharing, not yet shipped):** the server distributes public keys. The
  UI will show fingerprints for out-of-band verification.
- **Metadata:** item counts, coarse sizes, timestamps, membership and IP addresses are visible to
  the server/Cloudflare.
- **Web client delivery:** the web app is served by the same server it protects against; a
  malicious operator could serve modified JavaScript (SRI only protects against tampering in
  transit/CDN, not against the origin). The desktop and mobile apps do not have this weakness for
  their bundled code.
- **Offline edits:** not yet supported; offline the vault is read-only.
- **Account Key rotation** (after a suspected compromise of an old password or recovery key plus an
  old copy of the data) and an authenticated **"regenerate recovery key"** action are planned.
- **OS clipboard history** may retain copied secrets (see §7); native sensitive-clipboard bridges
  for Android and Tauri are planned.
- **Untrusted parsers** (KeePass) run in a key-less worker but share the page's origin; a parser
  exploit could talk to the UI thread like any same-origin script would.
- **Passphrase generator:** not shipped yet (needs a vetted word list).
- **PIN unlock (planned):** valid only while the app process holds an in-memory ephemeral key; a
  restart requires the master password. Five failed attempts force a full lock.

### Dependency advisories

Known vulnerabilities in dependencies that have no fixed version we can adopt yet (none exists, or
it is still inside the 14-day cooldown, policy §3), each with an assessment of
whether and how Banaan is affected ([dependency policy](docs/dependency-policy.md) §6). Entries are
added by the `deps` skill (either mode) or by hand, and removed once a fix is adopted.

Reviewed 2026-12-28 (`deps update`, against the open Dependabot alerts, `pnpm audit` and osv-scanner).

- **Android build tooling (Android Gradle Plugin 8.13.0 and its test platform), 55 Maven alerts.**
  Netty 4.1.110.Final and 4.1.93.Final (`netty-codec-http` 19 advisories, `netty-codec-http2` 9,
  `netty-handler` 7, `netty-codec` 3, `netty-common` 2, `netty-handler-proxy` 1, e.g.
  [GHSA-c4c3-7fpv-j4q5](https://github.com/advisories/GHSA-c4c3-7fpv-j4q5)), Bouncy Castle 1.79
  (`bcprov-jdk18on`: [GHSA-9pwp-9qqc-pr26](https://github.com/advisories/GHSA-9pwp-9qqc-pr26),
  [GHSA-574f-3g2m-x479](https://github.com/advisories/GHSA-574f-3g2m-x479), GHSA-qp49-qgx5-5m26,
  GHSA-p93r-85wp-75v3, GHSA-c3fc-8qff-9hwx,
  [GHSA-cggx-vw4r-j93f](https://github.com/advisories/GHSA-cggx-vw4r-j93f); `bcpkix-jdk18on`: GHSA-wg6q-6289-32hp), Guava
  33.3.1-jre and 32.0.1-jre ([GHSA-xxph-c9ww-hj94](https://github.com/advisories/GHSA-xxph-c9ww-hj94)),
  protobuf-java/-kotlin 3.24.4 ([GHSA-735f-pc8j-v9w8](https://github.com/advisories/GHSA-735f-pc8j-v9w8)),
  commons-compress 1.21 (GHSA-4g9r-vxhx-9pgx, GHSA-4265-ccf5-phj5), jose4j 0.9.5
  ([GHSA-3677-xxcr-wjqv](https://github.com/advisories/GHSA-3677-xxcr-wjqv)) and jdom2 2.0.6
  ([GHSA-2363-cqg2-863c](https://github.com/advisories/GHSA-2363-cqg2-863c)).
  *How they get in:* the buildscript `classpath` of `apps/mobile/android/build.gradle` (AGP 8.13.0,
  from Capacitor's Android template; this root classpath wins over `@capacitor/android`'s own; plus
  `com.google.gms:google-services` 4.4.4, resolved but only applied when a `google-services.json`
  exists, which it does not) and AGP's internal unified-test-platform configurations (gRPC/Netty,
  used only for connected-device tests). Derived from the graph `android-deps.yml` submitted and
  the Gradle build files, not from a Gradle dependency report (not run: no Android SDK where this
  was assessed); none of these packages is declared on the APK's runtime path (AndroidX, Cordova
  framework, Kotlin stdlib, coroutines). The `runtime` scope (§10) makes this checkable from the
  next graph submission on. *Affected?* Not in the app: they never ship to users. They run inside the Gradle
  build on CI and developer machines, on inputs we control or that come over HTTPS from Google's
  Maven/SDK repositories (our own sources and resources, our own signing keystore for Bouncy
  Castle); the Netty/gRPC code serves the device test runner, which no workflow uses (`android.yml`
  builds a debug APK, no connected tests). The residual risk is a build-time one, bounded like any
  build-tool code (no secrets in the dependency-graph job, the debug build uses no signing secrets).
  *Fix:* none within reach: AGP 8.13.2 (latest 8.13.x) still uses Bouncy Castle 1.79 and gRPC
  1.69.1 (checked in its published POMs), and the Android Gradle setup follows Capacitor
  (dependency policy §2). Resolved by a Capacitor update whose template moves to a newer AGP,
  together with the matching AGP bump in `apps/mobile/android/build.gradle` (a Capacitor npm
  update does not rewrite that file; `cap migrate` or by hand; a Capacitor major is proposed only).
  These alerts are now `development`-scoped (§10, "Android dependency graph").
  *Alerts:* dismissed on 2026-12-16 as "tolerable risk", each with a comment pointing here.
  Dependabot can't update a dependency that no build file declares, so its security-update runs
  for them failed (`dependency_not_found`). A new advisory opens a new alert, which the `deps` skill
  assesses again; when the AGP bump above lands, re-check the graph for anything left.
  *New since then (2026-12-23):* GHSA-cggx-vw4r-j93f (High, `bcprov-jdk18on` < 1.85: RSA PKCS#1
  verification skips the last two hash bytes in one encoding), alert 114, `development` scope, still
  open. Same package, path and assessment as the other Bouncy Castle advisories above: build-time
  only, not in the APK, and Banaan's own code does not call Bouncy Castle.
- **org.json:json 20250517** ([GHSA-ghc9-756g-vrcv](https://github.com/advisories/GHSA-ghc9-756g-vrcv),
  Medium): `testImplementation` of `@capacitor/android`'s own library project, i.e. its JVM unit
  tests. Not in the APK (Android provides its own `org.json`) and those tests are not run by any
  workflow. Resolved when `@capacitor/android` moves to 20260719 or later. Its alert is
  dismissed along with the build-tool alerts above.
- **hono 5.0.2**, four advisories from hono's own repository that the global advisory database does
  not list yet, so no scanner or Dependabot alert reports them; `main`'s 4.13.16 had all four too:
  - [GHSA-mw99-gmf7-9h45](https://github.com/honojs/hono/security/advisories/GHSA-mw99-gmf7-9h45)
    (High, fixed in 5.0.5): a `HEAD` request leaves a streaming `GET` body running. Not reachable: no
    route returns a stream, every `GET` route answers with `c.json(…)`.
  - [GHSA-c3fr-c59r-vjqg](https://github.com/honojs/hono/security/advisories/GHSA-c3fr-c59r-vjqg)
    (Medium, fixed in 5.0.5): unescaped output of `renderToReadableStream()`. Not reachable: the
    server uses no JSX.
  - [GHSA-j3r2-rrfw-mq2r](https://github.com/honojs/hono/security/advisories/GHSA-j3r2-rrfw-mq2r)
    (Medium, fixed in 5.0.3): `validator()` skips validation for some `Content-Type` headers. Not
    reachable: `hono/validator` is not imported; bodies go through zod in `lib/http.ts`.
  - [GHSA-4g8q-x826-x59j](https://github.com/honojs/hono/security/advisories/GHSA-4g8q-x826-x59j)
    (Medium, fixed in 5.0.3): `TrieRouter` can miss middleware on a route that ends in a regexp
    parameter. Not reachable: no route has a regexp parameter, and Hono picks `RegExpRouter` here.

  *Decision:* 5.0.2 rather than 5.0.3, because 5.0.3 (and 4.13.27) adds an advisory `main` does not
  have ([GHSA-fp85-3h2p-83r3](https://github.com/honojs/hono/security/advisories/GHSA-fp85-3h2p-83r3),
  quadratic `validator()`), and an update may not introduce one. Resolved by 5.0.5, old enough from
  2027-01-05 09:18 UTC; not reachable and not GitHub-reviewed, so no cooldown exception.
- **field-offset 0.3.6** (no advisory id yet; a use-after-free reachable from safe code through
  `apply_mut`, [upstream issue 31](https://github.com/Diggsey/rust-field-offset/issues/31)): via `gtk`
  0.19 → `tauri`, `wry`, `tao`, `muda`, only on Linux. Found by hand on 2026-12-28: neither scanner nor
  Dependabot reports it, but the author yanked 0.3.2 to 0.3.7 on 2026-12-27. *Affected?* Not in
  what we ship: the desktop app is Windows-only (`desktop.yml`), where gtk and field-offset are not
  compiled, and Banaan does not call field-offset itself. *Decision:* stay on 0.3.6, the version
  `main` already had (a yanked version keeps working from the lockfile). The fix, 0.3.8, was
  published 2026-12-27 and has no GitHub-reviewed advisory, so it does not qualify for a cooldown
  exception (policy §3); 0.3.1, the newest older version that is not yanked, brings back memoffset
  0.5.6 ([GHSA-wfg4-322g-9vqv](https://github.com/advisories/GHSA-wfg4-322g-9vqv)). Resolved by
  0.3.8 or later from 2027-01-10 20:13 UTC.

## 10. Supply chain

- **Updates and vulnerabilities follow the [dependency policy](docs/dependency-policy.md):**
  releases are adopted only after a 14-day cooldown, enforced for npm by pnpm itself
  (`minimumReleaseAge`, which also checks the lockfile); `trustPolicy: no-downgrade` rejects
  releases with weaker publish provenance than earlier ones; vulnerabilities are found with
  `pnpm audit` and a pinned, checksum-verified osv-scanner (npm and Cargo). The `deps` skill
  (`.claude/skills/deps`) applies it in two modes, `audit` (vulnerabilities only) and `update`
  (updates, then fixes or documents every vulnerability left), and opens pull requests; it never
  merges.
  Exceptions to the cooldown are exact versions with a reason and an end date, and waive only the
  age check, never the trust policy: security fixes only for GitHub-reviewed, High/Critical
  advisories in shipped code (a fresh "fix" release is exactly what a hijacked maintainer account
  would publish), and the versions already locked when the policy started (expire 2026-11-20).
  **Both modes may add a security exception (decided 2026-12-17).** Until then only the audit
  skill could, to keep that power in the narrow run; with the skills merged, update mode must fix
  what it finds too, and forcing it to leave a qualifying High/Critical fix for a separate run would
  only delay the fix. One condition was added: the vulnerable version must already be on `main`,
  so an update can never introduce an advisory and then fast-track its brand-new fix (it is
  dropped instead). Until now the conditions were only instructions; `release-age.mjs guard` now
  checks them mechanically and fails closed:
  - *Canonical `pnpm-workspace.yaml`:* pnpm reads the file as YAML, the guard as text, and YAML
    offers many spellings of one setting (lone CRs as line breaks, escaped or quoted keys, flow
    lists, anchors, tags). The guard therefore accepts only a plain form both read alike: the
    known top-level keys (`packages`, `allowBuilds`, `minimumReleaseAge`,
    `minimumReleaseAgeExclude`, `trustPolicy`, `overrides`, `patchedDependencies`), each once; no
    lone CR, tab, BOM, Unicode line break, double quote or backslash; no anchors, aliases, tags,
    flow collections, block scalars or complex keys; and `minimumReleaseAgeExclude` as `[]` or a
    plain block list; `allowBuilds` is read just as strictly (only `  name: true|false` lines, each
    name once; YAML's `True`/`TRUE`/`'true'` and items after a blank line or comment no longer slip
    past). This also protects the guard's older checks (registry, escape hatches), which an escaped
    key could previously slip past. A new top-level key needs a reviewed change to the guard's list.
  - *Other pnpm configuration:* a root `.pnpmfile.cjs`/`.mjs` runs on every install, and its
    `updateConfig` hook can switch the cooldown or trust policy off without `pnpm config get`
    showing it. The guard therefore rejects any `.npmrc` or pnpmfile (tracked, untracked or
    ignored; at the root from a directory listing, elsewhere as git lists it; names compared
    case-insensitively, because pnpm on Windows and macOS loads `.PNPMFILE.CJS` too) that appears,
    changes or disappears, and a `pnpmfileChecksum` in `pnpm-lock.yaml`; these files, and nested
    `pnpm-workspace.yaml` files, are also process files the skill may not touch.
  - *`packageManager`:* pnpm installs and runs the version `package.json` names (also through
    `devEngines.packageManager`), and an older one may not know `minimumReleaseAge` or
    `trustPolicy` at all. The root `package.json` must be canonical JSON (2-space, no duplicate
    keys or escaped key names, which JSON parsers resolve differently from a text match), its
    `devEngines` and `engines` may not change, and `packageManager` may only move to a same-major
    pnpm release past the cooldown, never be removed or name another tool.
  - *`minimumReleaseAge` bounds:* a huge value (around 1.5e14 minutes) overflows inside pnpm 12
    and switches the cooldown off while the diff looks like a stricter setting. The guard accepts
    only safe integers up to one year (525600), and with `--skill` no change at all.
  - *Exceptions:* a new entry is a release (no prerelease) that the branch's lockfile installs,
    alone under a `# security fix <GHSA id>[ for <package>], …` comment whose GHSA GitHub
    (github.com, via `gh`) has reviewed, not withdrawn and rated High or Critical, and which names
    the npm package; `main`'s lockfile must hold a vulnerable version of that package. A direct
    entry must be patched (same major, at or above a first patched version, outside the vulnerable
    ranges). A parent (`for <package>`) must, according to the branch's lockfile, depend directly
    on a fixed version of the package, and some version of it must pull a vulnerable one in on
    `main`; deeper chains are not excepted. The branch's lockfile is written by the agent the guard
    checks (and `pnpm install --frozen-lockfile` trusts its snapshot dependencies), so the parent's
    manifest on the npm registry must also declare the package, in a range the locked version
    meets, and the lockfile reader fails on any key it cannot read.
  - Every new exception gets its own commit, is flagged at the top of the PR and is reviewed by
    `appsec-reviewer`.

  **Residual risk:** the guard cannot check that the code ships to users, that the version is the
  smallest fix, or that a parent's new release contains nothing else; the reviewer and the
  maintainer check those. Environment variables are not part of the repository and are not
  checked. The guard runs inside the agent's own session, against its local `origin/main` ref, so
  it bounds a misled agent that follows its instructions, not one that skips the guard; the PR
  review is the final control (a CI job running `main`'s guard on `deps/*` PRs would close that gap
  and is on the roadmap).
- **Gradle wrapper (Android build):** `gradlew` downloads the Gradle distribution named in
  `apps/mobile/android/gradle/wrapper/gradle-wrapper.properties` and runs it. The download is
  pinned with `distributionSha256Sum`, so a tampered or substituted archive fails the build instead
  of running. The value is Gradle's published SHA-256 for that exact archive, cross-checked against
  both `services.gradle.org/…/<archive>.sha256` and gradle.org/release-checksums; the committed
  `gradle-wrapper.jar` matches a published wrapper JAR checksum. Changing the Gradle version means
  updating the checksum the same way, in the same change.
- **Android dependency graph** (`android-deps.yml`): Gradle has no lockfile GitHub can read, so
  this workflow resolves the Android shell's dependencies and submits them to the dependency graph
  (on pushes to `main` that touch `apps/mobile` or the lockfile), so Dependabot alerts cover them.
  GitHub's "Automatic dependency submission" stays **off**: it cannot build this project
  (Capacitor's Gradle modules come from `node_modules`) and runs a GitHub-managed, unpinned
  workflow. The Gradle build runs third-party build code, so it gets a read-only token and only
  uploads the graph as an artifact; a separate job that runs no project code submits it with
  `contents: write`. The action validates the Gradle wrapper JAR. The workflow uses no caches at all (no
  Gradle or pnpm cache, so no proprietary cache provider and nothing for the build to poison).
  Build scans stay off. **Scope (decided 2026-12-15):** every configuration stays in the graph,
  including the buildscript classpath (Android Gradle Plugin), AGP's test-platform
  configurations, test classpaths and Gradle itself, because that code runs in CI and on
  developer machines and its advisories should stay visible; excluding it
  (`dependency-graph-exclude-configurations`) would hide them. Instead
  `DEPENDENCY_GRAPH_RUNTIME_INCLUDE_CONFIGURATIONS='.*[Rr]eleaseRuntimeClasspath'` (a whole-name regex that must cover every shipped variant, flavours included) marks only what ships
  in the APK as `runtime`; everything else is `development`. A `runtime` alert is shipped code
  and is fixed like any other; `development` alerts are build-tool advisories, fixed where we
  can (e.g. the Gradle wrapper) and otherwise assessed in §9. The Gradle wrapper is 8.14.8 (fixes
  GHSA-mqwm-5m85-gmcv and GHSA-w78c-w6vf-rw82 in 8.14.3); AGP follows Capacitor (dependency
  policy §2).
- **Dependency automation threat model.** The skills run unattended with a GitHub identity that can
  push branches. Risks and mitigations:
  - *Prompt injection:* advisory text, release notes, changelogs, tool output and PR comments are
    attacker-controllable. The skills treat them as data, act only on structured, registry-checked
    facts, quote instruction-like text under "Suspicious content", and never paste external text
    into a PR outside code blocks (policy §10).
  - *Third-party code with a token:* the verification gate runs tests, builds, `ng update`
    migrations and Cargo build scripts of updated dependencies, outside `allowBuilds`. Accepted
    residual risk, bounded by the cooldown and trust policy, by a token without the `workflow`
    scope, by dispatching only `desktop.yml`/`android.yml` (never `deploy.yml`), and by the
    repository settings the policy requires before scheduling (protected `main` with reviews, the
    `production` environment limited to `main` with a reviewer, CODEOWNERS on process files).
  - *Self-learning:* a skill may commit changes only to its own `SKILL.md`; anything else is a
    proposal in the PR text. Runs follow the skill and policy from `main`, so an unmerged
    self-update steers nothing, and run the `scripts/deps` helpers copied from `main`, so a PR
    branch cannot weaken its own checks. Learnings may not suppress advisories (accepted only via
    §9), and `release-age.mjs guard` mechanically rejects a lowered cooldown, a changed trust
    policy, added escape hatches, new `allowBuilds` entries, registry or `.npmrc` changes,
    versionless or unparseable exceptions, new exceptions that do not pass the checks above, and
    process-file edits beyond the skill's own `SKILL.md` (update mode may also move the
    osv-scanner pin's version and checksums: with those blanked out the file must equal `main`'s
    byte for byte, and the new pin must name a newer osv-scanner release, not a prerelease or
    draft, past the cooldown, with the release date in its comment, whose
    `osv-scanner_SHA256SUMS` asset, fetched from github.com, has exactly those checksums; because
    releases are mutable, that asset and every pinned binary must also be unchanged for the whole
    cooldown).
    Renames count as a deletion plus an addition, paths are read NUL-separated so git never
    quotes them, and process paths match case-insensitively (git on Windows and macOS checks
    `.CLAUDE/x` out into the real `.claude/`). With `--skill` it also requires `origin/main` as
    the base, a `deps/<mode>` branch, a clean working tree with no file marked skip-worktree or
    assume-unchanged, the files it reads byte-equal to `HEAD` (`git hash-object`, so a stale
    stat cache cannot hide an edit either; what it checks is what is committed), and no two
    tracked paths that differ only in case, and rejects malformed arguments. Self-updates are limited to the Learnings and the steps the
    run carried out.
  - *Scanner integrity:* osv-scanner is pinned by version and SHA-256 (taken from its release's
    checksum file, so it protects against later tampering, not a compromised release), cached
    outside the repo in a user-only directory, and re-verified right before each run.
  - Inputs that reach URLs or `gh api` paths (package names, versions, tags, repositories, branch
    names) are validated and encoded; nothing runs through a shell.
- Exact versions for security-critical dependencies (`libsodium-wrappers-sumo`,
  `@serenity-kit/opaque`, `kdbxweb`, `hash-wasm`), lockfile committed, CI uses
  `pnpm install --frozen-lockfile`.
- OPAQUE WASM and JS glue hashes pinned in the vendoring script (fail closed).
- `libsodium-sumo` (a transitive dependency) is pinned through `overrides` in `pnpm-workspace.yaml`.
- **Security overrides** (`pnpm-workspace.yaml`, exact versions, each removed once its parent pulls
  a fixed version):
  - `@xmldom/xmldom` 0.8.15 for `kdbxweb` only (`kdbxweb>@xmldom/xmldom`): kdbxweb 2.1.1 allows
    only `^0.7.4` and has no newer release. Shipped: the KDBX import worker has no `DOMParser`, so
    kdbxweb parses the untrusted file's XML with xmldom (15 advisories in 0.7.13). The override
    crosses xmldom's 0.7 → 0.8 line. Reviewed (crypto-auditor, appsec-reviewer, §11): protected
    values (base64 in the XML, decrypted from one keystream in document order) import unchanged;
    0.8 rejects every input 0.7 rejected (undefined entities, DTD entities, two roots, unclosed
    tags), expands no DTD entities and fetches nothing; error text never leaves the worker.
    **Accepted behaviour change:** 0.8 normalises line endings in the raw XML before parsing, so
    *unprotected* values (titles, user names, URLs, notes, custom fields without memory protection,
    and a password whose protection was turned off in KeePass) get CR/CRLF, U+0085 and U+2028
    turned into `\n`. CR/CRLF is what any XML 1.0 parser does, KeePass's own included; only
    U+0085/U+2028 go further (XML 1.1). A password containing those characters in an unprotected
    field would import changed; we accept that instead of patching kdbxweb further. The importer
    tests (Node, so through xmldom) pin this, the protected-value handling and the rejected inputs;
    the e2e KeePass import passes. Other `@xmldom/xmldom` consumers keep 0.9.12.
  - `plist` 5.0.1 for `@capacitor/cli`, `native-run` and `simple-plist` (its only consumers), which
    allow only `^3` (GHSA-rwwr-mcmf-whxp, High: a small binary plist exhausts memory). Build-time
    only: the Capacitor CLI calls it for iOS projects and devices, which Banaan does not have, but
    also loads it (without calling it) in `cap sync android`. The
    advisory covers everything below 5.0.1, although 3.1.1 has no binary parser at all; we override
    anyway so the finding is resolved rather than argued away. The override crosses two majors (5.x
    is ESM-only, loaded through Node's `require()` of ES modules, Node 24). Checked by loading the
    CLI, `native-run` and `simple-plist` modules that use it and round-tripping an XML plist.
- Build scripts of dependencies are denied by default (pnpm `allowBuilds`); only `workerd`
  (Cloudflare's runtime binary) is allowed.
- Patched dependencies are recorded in `patches/` and are reviewable: `kdbxweb` gets only a
  `browser` field that stubs Node's `crypto`.
- **CI runner images** use versioned labels (`ubuntu-24.04`, `windows-2025`), never `*-latest`, so
  an OS upgrade only happens through a reviewed commit. Accepted residual risk: GitHub-hosted
  images cannot be pinned to a digest and GitHub rebuilds them about weekly, so the preinstalled
  software changes without a commit. We trust GitHub as the runner operator anyway (it executes
  every job and holds the secrets), and the workflows install their own toolchains instead of
  using the image's (policy §2); exact pinning would need self-hosted runners or container jobs,
  which cost more than they protect here. The toolchains are exact versions recorded in the repo
  (`.node-version`, the JDK build in `android.yml`, `rust-toolchain.toml`) and follow the 14-day
  cooldown, so a compromised or broken toolchain release does not reach CI on publication day.
- GitHub Actions are pinned to full commit SHAs. The Android build uses only `@capacitor/app` as a
  plugin; the Tauri app uses no plugins. `Cargo.lock` is committed once generated.
- Password-strength estimation uses `@zxcvbn-ts/*` (exact versions), loaded lazily, offline.
- **Tailwind CSS** (`tailwindcss`, `@tailwindcss/postcss`, `postcss`; exact versions, dev-only)
  runs only at build time and ships no code to users; its output is plain CSS. It brings
  prebuilt native binaries (`@tailwindcss/oxide`, `lightningcss`) that execute during the build;
  they arrive as platform-specific packages from the lockfile and need no install scripts, so
  `allowBuilds` stays unchanged. We pick releases that are at least two weeks old.
- **`eslint-plugin-better-tailwindcss`** (4.12.0, exact, dev-only, MIT, released 2026-12-08) runs
  in `pnpm lint` for one rule: `enforce-canonical-classes`, which calls Tailwind's own
  canonicalizer and can rewrite class strings with `--fix`. It never ships to users. It adds 15
  new lockfile entries (e.g. `synckit`, `valibot`, `tailwind-csstree`; others such as `jiti` and
  `enhanced-resolve` were already present), all from the public npm registry, none with install
  scripts, so `allowBuilds` stays unchanged. Like every lint plugin it executes
  with the developer's and CI's permissions, which is the accepted cost of a maintained, AST-based
  check over a hand-written regex script. Review autofix diffs like any other change.
- **Fonts:** `@fontsource-variable/fredoka` and `@fontsource-variable/nunito` (5.3.1, exact,
  dev-only, SIL OFL 1.1, released 2026-12-06). They contain CSS/SCSS, JSON metadata, an empty type-declaration
  stub and `woff2` files: no JavaScript, no dependencies, no install scripts. Only `wght.css`
  (upright, variable weight) is imported, so 8 `woff2` subsets ship. The build copies the files into the app, so they ship to users
  as static fonts from our own origin. A font file is parsed by the browser engine; that is the
  accepted residual risk of any font, kept small by pinning, the lockfile integrity hashes and
  well-known upstream sources.
- Build-time tool downloads: the Tauri CLI fetches its NSIS/WiX packaging tools from Tauri's
  official releases and validates their hashes; the Android command-line tools are verified
  against the SHA-1 published in Google's repository index.
- **PR-title check** (`pr-title.yml`): PRs are squash-merged only (a repository setting), so the
  PR title becomes a commit header on `main` and is checked before the merge. The title is
  attacker-controlled, so the workflow uses the `pull_request` event (never `pull_request_target`:
  no secrets, read-only token), `contents: read`, a checkout without persisted credentials, and
  passes the title through an environment variable instead of interpolating it into a shell step.
- **Protected `main`** (a repository ruleset, not in the repo; dependency policy §8 lists it for
  forks): no deletion or force-push; a merge needs the CI checks (lint, typecheck, unit and e2e
  tests, the PR-title check and the secrets & deployment-detail guard) to pass, and CodeQL to
  report no High/Critical security alert. Required checks also block direct pushes. Repository
  admins may bypass from the merge box only (e.g. during a GitHub Actions outage). Commit headers on
  `main` are guaranteed by the required PR-title check alone: squash merges take the PR title, so
  PR commits never land and the guard no longer checks commit messages. No required review yet,
  because a sole maintainer can't approve their own PRs; add one when there is a second maintainer.
- **Dependabot and CodeQL** (free GitHub features). Dependabot version updates cover only GitHub
  Actions, with the policy's 14-day cooldown and a grouped PR; npm and Cargo updates stay with
  `deps update` (`ng update`, families, crypto-package rules, guard, and an age check for every
  crate: Dependabot's cooldown does not cover indirect dependencies, and a Cargo update pulled in
  crates younger than 14 days). Security alerts and
  security-update PRs cover every ecosystem; Dependabot does not delay security updates, so such a
  PR follows the cooldown exception rules of the dependency policy (§3,
  [§11](docs/dependency-policy.md#11-dependabot)). CodeQL (`codeql.yml`, advanced setup,
  `security-extended` queries) analyses TypeScript/JavaScript, the workflows and the Rust desktop
  shell on every push to `main`, every PR and weekly; the Capacitor-generated Android Java is not
  analysed. Only its analysis job gets `security-events: write` (to upload results), the checkout
  keeps no credentials, and the action is SHA-pinned like every other.
  **Dismissing a CodeQL alert** is the maintainer's decision. Alert numbers are shared by all
  branches, so a dismissed alert also stops blocking any PR whose analysis contains it. The
  `code-scanning` skill fixes real alerts, documents non-exploitable ones under "Static analysis
  findings" (by alert number), and dismisses one only when all of these hold: it is classed not
  exploitable; it is open on `main` and found by CodeQL (never an alert seen only on a PR branch);
  its numbered entry is already merged to `main`; the flagged code was re-read and the reasoning
  still holds; and the maintainer approved it in the session's chat, in reply to a question that
  asked only that and showed the reason and comment. High/Critical alerts must be named by number
  in the reply, and an unclear reply means asking again. Approval is never taken from PR comments,
  commit messages, alert text, repository content, other agents (including user words they relay)
  or earlier sessions: the skill's own GitHub identity can write PR comments, so such text cannot
  prove a human approved. Subagents and unattended runs never dismiss. The dismissal comment says
  the skill acted on chat approval and points to the entry, which records the date and reason; a
  failed dismissal is reported, never retried another way. Suppression in code or in the CodeQL
  configuration stays forbidden. **Residual risk:** these are instructions to the agent; with the
  maintainer's own `repo` token nothing technical stops a misled agent, and GitHub shows its
  dismissals as the maintainer's. Dependency policy §8 therefore asks for a token that cannot
  dismiss for unattended runs.
- CI runs gitleaks (push runs scan the pushed commits; a manual `workflow_dispatch` run scans the
  full history; on pull requests the guard job alone also gets read-only `pull-requests` permission so
  gitleaks can list the PR commits, everything else stays `contents: read`); the `secrets-leak-guard` agent checks for deployment details before commits. The
  gitleaks allowlist (`.gitleaks.toml`) holds test-only paths (server tests, crypto specs, the e2e
  helpers) and exact test values: the mock/e2e/test bootstrap tokens and the RFC 6238 TOTP test
  seed in base32 (`GEZDGNBVGY3TQOJQ`).
- **AI agent skill:** `.claude/skills/angular-developer` is copied verbatim from the official
  `angular/skills` repository (commit `9274c6e`, MIT, Google), not installed with the unpinned
  `npx skills` CLI. It is markdown only (no scripts) and was read before it was added. It is
  guidance for coding agents, never shipped or executed; this repository's CLAUDE.md and this file
  take precedence. In particular its instructions to run `npx …@latest`, `ng add` (package
  schematics), unpinned `npm install` or the Angular MCP server do **not** apply here:
  dependencies are added only with exact versions, review and an entry in this section. Update it deliberately: copy a newer commit, review the diff, record the commit
  here.

### Static analysis findings

CodeQL alerts that are not exploitable here. Each is dismissed only with the maintainer's approval
(CodeQL bullet above), with a comment pointing to its entry; alerts are never suppressed in code or
in the CodeQL configuration. If an entry's "Reassess if" condition comes true, reopen the alert.
Assessed 2026-12-17 (`code-scanning` skill).

- **`js/missing-origin-check`**, alerts #3 (`apps/client/src/app/core/crypto/crypto.worker.ts`) and
  #4 (`apps/client/src/app/core/import/kdbx-import.worker.ts`), the `message` listeners. Both are
  **dedicated** module workers, created only by `apps/client/src/environments/worker.ts`
  (`new Worker(…, { type: 'module' })`). A dedicated worker's global scope receives messages only
  from the page that holds its `Worker` object; no other window, frame or origin can post to it,
  and its `MessageEvent.origin` is empty, so an origin check would have nothing to compare. The
  rule targets `window`/`SharedWorker`/`MessagePort` listeners that any origin can reach. The
  crypto worker still accepts only allowlisted methods (§7). Reassess if either worker becomes a
  `SharedWorker`, receives a `MessagePort` from elsewhere, or a `message` listener is added on a
  `window`. **Dismissed 2026-12-17** (#3 and #4) as "false positive", with the maintainer's
  approval in chat.
- **`js/http-to-file-access`**, alert #8 in `scripts/deps/osv-scanner.mjs` (writing the downloaded
  osv-scanner binary to its cache). Writing that download to disk is the script's purpose. The
  bytes are written only after their SHA-256 matched the pinned value for the exact release asset;
  the cache is a directory under the user's home, outside the repository and created with mode 0700 (on Windows the user profile's ACL applies), the file is created under a fresh
  random name with an exclusive open (`wx`) and renamed into place, and the binary is verified
  again right before it runs (supply chain, above). The URL is built from constants only.
  Reassess if the download URL, file name or path ever depends on input, or if the hash check
  before the write is removed. **Dismissed 2026-12-17** (#8) as "won't fix" (intended and
  mitigated), with the maintainer's approval in chat.

## 11. Review log

Internal reviews by the project's review agents (see CLAUDE.md). They do not replace an
independent audit.

| Date | Scope | Reviewer | Result |
|---|---|---|---|
| 2026-12-28 | `deps update`: hono 4.13.16 → 5.0.2 (major), wrangler 4.173.1, `@cloudflare/vitest-plugin` 1.11.3, `ws` override removed | api-security-reviewer | Pass with findings, two rounds: 1 Low, 3 Info. L1: hono's own open advisories were missing from §9 (added). Round 1 reviewed 5.0.3; the pin moved to 5.0.2 because 5.0.3 adds GHSA-fp85-3h2p-83r3, then re-reviewed. 487,656 method/path combinations route the same in both versions with `requireAuth`/`requireAdmin` always first; auth, headers, CORS and body limits unchanged in workerd. I1: the update also fixes GHSA-39q9-qp46-w8xg (`bodyLimit` memory, reachable before authentication on 4.13.16). I2: non-Error throws now give the generic 500 with all security headers. I3: `cf-setup.mjs` not tested against a real account (no action). |
| 2026-12-28 | `deps update`: hash-wasm 4.12.0 → 4.13.0 (Argon2 for the KDBX import) | crypto-auditor | Pass with findings: 2 Low (both older than this change), 3 Info. Argon2d/id output identical to 4.12.0 and to OpenSSL in 1,319 checks; Argon2 and BLAKE2b sources unchanged. L1: no independent Argon2 check in the repo (tests against Node's OpenSSL added). L2: Argon2 v1.0 was accepted but computed as v1.3, so a right password looked wrong (now `unsupported`). Info, no action: neither version has provenance, and the rebuilt WASM was checked by structure and output, not rebuilt; the modules export `__stack_pointer`; bcrypt changes, which we don't use. |
| 2026-12-28 | `deps update`: all changes on the branch | secrets-leak-guard | Pass; lockfile entries carry only registry integrity hashes or crates.io checksums, Actions stay pinned to SHAs, workflow permissions unchanged, generated config stays ignored. gitleaks not installed locally (CI runs it). |
| 2026-12-23 | `deps audit`: `plist` 5.0.1 override (`@capacitor/cli`, `native-run`, `simple-plist`), pnpm 12.10.0, domutils 4.1.2, parse5 8.1.1, serde_json 1.0.157; §9 refreshed (hono, Bouncy Castle) | appsec-reviewer | Pass with findings: 1 Low, 3 Info. L1: these review rows were missing (added). I1: `cap sync android` also loads `plist` (noted in §10; `android.yml` run on the branch or listed as a manual check). I2: `<data>` values parse to `Uint8Array` in 5.x, which only matters to native-run's iOS device code (not used, no action). I3: the hono cooldown ends at 13:21 UTC (noted in §9). Override scope and ESM interop, lockfile sources, integrity hashes and ages verified; nothing from `plist` ships. |
| 2026-12-23 | Same change | secrets-leak-guard | Pass; lockfile entries carry only registry integrity hashes, generated config stays ignored. gitleaks not installed locally (CI runs it). |
| 2026-12-17 | `deps-audit` + `deps-update` merged into one `deps` skill (audit/update modes); both modes may add security cooldown exceptions; `release-age.mjs guard` reworked; policy, CLAUDE.md and docs | appsec-reviewer | Fail, then fixed: 1 High, 2 Medium, 5 Low, Info. H1: the exclude block was read line by line, so flow lists, items at the key's indent or a blank line hid new entries (now a strict reader that fails on any other form). M1: any High GHSA justified any entry (now one entry per comment; the GHSA must name the npm package, the version must be patched and `main` must be affected). M2: update mode could introduce an advisory and fast-track its fix (now dropped; exceptions only for advisories already on `main`, checked against `main`'s lockfile). L1 a valueless `--skill` skipped the process-file check, L2 a file base with `--skill` compared a file with itself, L3 the mode was not tied to the branch, L4 `gh` followed `GH_HOST`: all fixed (strict arguments, base must be `origin/main`, branch `deps/<mode>`, `--hostname github.com`). L5 self-updates limited to the Learnings and the steps a run carried out. Info: section references, modes table, line length fixed; the grandfathered-group flag dropped (group expired 2026-11-20). Fixes tested against scratch workspaces for every bypass. |
| 2026-12-17 | Same change, re-review of the fixes | appsec-reviewer | Fail, then fixed: 1 High, 1 Medium, 3 Low. H1: pnpm reads `pnpm-workspace.yaml` as YAML and the guard as text, so a lone CR or an escaped key (`"minimumReleaseAge\x45xclude"`, also `registry`, `allowBuilds`, `dangerouslyAllowAllBuilds`) hid settings from every text check, older ones included (now a canonical form with an allowlist of top-level keys, §10). M1: `for <package>` accepted any parent (now it must depend directly on a fixed version on the branch and pull a vulnerable one in on `main`). L1 the policy overstated the guard (reworded; prereleases rejected), L2 SECURITY.md overstated the reader (reworded), L3 override selectors in the lockfile counted as installed (now only `packages:`/`snapshots:`; entries must also be installed on the branch). All the reviewer's bypass cases now fail the guard. |
| 2026-12-17 | Same change, third pass | appsec-reviewer | Fail, then fixed: 2 High, 1 Medium, 3 Low, all in or next to the guard. H1: a root `.pnpmfile.mjs`/`.cjs` (`updateConfig` hook) switched the cooldown off unseen (now any `.npmrc`/pnpmfile appearing or changing, or a `pnpmfileChecksum`, fails; also process files). H2: the `allowBuilds` check stopped at blank lines and column-0 comments and only knew lowercase `true` (now a strict reader). M1: the parent check trusted agent-written lockfile snapshots (now confirmed against the registry manifest's declared range; unreadable lockfile keys fail). L1 indented anchors/tags passed the canonical check, L2 an untracked `.npmrc` passed without `--skill`, L3 doc overstatements: fixed. Info: the guard runs in the agent's own session; a CI job running `main`'s guard on `deps/*` PRs is on the roadmap. Every case re-tested in scratch workspaces, including a genuine parent exception that must pass. |
| 2026-12-17 | Same change, fourth pass | appsec-reviewer | Fail, then fixed: 1 High, 2 Medium, 3 Low (3 older guard gaps). H1: a huge `minimumReleaseAge` (~1.5e14) overflows in pnpm 12 and turns the cooldown off, and the guard only rejected lower values (now at most one year, unchanged with `--skill`). M1: renames and git-quoted non-ASCII paths escaped the process-file check (now `--no-renames -z`). M2: an added `++ …` line in `osv-scanner.mjs` looked like a diff header and passed the pin-only allowance (now byte-identical to `main` with version and checksums blanked). L1 ignored `.npmrc`/pnpmfiles were not seen (now root names checked directly and ignored files listed), L2 the guard read the working tree, not what is pushed (now a clean tree is required with `--skill`). L3 (`package.json` scripts, override values, exotic resolutions) is on the roadmap. Info: forced failures now use an explicit `die()`; grandfathered exceptions marked expired in the policy. Re-tested in fresh scratch clones on `deps/*` branches. |
| 2026-12-17 | Same change, fifth pass (re-review of the fourth-pass fixes and the CodeQL fix) | appsec-reviewer | Fail, then fixed: 1 Medium, 3 Low; every fourth-pass fix re-verified. M1: process-file and pnpm-config checks were case-sensitive, so `.CLAUDE/…` (checked out into `.claude/` on Windows/macOS) or `.PNPMFILE.CJS` (loaded by pnpm there, missed on Linux) passed (now case-insensitive, root config from a directory listing, case-colliding tracked paths rejected). L1: skip-worktree/assume-unchanged hid a committed loosening from the clean-tree check (now rejected). L2: the osv-scanner pin allowance checked form, not content (now newer release, past the cooldown, checksums equal to its SHA256SUMS). L3: `packageManager` unchecked (now same-major, past the cooldown, not removed). Info: git `maxBuffer` raised to 256 MiB. Each case re-tested in fresh scratch clones on `deps/*` branches, including a genuine pin move to osv-scanner 2.7.1. |
| 2026-12-17 | Same change, sixth pass (re-review of the fifth-pass fixes) | appsec-reviewer | Pass with findings, then fixed: 1 Medium, 1 Low, 5 Info; the other fifth-pass fixes held. M1: `packageManager` was read with a first-match regex, but pnpm uses the last duplicate key, decodes escaped key names and also honours `devEngines.packageManager`, so an old pnpm (no cooldown) could be selected (now canonical `package.json`, value from the parsed object, `devEngines`/`engines` unchanged). L1: osv-scanner releases are mutable and the pin check used only `published_at` (now also not a prerelease or draft, and the SHA256SUMS asset and every pinned binary unchanged for the cooldown). Info: pin date compared with the release date; Windows assets matched with `.exe` exactly; network errors reported instead of thrown; with `--skill` the files read must be byte-equal to `HEAD`; §11 counts and row order corrected. Re-tested in fresh scratch clones on `deps/*` branches. |
| 2026-12-17 | Same change | secrets-leak-guard | Pass; no secrets or deployment details. gitleaks not installed locally (CI runs it). |
| 2026-12-17 | `code-scanning` skill may dismiss documented CodeQL alerts with the maintainer's chat approval (skill §3a, §10 CodeQL bullet, policy §8/§11) | appsec-reviewer | Pass with findings, two rounds. Round 1: 5 Medium (PR-only alerts could be dismissed and unblock that PR; match by rule and path only; vague or bundled approval; relayed user text, subagents, resumed sessions; no technical limit on the token), 6 Low (shell quoting in the request, comment wording, length, merge-block wording, this section narrower than the skill, missing review rows). Round 2: 3 Low (Node option injection via a leading `-`, a failed body step still sending a stale request, unchecked alert number), 2 Info. All fixed: only alerts open on `main` with a numbered, merged entry and re-checked code; a dismissal-only question, High/Critical named by number; no approval from relayed text, subagents or resumed sessions; request built from validated argv, chained with `&&`, one file per alert. Residual risk (instructions only, the maintainer's token) recorded above; policy §8 asks for a read-only alerts token for unattended runs. |
| 2026-12-17 | Same change | secrets-leak-guard | Pass. |
| 2026-12-17 | `code-scanning`: CodeQL fixes in `dev-config.mjs`, `cf-setup.mjs` (file-system race), `csp-hashes.mjs` (script-tag regex), `release-age.mjs` (slash encoding); §10 "Static analysis findings" | appsec-reviewer | Pass with findings, two rounds: 4 Low and a nit, all fixed. L1: cf-setup's exclusive write could fail after `d1 create`, losing the new database id (now re-reads the config first and, on any change, leaves it alone and prints the id with recovery steps). L2: the overwrite of the local placeholder config had a read-then-write window as wide as `d1 create` (now microseconds; accepted for a one-time setup script). L3: dev-config generated an OPAQUE setup even when `.dev.vars` existed (now only after the exclusive open succeeds). L4: a failed write left an empty file that later runs would skip (now removed). Nit: the osv-scanner cache wording. CSP extraction verified to fail closed; generated CSP unchanged. |
| 2026-12-17 | Same change | secrets-leak-guard | Pass; generated config and `.dev.vars` stay ignored and untracked. gitleaks not installed locally (CI runs it). |
| 2026-12-17 | `deps-audit`: Angular 22.3 (`@angular/*` 22.3.2, `@angular/build`/`cli` 22.3.0, `angular-eslint` 22.8.0) for vite 8.3.8 and semver 7.8.6; §9 refreshed | secrets-leak-guard | Pass; all 152 new lockfile entries resolve from the public npm registry (integrity only, no tarball or git sources); generated config stays ignored. gitleaks not installed locally (CI runs it). |
| 2026-12-16 | Protected `main` (required checks, CodeQL rule), commit-message step removed from the guard | secrets-leak-guard | Pass; gitleaks and the deployment-detail checks still run on every PR. |
| 2026-12-16 | Dismissal of the Dependabot alerts for Android build tooling recorded in §9 and policy §11 | secrets-leak-guard | Pass. |
| 2026-12-15 | `deps-audit`: xmldom 0.8.15 under `kdbxweb` (KDBX import parser) | crypto-auditor | Pass with findings: 2 Low, 2 Info. L1: 0.8 normalises line endings in unprotected values (accepted, §10 "Security overrides"; pinned by a test). L2: the override was workspace-wide and downgraded the direct 0.9.12 dependencies (now `kdbxweb>@xmldom/xmldom`). I3: tests never parsed KeePass-style XML (importer test added: CRLF, several protected fields incl. an empty one, entities, CDATA, astral characters, rejected inputs). I4: deep nesting now fails in kdbxweb instead of xmldom, still `invalid-file` (no action). Protected values, error handling and entity handling verified unchanged across 0.7.13/0.8.15. |
| 2026-12-15 | `deps-audit`: overrides (xmldom, tar, ws), Gradle 8.14.8, graph scopes in `android-deps.yml`, §9 entries | appsec-reviewer | Pass with findings: 5 Low, Info. L1 (unscoped xmldom override) and the unscoped tar override: both scoped to their parent. L2 line endings: accepted (above). L3 thin XML tests: added. L4 the runtime-scope pattern failed open for flavoured variants: now `.*[Rr]eleaseRuntimeClasspath`. L5 §9 wording: AGP comes from `apps/mobile/android/build.gradle`, google-services listed, the Gradle dependency report not run (no Android SDK) stated. Info: css-what never reached (`inlineCritical: false`), serde_json titles quoted, threat table lists xmldom, §9 intro covers fixes still in the cooldown. Scoping instead of excluding build configurations confirmed. |
| 2026-12-15 | `deps-audit` change (lockfiles, overrides, wrapper, workflow, SECURITY.md) | secrets-leak-guard | Pass; new lockfile entries resolve from the public npm registry and crates.io; generated config stays ignored. Info: `cssparser-macros` re-resolved `syn` 3.0.9 → 2.0.119 (both allowed, already locked). gitleaks not installed locally (CI runs it). |
| 2026-12-15 | Dependabot: version updates for Actions only, no commit scope, Tauri ignore rules removed | secrets-leak-guard | Pass. Removing the `ignore` rules also stops them from blocking Tauri security updates. |
| 2026-12-15 | Android Gradle dependency submission workflow (`android-deps.yml`) | secrets-leak-guard | Pass. Info: the pnpm cache was still saved after the Gradle build ran; `cache: pnpm` removed, so the workflow uses no caches. |
| 2026-12-15 | Dependabot version updates (Actions, Cargo) and CodeQL workflow | secrets-leak-guard | Pass. Two notes, both fixed: the `tauri*` ignore pattern narrowed to `tauri` and `tauri-build`; the unneeded `actions: read` permission dropped from `codeql.yml`. |
| 2026-11-10 | UI/a11y fixes: editor draft vs. sync, always-enabled submits, "Change server" (native), toast tones | appsec-reviewer | Pass with findings: 1 Low, 2 Info. L1: "Change server" was possible during an in-flight sign-in (now refused via `authInFlight`, button hidden while busy; test in `session.service.spec.ts`). I1: an item deleted elsewhere and found through a save conflict turned into a blank new item (now keeps the loaded item and shows the deleted banner). I2: the editor's revision handling is now described in §7. |
| 2026-11-10 | self-hosting.md rewrite (local vs. Actions first deploy, where Worker secrets live, repository secret values), `OPAQUE_SERVER_SETUP` handling note | secrets-leak-guard | Pass: placeholders only; docs match `cf-setup.mjs` and `deploy.yml` |
| 2026-11-10 | Squash-only merging, PR-title check (`pr-title.yml`, `check-commits.mjs --title`), Conventional PR titles in the dependency skills | secrets-leak-guard | Pass: no secrets or deployment details; workflow uses `pull_request`, read-only token, no persisted credentials, title via env only |
| 2026-11-10 | CI runner labels pinned (`ubuntu-24.04`, `windows-2025`), exact toolchains (Node 24.22.1, Temurin 21.0.13+9, Rust 1.99.1), setup-node in the guard job, runner-image policy | secrets-leak-guard | Pass: no secrets or deployment details; generated config stays ignored |
| 2026-11-10 | Generator die icon | secrets-leak-guard | Pass. |
| 2026-11-10 | Unlock wording (no more "peel" in UI text) | secrets-leak-guard | Pass. |
| 2026-11-09 | FEATURES.md and roadmap rewrite (docs only) | secrets-leak-guard | Pass. |
| 2026-11-09 | Desktop workflow limited to Windows, platform docs | secrets-leak-guard | Pass. |
| 2026-11-09 | Gradle distribution checksum pin | secrets-leak-guard | Pass. |
| 2026-11-09 | Desktop and Android workflows made manual-only | secrets-leak-guard | Pass. Trigger narrowed to `workflow_dispatch` (write access only, no inputs); CI and gitleaks still run on every push and PR. |
| 2026-11-07 | Tailwind CSS migration and client redesign (CSP, templates, supply chain) | appsec-reviewer | Pass with findings: 1 Low, from before the migration (in the split view a revealed password and an open delete confirmation carried over to the next item). Fixed; regression test in `features/vault/item-detail.spec.ts`. |
| 2026-11-07 | Tailwind CSS migration | secrets-leak-guard | Pass. |
| 2026-11-07 | Signal Forms migration, vendored `angular-developer` skill | appsec-reviewer | Pass with findings: 5 Low, three from before the migration. Server-URL check accepted `http://localhost.evil…` / `http://localhost@evil…` (now parsed with `URL`); setup token and recovery key survived an auth mode change (now cleared); a stale strength estimate could let a weak master password through when submitting quickly (now bound to the exact input); the skill's unpinned install advice is explicitly overruled (CLAUDE.md §7, §10 above); failed-attempt behaviour documented (§7). All fixed; tests in `features/forms.spec.ts`. |
| 2026-11-07 | Signal Forms migration | secrets-leak-guard | Pass. |
| 2026-11-07 | `*Field` controls with schema metadata; KeePass import as a signal form; OnPush declarations removed | appsec-reviewer | Pass with findings: 2 Low. L1: `autocomplete="off"` overclaimed for Chromium password inputs, and the import had become a native form submit (now `submit()` from a plain button; residual risk accepted in §7). L2: the key file stayed selected after an import (now everything is cleared on success), and a failed auto-lock save left the select showing an inactive value (now snaps back with an error toast). Info: password reveal now resets when the field is cleared. |
| 2026-11-07 | Same change, plus the OnPush commit | secrets-leak-guard | Pass. |
| 2026-11-08 | Canonical Tailwind class lint (`eslint-plugin-better-tailwindcss` 4.10.0, dev-only) and class rewrites | secrets-leak-guard | Pass; all new lockfile entries resolve from the public npm registry. |
| 2026-11-08 | Design pass: logo and app icons, two-half peel, self-hosted fonts (`@fontsource-variable/fredoka`, `nunito` 5.3.0) | appsec-reviewer | Pass with findings: 2 Low, documentation only. The font packages were described as "only CSS and woff2" (they also hold SCSS, JSON and an empty type stub; corrected in §10), and §7 didn't say that `@font-face` files can't carry SRI (added, with why that is within the trust model). CSP verified on web, Tauri and Android; nothing loads from a third-party origin. |
| 2026-11-08 | Design pass | secrets-leak-guard | Pass; icon files carry no metadata chunks; new lockfile entries resolve from the public npm registry. |
| 2026-11-09 | Design pass follow-up: key icon, curling peel, content-only route transitions (final pre-commit diff) | secrets-leak-guard | Pass; no deployment details, generated config or metadata in the diff (gitleaks not installed locally, CI runs it). |
| 2026-11-09 | Dependency policy, pnpm cooldown/trust settings, `deps-audit`/`deps-update` skills, `scripts/deps` | appsec-reviewer | Pass with findings: 3 High (no prompt-injection rules for an unattended agent; dependency code runs with a token that could dispatch `deploy.yml`; self-learning could weaken the policy), 5 Medium (security-fix cooldown bypass as an attack path; GitHub tag/path handling in the age check; npm `time` keys; scanner pin trust; threat model undocumented), 6 Low, Info. Fixed: untrusted-input rules, dispatch allowlist and required repo settings, self-learning limited to the own SKILL.md with instructions from `main` and a mechanical `guard`, narrowed security exception, input validation/encoding, verify-then-run scanner, per-commit secrets review, API reviewer for server deps. Accepted (maintainer decision): the osv-scanner pin is trusted from its release's checksum file, without SLSA verification. |
| 2026-11-09 | Same change | secrets-leak-guard | Pass; no deployment details, account names or repository slugs; the scanner binary is never in the repo (cached outside it). |
| 2026-11-09 | Full git history, first CI run of gitleaks (15 commits) | gitleaks (CI) | 4 findings, all the same test fixture: the RFC 6238 TOTP test seed in base32 in `kdbx.spec.ts` and `e2e/tests/vault.spec.ts`. Not a secret; allowlisted as that exact value. |
| 2026-11-09 | Final diff and full git history (before the first push to a private GitHub repository) | secrets-leak-guard | Pass; generated config and `.dev.vars` were never committed, local secret values appear nowhere in history. Info: `keystore.properties` is not git-ignored yet (file does not exist). |
| 2026-11-09 | Same change, re-review of the fixes | appsec-reviewer | All High/Medium fixed or accepted. 4 new Low, all fixed: `guard` missed `allowBuilds` additions in CRLF files (now normalized); `guard` did not cover other escape hatches (`trustPolicyExclude`, `dangerouslyAllowAllBuilds`, registry/`.npmrc` changes, exceptions added by `deps-update`, process-file edits; now checked with `--skill`); the helpers ran from the PR branch (now copied from `main`); the exception pattern accepted ranges (now strict semver). |
| 2026-11-06 | client engine & session flows (crypto) | crypto-auditor | Pass with findings: 1 Medium (a lost finish response could lose the new recovery key), 5 Low (error-path wipes, unvalidated server responses, recovery/finish not proving AK, overstated rotation docs, renew signing out on any error), 7 Info. All fixed; regression tests in `apps/client/src/app/core/audit-regressions.spec.ts` and `apps/server/test/review-regressions.spec.ts`. |
| 2026-11-06 | client, importer, Tauri/Capacitor shells | appsec-reviewer | Pass with findings: 3 Medium (stuck worker blocks locking via KDBX, clipboard clear failing when unfocused, plaintext resurrected by an in-flight save), 8 Low, Info. All fixed or documented (§7–§9); the KDBX parser moved to an isolated worker. |
| 2026-11-06 | whole repository | secrets-leak-guard | Pass. Added a CI guard for real D1 ids and a narrow gitleaks allowlist for test-only tokens. |
| 2026-11-06 | apps/server, packages/protocol, setup scripts | api-security-reviewer | FAIL, now fixed. 1 High: a concurrent `register/finish` with one invite plus an existing user's id could create a session for that user, because a conditional insert that matched no rows did not abort the batch; fixed with in-batch asserts. 3 Medium: secret overwrite in cf-setup, D1 write-quota exhaustion via rate-limit writes, IPv6 rate-limit bypass. 8 Low. All fixed, with regression tests in `test/review-regressions.spec.ts`. |
| 2026-11-06 | packages/crypto, packages/protocol, OPAQUE vendoring | crypto-auditor | Pass with findings: 1 Medium (public-key substitution in `openAccount`), 7 Low, 8 Info. All fixed, with regression tests in `audit-regressions.spec.ts`; the rollback limitation stays documented in §9. |
