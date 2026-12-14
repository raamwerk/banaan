# Client architecture

`apps/client` is a standalone, zoneless Angular 22 application built with the official
`@angular/build` builders. The same build runs in browsers, in Tauri and in Capacitor.

## Layers

| Layer | Files | Responsibility |
|---|---|---|
| Crypto worker | `core/crypto/crypto.worker.ts`, `vault-engine.ts` | Holds every key; runs libsodium, OPAQUE, Argon2id, the generator; validates every server value it uses. Restarted if it errors or does not acknowledge a lock within 2 s. |
| Import worker | `core/import/kdbx-import.worker.ts` | Key-less, short-lived worker that parses KeePass files; terminated after each import or on a 3-minute timeout. |
| Engine bridge | `core/crypto/crypto-engine.ts`, `engine-protocol.ts` | Promise RPC to the worker. Only allowlisted method names (`ENGINE_METHODS`); errors cross the boundary as their class name only. |
| API | `core/api/api.ts`, `http-api.ts`, `mock-api.ts` | `Api` interface; the HTTP implementation (bearer tokens, one renewal on 401); an in-browser mock server for development and tests. |
| Session | `core/session.service.ts` | State machine (below); signup, login, unlock, lock, recovery, token renewal (Web Locks). |
| Vault | `core/vault.store.ts` | Decrypted items as signals; encrypted cache; delta sync; save, delete, import with chunking. |
| Platform | `core/platform.service.ts`, `auto-lock.service.ts`, `clipboard.service.ts` | Shell detection, layout size class, auto-lock, clipboard clearing. |
| UI | `features/*`, `ui/*`, `src/styles.css`, `src/styles/*` | Screens and reusable components, styled with Tailwind utilities; the theme and the animation CSS are global (CSP). |

The UI bundle contains no libsodium, OPAQUE, zxcvbn dictionaries or zod: these load lazily or
only in the worker (initial UI bundle ≈ 100 kB over the wire).

## Session state machine

```
booting ─► server (native shell without a configured server URL; also from signin/setup via
        │          "Change server" while no account is stored)
        └► setup  (fresh instance: first-admin signup with the bootstrap token)
        └► signin (no account on this device) ──login/register/recover──► unlocked
        └► locked (account on this device)     ──unlock (offline OK)────► unlocked
unlocked ──lock / auto-lock / app background──► locked
unlocked ──logout / session revoked / password changed elsewhere──► signin
```

After signup or recovery, `pendingRecoveryKit` keeps the peel closed until the user confirms
they have stored the new recovery key.

## Storage

`LOCAL_STORE` is IndexedDB in the app and memory in tests. Keys:

- `device`: random device id (part of the local-unlock and refresh-token associated data).
- `preferences`: auto-lock minutes, clipboard timeout, server URL (native shells only).
- `account`: user id, username, key bundle (wrapped), local-unlock record (Argon2id
  parameters, salt and wrapped Account Key), refresh token sealed under the Account Key, password epoch.
- `vault:index`, `vault:<id>`: cached vault rows and item ciphertexts plus the last revision.

## Locking

Locking is synchronous in the UI: the state flips to `locked`, the access token is dropped, the
decrypted signals are cleared and the whole app shell leaves the DOM. Then the worker wipes its keys
(`sodium.memzero`), or is terminated if it does not answer within 2 s. In-flight saves, syncs and
token refreshes check a lock epoch, so none of them can bring decrypted data or a token back. Only
the peel and the unlock form remain; a recovery kit being shown is the one exception.

## Forms

Every form uses Angular Signal Forms (`@angular/forms/signals`). A component keeps its form model
in a signal, builds the field tree with `form(model, schema, { submission })` and binds controls
with `[formField]`; `<form [formRoot]>` runs the submission action only when the form is valid.
Submit buttons stay enabled while the form is invalid (disabled only while busy): a submit attempt
marks every field touched, so each shows its message, and `onInvalid: focusFirstInvalid`
(`ui/fields/focus-first-invalid.ts`) focuses the first field with an error. Every rule carries a
message that says how to fix it.

| Form | Where | Notes |
|---|---|---|
| Sign-in, setup, invite, recovery, unlock, recovery kit | `features/auth` | One model; validators depend on the current mode (and on the async strength estimate). |
| Item editor | `features/vault/item-edit.ts` | Flat draft model (name, username, password, websites, notes, TOTP); type, favourite and timestamps stay on the base item. The draft is loaded once per route and saved against the loaded revision; a newer revision replaces it only while the form has not been edited (not dirty), otherwise a "changed elsewhere" banner (and on a save conflict the draft is rebased on the latest version; saving again replaces it). Deleted elsewhere → banner, Save off. |
| Generator options | `features/generator` | Length via `min`/`max` rules; a `disabled` rule keeps at least one character set on. |
| KeePass import | `settings.ts` | File, key file (`File \| null`) and password; a plain button runs `submit()` with the import (no native `<form>`, SECURITY.md §7). |
| Search, auto-lock | `vault-list.ts`, `settings.ts` | Single-field forms over a signal; auto-lock saves from an effect on the value. |

### Field controls

Features never use bare native inputs. Each control is a `*Field` component in `ui/fields/`, one file each
(`text-field.ts`, `textarea-field.ts`, `password-field.ts`, `select-field.ts`, `range-field.ts`,
`switch-field.ts`, `checkbox-field.ts`, `file-field.ts`), built from shared parts in the same folder (`field-ui.ts`,
`field-frame.ts`, `field-message.ts`, `control.ts`, `field-slots.ts`, `fieldset.ts`):

- It implements `FormValueControl` / `FormCheckboxControl` (a `value` / `checked` model kept in
  sync by `[formField]`) and injects `FORM_FIELD`, the directive bound to it from outside, through
  `FieldUi`. From there it reads the field state: disabled, readonly, required, `maxLength`,
  `min`/`max`, touched and errors.
- The control's `id` and its label's `for` are the field's generated `name()` (`ng.form2.name`,
  `ng.form2.urls.0`), so consumers never pick ids.
- Presentation is schema metadata (`ui/fields/field-metadata.ts`, built on `createMetadataKey` and
  `metadata()`): `label`, `hideLabel`, `hint`, `placeholder`, `autocomplete` (default `off`),
  `inputType`, `inputMode`, `mono`, `icon`, `options`, `accept`, `optional` ("(optional)" after the
  label, only while the field isn't also `required()`), `describedBy` (ids of other elements that
  describe the field, read after its own error and hint, e.g. the sign-in error banner on the
  password). Setters take a constant or a
  reactive logic function, e.g. the auth password label per mode, or `Length: ${value()}`.
- Each renders its label, the hint and (once touched) the first error with a message below it, and wires
  `aria-describedby` / `aria-invalid`. Content can be projected: `[bnFieldAction]` beside the
  control, `[bnFieldSuffix]` inside a text field, anything else below the control.

## Build configurations

- `production`: real server (`environments/backend.ts`), SRI, no critical-CSS inlining
  (it would need inline styles). `scripts/csp-hashes.mjs` pins the import map hash into the CSP.
- `development`: like production, with source maps. `ng serve` proxies `/api` to `wrangler dev`.
- `mock`: replaces the backend with `MockApi` and memory storage (`pnpm dev:mock`). The
  mock bootstrap token is `MOCK_BOOTSTRAP_TOKEN` in `mock-api.ts`.
