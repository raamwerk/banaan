# Accessibility issues

Open accessibility (WCAG 2.2 AA) and UI/UX findings for the client. The target and the review
process are in [DESIGN.md](DESIGN.md) → Accessibility; findings deliberately not fixed are under
DESIGN.md → Accessibility → Accepted deviations. Add a finding here when a review leaves it open,
and remove it when it is fixed.

Source: the first full audit (2026-11-10, `ui-review` skill: code review plus the mock client).
Ids are the audit's. Fixed findings (H1–H4, M1–M8, M11, M17, M19, L4, L5) are not listed. Last
checked against the code on 2026-12-14; L8, L10, L12, L14, L15 and L16 are as the audit found them.

## Medium

| # | Problem | Where | WCAG |
|---|---|---|---|
| M9 | Focus is lost to `<body>` after route changes, auth mode switches, peel open/close, save, delete-confirm, "Use this password" and removing a website. | `app.ts`, `shell.ts`, `auth.*`, `item-detail.ts`, `item-edit.ts` | 2.4.3 |
| M10 | The page `<title>` is "Banaan" on every screen. | `index.html`, `app.routes.ts` | 2.4.2 |
| M12 | The compact sync status is a coloured dot with only a `title` (offline is grey); status changes are not announced. | `shell.ts` | 1.4.1, 1.1.1, 4.1.3 |
| M13 | Copying the recovery key gives no feedback on the locked screen, then a stale "copied" toast shows in the vault; copy failures are never reported. | `auth.ts`, `shell.ts`, `toasts.ts`, `copy()` callers | 4.1.3 |
| M14 | The clipboard clears after 30 s without saying so; the delay can't be changed (touches SECURITY.md §7). | `core/clipboard.service.ts` | 2.2.1 |
| M15 | Search and filter results are not announced; "N items" ignores filtering; the active filter is shown by colour only. | `vault-list.ts` | 4.1.3, 1.4.1 |
| M16 | The item name heading is truncated, so long names can't be read in full. | `item-detail.ts`, `ui/layout/page-header.ts` | 1.4.10 |
| M18 | Settings: invite and device actions have no error handling or busy guard (double invite); the device list shows "Loading…" forever offline. | `settings.ts` | UX |

## Low

| # | Problem |
|---|---|
| L1 | Reveal toggles are named just "Show": two identical buttons on sign-up. |
| L2 | Unlock error says "Check your username and password" on a screen with no username. |
| L3 | The unlock screen doesn't focus the password field; no username field for password managers. |
| L6 | The logo announces "Banaan" next to the "Banaan" wordmark; boot and busy states are not announced. |
| L7 | Nav inside `<aside>`; the expanded view has two `h1`s and unnamed `aside`/`section`; no skip link. |
| L8 | The favourite star's pressed colour is 2.43:1. |
| L9 | Generator changes are not announced; the slider's name changes with its value ("Length: 20"). |
| L10 | The masked password is read as bullets; the TOTP countdown "12s" has no context. |
| L11 | The KeePass import status is created by `@if`, and its errors are not alerts. |
| L12 | Ambiguous repeated names ("Sign out", "Revoke", "Remove website"; "Open website" vs "Copy link"). |
| L13 | No loading state in the list; the empty state mentions "+" when it is hidden; no unsaved-changes prompt. |
| L14 | No double-click guards on delete and favourite; footer text is 2.66:1. |
| L15 | Auto-lock gives no warning and the unlock screen doesn't say why; "Sign out" on unlock is not confirmed. |
| L16 | The sidebar doesn't scroll on short viewports; bottom-nav labels sit over dark content. |
| L17 | Block buttons can't wrap. |

## Info (AAA / polish)

44 px touch targets in the compact layout; an auto-lock warning (2.2.6); a print stylesheet for the
recovery kit; TOTP error wording; `<dl>` for label/value rows.

## Not tested yet

Real screen readers (NVDA, TalkBack, VoiceOver), Windows high-contrast mode, iOS/Safari, Android
WebView ≥ 140 (WebView 124 was checked on an Android 15 emulator), 200–400 % zoom, print output,
Android autofill.
