# Features

What Banaan can do **today**, for the people who use it and the people who host it. What is still
to come is in [ROADMAP.md](ROADMAP.md); how things work is in [ARCHITECTURE.md](ARCHITECTURE.md),
[DESIGN.md](DESIGN.md) and [SECURITY.md](SECURITY.md).

> Banaan is in early development and has not been independently audited. Don't trust it with real
> secrets yet (see [SECURITY.md](SECURITY.md)).
>
> Keep this file current in the same change as the code (CLAUDE.md §4): when a feature ships, add
> it here and remove it from the roadmap. Only list what users or operators notice; development
> tooling, CI and internal refactors do not belong here.

## Apps

| Platform | Status |
|---|---|
| Web | Served by your own server; works in any modern browser |
| Windows | Desktop app (installer: NSIS or MSI). Builds, but has not yet been tested by hand and is unsigned |
| Android | App (debug build). Builds, but has not yet been run on a device and has no release signing |

The look and every feature below are the same on all platforms; only the layout adapts to the
screen. Exceptions are noted per feature.

## Privacy & security

- **Zero-knowledge:** everything in your vault is encrypted on your device. The server only stores
  ciphertext and never learns your master password, not even when you sign in (OPAQUE).
- **Recovery key:** shown once when you create your account, to copy or print and keep safe.
  It is the only way back in if you forget your master password; nobody, not even the server
  admin, can reset it for you.
- **Offline reading:** your vault is cached on the device, encrypted, so you can unlock and read
  it without a connection.
- **Not indexed:** a hosted instance tells search engines and other crawlers to stay away
  (`robots.txt` and `noindex` headers).

## Accounts & sign-in

- The first person to set up a server becomes its admin (using a one-time setup token).
- Others join with a single-use **invite code** the admin creates (Settings → Invites); invites can
  be revoked.
- See every device you are signed in on and sign any of them out (Settings → Signed-in devices).
- Recover your account with the recovery key and choose a new master password ("Recover your
  account" on the sign-in screen).
- In the Windows and Android apps, fix a mistyped server address with **Change server** on the
  sign-in screen (until an account is stored on the device).

## Unlocking

- Lock and unlock with your master password, also offline.
- **Auto-lock** after inactivity: 5 minutes by default, adjustable in Settings.
- The Android app locks as soon as it goes to the background.
- Lock by hand from the top bar or Settings.

## Vault items

- **Logins:** name, username, password, websites and notes.
- **Two-factor codes (TOTP)** on logins, from a setup key or an `otpauth://` link, shown as a live
  code with a countdown.
- **Secure notes.**
- **Favourites**, **search**, and filters for logins, notes and favourites (tucked behind a button).
- **Copy** usernames, passwords and codes; the clipboard is cleared again after 30 seconds.
- **Open a website** from a login (web and Android; the Windows app offers to copy the address).
- **Delete** an item after confirming (permanent, there is no trash yet).
- A **strength meter** when you choose your master password.

## Password generator

- Random passwords with a chosen length and character sets, optionally avoiding look-alike
  characters (`0`/`O`, `1`/`l`/`I`). Available on its own tab and inside the item editor.

## Sync

- Changes sync through your own server, sending only what changed since the last sync.
- Saving an item that was changed elsewhere in the meantime is detected instead of silently
  overwriting it (you are asked to retry).
- Sync on demand from the top bar.

## Import

- **KeePass** (KDBX 3 and 4) with a password and optional key file (Settings → Import), including
  two-factor (TOTP) secrets. Custom fields are added to the notes and the recycle bin is skipped.
  Groups are flattened; attachments and entry history are not imported yet.

## Look & feel

- The banana theme: a peeled banana when unlocked, a closed one when locked, with a peel animation
  between them.
- Smooth transitions between screens; if your system asks for reduced motion, Banaan follows it.
- A layout that adapts to the screen: a bottom bar on phones, a side bar and side-by-side list and
  details on wider screens.
- Advanced options stay tucked away so the everyday screens stay simple.
- Built for keyboard and screen-reader use (aiming at WCAG 2.2 AA): forms say what to fix and move
  you to it, focus is always visible, and the text contrast is high enough to read.
- While you edit an item, a sync never throws away what you typed; if the item changed on another
  device you are told, and keep your edits.

## Self-hosting

- Host Banaan on **your own Cloudflare account**, on the free plan: one command (`pnpm cf:setup`)
  creates the database and secrets in your account. Nothing in the code points to anyone else's
  server. See [self-hosting.md](docs/architecture/self-hosting.md).
- A manual deploy workflow for GitHub Actions that uses your own repository secrets.
- Built-in protection against password guessing and account probing (rate limits, identical
  errors), and automatic cleanup of expired sessions and invites.
