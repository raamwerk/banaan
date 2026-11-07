# Banaan design

Banana flavoured, simple and pretty. Everyday tasks sit up front; advanced features are tucked
away; everything that changes on screen moves smoothly. The look and feel are identical on web,
desktop and mobile, and only the layout adapts.

## The peel (core metaphor)

- **Locked = inside the peel.** Before sign-in or unlock the whole screen is a **darker, ripe
  yellow** peel: four vertical strips joined at the bottom, with a little brown stem at the top and
  brown tips. The sign-in / unlock card floats on the peel.
- **Unlocked = the fruit.** On unlock the four strips fold outward and downward around their
  bottom edge (3D, staggered from the centre outwards, ~950 ms), revealing the **light, creamy
  yellow** fruit, which is the app. The page background shifts from peel to fruit at the same time.
- **Locking reverses it:** the strips appear and fold back up, and the vault UI is removed.
- The recovery kit is shown on the closed peel; the peel only opens after the user confirms they
  stored the key.
- Implementation: `ui/peel.ts` + `styles/_peel.scss`; the theme switches on `html[data-locked]`.

## Tokens (`src/styles/_tokens.scss`)

| Token | Value | Use |
|---|---|---|
| `--peel-300/500/600/700` | `#f0c53a` / `#e2ab12` / `#cf9600` / `#a97700` | peel (locked) surfaces, primary buttons |
| `--peel-tip` | `#5b3a12` | stem, peel tips, brand brown |
| `--flesh-50/100/200` | `#fffdf5` / `#fff8dc` / `#fdf0c0` | fruit (unlocked) background and surfaces |
| `--ink`, `--ink-soft` | `#33240a`, `#6e5a31` | text, secondary text (AA contrast on both yellows) |
| `--stem` | `#5e8c31` | success, TOTP ring, "synced" |
| `--danger` | `#b3261e` | destructive actions, errors |
| radius | 10 / 16 / 24 px, pills for buttons | soft, rounded |
| type | system UI stack (`ui-rounded` first) | no web fonts (privacy + CSP) |

Light theme only for now; a "night banana" dark theme is a planned addition.

## Motion

| Token | Duration | Used for |
|---|---|---|
| `--dur-1` | 140 ms | presses, toggles, hovers |
| `--dur-2` | 240 ms | fades, menus, sheets closing |
| `--dur-3` | 420 ms | screen entrances (rise), sheets opening |
| `--dur-peel` | 950 ms | peel open/close |

- Vocabulary (`_motion.scss`): `enter-rise`, `enter-pop`, `enter-fade`, `enter-sheet`,
  `leave-*`, a staggered list entrance, a shake on wrong passwords, and a wobbling banana while busy.
- Angular's `animate.enter` / `animate.leave` apply these classes; route changes use the View
  Transitions API.
- `prefers-reduced-motion: reduce` collapses all durations; the peel then simply fades.
- No inline styles anywhere (CSP), so dynamic values go through CSS custom properties set with
  `[style.--x]` bindings.

## Simple first, advanced tucked away

- Vault: search plus a list. Filters sit behind a filter button. One floating "+" opens Login / Note.
- Item: name, username, password (masked, reveal, copy), one-time code with a countdown ring,
  websites, notes. Dates and "Delete" live under **More**.
- Editor: name, username, password with an inline generator, websites, notes. TOTP setup is a
  collapsed section.
- Generator: one length slider; character sets under **Options**.
- Settings: account and **Lock now** up front. Auto-lock, KeePass import, signed-in devices and
  invites (admins) live under **Advanced**.

## Platforms & layout

| Size class (`html[data-layout]`) | Width | Layout |
|---|---|---|
| `compact` | < 720 px | top bar, single screen at a time, bottom navigation, FAB above the nav |
| `medium` | 720–1079 px | side navigation, single content pane |
| `expanded` | ≥ 1080 px | side navigation, list and detail side by side |

Platform tweaks (`html[data-platform]`): safe-area insets on mobile; on Tauri the top bar is a
window drag region; the native shells ask for the server URL on first launch.

## Accessibility

- Every control has a label. Icons are `aria-hidden` and buttons carry `aria-label`s.
- Focus rings are always visible (`:focus-visible`).
- Errors use `role="alert"`; toasts are a polite live region.
- Text contrast meets WCAG AA on both the peel and the fruit backgrounds.

## Iconography & logo

Hand-drawn 24×24 stroke icons (`ui/icon.ts`). The logo is a banana: whole when locked, peeled
open when unlocked (`ui/logo.ts`).
