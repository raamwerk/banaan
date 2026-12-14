# Banaan design

Banana flavoured, calm and simple. Everyday tasks sit up front; advanced features are tucked
away; everything that changes on screen moves smoothly. The look and feel are identical on web,
desktop and mobile, and only the layout adapts.

## The peel (core metaphor)

- **Locked = inside the peel.** Before sign-in or unlock the whole screen is a **ripe yellow**
  peel in two halves, split by one seam through the centre at **30° from vertical** (leaning like
  "/"). Each half shades darker towards the seam, like the curve of the fruit, so the seam reads as
  a crease. No stem, no brown tips, no light gaps. The sign-in / unlock card floats on the peel.
- **Unlocked = the fruit.** On unlock the halves peel apart like a banana skin opening along a
  slit: starting at the seam, each half curls over towards the viewer and rolls outward to its
  own edge, showing its cream inside, until it has rolled off the screen (3D, ~800 ms, the right
  half 80 ms after the left). The strip in the crease is shaded slightly so the roll reads as a
  curl. This reveals the **light, creamy yellow** fruit, which is the app. The page background
  shifts from peel to fruit at the same time.
- **Locking reverses it:** the halves roll back in from the edges and close at the seam, and the
  vault UI is removed.
- The recovery kit is shown on the closed peel; the peel only opens after the user confirms they
  stored the key.
- Implementation: `ui/peel.ts` + `src/styles/peel.css`. Each half is a chain of 16 hinged strips
  parallel to the seam (in a frame rotated by 30°); a bend travels from hinge to hinge, which makes
  the rolling crease. `App` sets `html[data-locked]`, which drives the `locked:` Tailwind variant.

## Visual language

- **Surfaces:** the app background is the fruit (`banana-50`). Content sits on white cards with a
  hairline ring and a soft shadow (`bn-card`). Rows inside cards are separated by hairlines.
- **Colour:** warm neutrals (`ink-*`) for text and borders. Banana yellow is the accent: avatars,
  the active bottom-nav pill, selection, the generator panel. The **primary action is dark ink
  with banana text**, so it reads clearly on both the peel and the fruit. Green (`stem-*`) means
  success or "synced"; red is only for errors and deleting.
- **Secrets** (generated passwords, the recovery key, invite codes) are shown monospaced on a dark
  ink block, so they stand out and are easy to read and transcribe.
- **Shape:** rounded throughout: fields `rounded-xl`, cards `rounded-2xl`, the auth card and FAB
  larger; buttons and chips are pills.
- **Type:** playful but readable, self-hosted (no third-party font requests; CSP `font-src
  'self'`, works offline). **Nunito** (rounded) for text, fields and buttons (`font-sans`);
  **Fredoka** (bubbly) for headings, the wordmark and avatar initials (`font-display`; `h1–h3` get
  it automatically). Headings are semibold with normal tracking; field labels are small semibold
  text. Monospace stays the system mono for secrets.

## Tokens (`apps/client/src/styles.css`, Tailwind `@theme`)

| Token | Values | Use |
|---|---|---|
| `banana-50…900` | `#fffdf4` → `#efb715` (500) → `#563a0f` | fruit (50–200), peel (300–700), deep accents (800–900) |
| `ink-50…900` | `#faf8f3` → `#766747` (500) → `#231c10` | text, borders, dark surfaces, primary buttons; 500 is the lightest ink for text and field borders (≥ 4.5:1 on every fruit surface) |
| `stem-100/500/600` | `#e7f2da` / `#4f8a2b` / `#3e6e21` | success, synced, TOTP ring, notes avatar |
| `font-sans`, `font-display` | Nunito, Fredoka (variable, self-hosted) | text and fields; headings, wordmark, avatars |
| `focus` | = `banana-700` | focus rings of buttons, links and other controls (`:focus-visible`, always visible); fields use the same gold as a ring |
| breakpoints `md` / `lg` | 720 px / 1080 px | the size classes below |
| `ease-spring`, `ease-smooth` | cubic-béziers | pops and entrances |

Light theme only for now; a "night banana" dark theme is a planned addition (ROADMAP.md).

## Building UI

- Classes are written in Tailwind's canonical form (`border-ink-900/6`, not
  `border-ink-900/[0.06]`), enforced by `pnpm lint`, rewritten by `pnpm lint:fix`.
- Style with **Tailwind utilities in templates**. There are no component styles and no inline
  styles (CSP, SECURITY.md §7).
- **Anything reused is an Angular component** in `src/app/ui`, never a shared CSS class or
  `@apply` recipe. Styled native controls are attribute components or directives, so they keep
  their native semantics (`type`, `disabled`, `routerLink`, labels):

  | Component | Use |
  |---|---|
  | `button[bnButton]`, `a[bnButton]` | text buttons: `primary`, `secondary`, `ghost`, `danger`; `sm`; `block`; optional `icon` |
  | `button[bnIconButton]`, `a[bnIconButton]` | round icon buttons: `plain`, `tinted`, `inverse` (on dark); sizes `sm`/`md`/`lg` |
  | `bn-text-field`, `bn-textarea-field`, `bn-password-field` | text, multi-line text, password with reveal toggle; optional start icon, `mono` for keys and codes |
  | `bn-select-field`, `bn-range-field`, `bn-switch-field`, `bn-checkbox-field`, `bn-file-field` | drop-down, slider, on/off switch for a setting that applies at once (a real checkbox), checkbox for something confirmed or picked on submit (e.g. "I have stored my recovery key"), file picker |
  | `bn-fieldset` | captioned group of fields (e.g. websites) |
  | `[bnFieldAction]`, `[bnFieldSuffix]` | project a button beside a field, or inside the end of a text field |
  | `bn-card`, `bn-row` | surfaces, and label/value rows with actions |
  | `bn-page`, `bn-page-header` | screen column and header (leading / title / actions) |
  | `bn-disclosure` | collapsed "More" / "Advanced" / "Options" sections |
  | `bn-banner`, `bn-empty-state`, `bn-secret-block`, `bn-strength-meter`, `bn-avatar`, `button[bnChip]`, `bn-spinner`, `a[bnNavLink]`, `bn-icon`, `bn-logo`, `bn-toasts` | the rest |

- Forms use Signal Forms. Every `*Field` renders the same anatomy: label (visible, or kept for
  screen readers only, e.g. search and website rows), control, projected extras (a strength
  meter), then the hint, and below it the error once the field was left (or a submit was tried).
  The hint stays while the error shows, so the guidance is there while the user corrects the input
  (as GOV.UK and USWDS do); `aria-describedby` names the error first, then the hint. Only when both
  would say the same (the new password's strength warning) is it shown once, as the error. Fields have
  a visible `ink-500` border; on focus it becomes a 2 px `banana-700` ring (≥ 3.7:1 on white,
  the fruit and the cards; the lighter `banana-500` was only 1.8:1), without a separate outline. Label, hint, placeholder and the
  like are part of the form schema, so a template line is just `<bn-text-field [formField]="f.name" />`.
  Rules (required, lengths, "at least one character set") live in the schema too, each with a
  message that says how to fix it, and a rule-disabled control looks disabled, label included
  (`ink-500`, `GrayText` in forced colours; e.g. the generator's last enabled character set).
  A checkbox's box and a switch's track sit centred on the first line of their label, so they
  stay put when the label wraps.
- Submit buttons are never disabled because the form is invalid, only while busy (and the
  editor's Save when the item was deleted on another device, with a banner saying so): a submit
  attempt (button or Enter) shows every field's error and focuses the first invalid field
  (`onInvalid: focusFirstInvalid`, `ui/fields/focus-first-invalid.ts`). Required fields use
  `required()` in the schema, so they are marked required for screen readers from the start.
  Visibly, forms that mix required and optional fields mark the optional ones: `optional(field)` in
  the schema adds a muted "(optional)" after the label (the item editor, the KeePass import). Forms
  where every field is required (the sign-in screens) mark nothing, and settings (a switch, a
  select that always has a value) aren't marked.
- Toasts confirm (`ToastService.show(text)`, ink with a check, 2.2 s) or report a failure
  (`{ tone: 'error' }`, red with an alert icon, 6 s, announced as an alert).
- Variants such as `locked:` (inside the peel) and the size breakpoints `md:` / `lg:` are the only
  way screens differ; there are no per-platform styles.

## Motion

| Utility | Duration | Used for |
|---|---|---|
| `animate-fade-in` / `animate-fade-out` | 240 / 140 ms | fades, empty states, the shell |
| `animate-rise` / `animate-sink` | 420 / 240 ms | list rows (staggered), menus, inline panels |
| `animate-pop` / `animate-pop-out` | 260 / 140 ms | the auth card, toasts |
| `animate-shake` | 420 ms | wrong password |
| `animate-wobble` | 1.1 s loop | the banana while booting or busy |
| peel | ~800 ms | peel open/close (`peel.css`) |
| route: forward / back | 260 / 340 ms | deeper into the vault (list → item → edit) slides the new screen in from the end; back from the start |
| route: switch | 140 + 300 ms | another section or a sibling item: crossfade with a small lift |

- Angular's `animate.enter` / `animate.leave` take these utility classes; route changes use the
  View Transitions API (`core/route-transitions.ts`, keyframes in `motion.css`). Only the content
  area animates (`bn-main`, and the detail pane `bn-detail` in the split view): the header, bottom
  navigation and sidebar never move. The kind of navigation picks the animation. In the split
  view, navigating within the vault (opening an item, "+" new entry) leaves the list pane still
  and animates only the detail pane. Small state changes (hover, press, switches, chevrons, the FAB's
  plus → close) use Tailwind transitions.
- `prefers-reduced-motion: reduce` collapses every animation and transition (`motion.css`); the
  peel then simply fades.
- Dynamic values go through CSS custom properties set with `[style.--x]` bindings (CSSOM, allowed
  by the CSP), e.g. the list stagger index.

## Simple first, advanced tucked away

- Vault: a title, search and the list. Filters sit behind the filter button. One floating "+"
  opens Login / Secure note.
- Item: name, username, password (masked, reveal, copy), one-time code with a countdown ring and
  copy, websites, notes. Dates and "Delete" live under **More**, and deleting asks for
  confirmation.
- Editor: name, username, password with an inline generator, websites, notes. TOTP setup is a
  collapsed section (opened when a save finds its key invalid). A sync never replaces unsaved
  edits: a newer version from another device shows a banner with "Load the latest version", and
  a save against it asks first ("save again to replace that version").
- Generator: the password, a strength bar, one length slider; character sets under **Options**.
- Settings: account and **Lock now** up front. Auto-lock, KeePass import, signed-in devices and
  invites (admins) live under **Advanced**.

## Platforms & layout

| Size class (`html[data-layout]`) | Width | Layout |
|---|---|---|
| `compact` | < 720 px | top bar with sync and lock, one screen at a time, bottom navigation, FAB above it |
| `medium` | 720–1079 px | sidebar (navigation, sync status, Lock), one content column |
| `expanded` | ≥ 1080 px | sidebar, list pane and detail side by side |

`PlatformService` decides which structure is rendered (so hidden layouts are not in the DOM);
Tailwind's `md:` / `lg:` breakpoints use the same widths. Safe-area insets are respected on
mobile, in every layout and orientation: a phone on its side (often the medium layout) keeps the
side nav, content, add button and toasts clear of the notch and the gesture bar, a blurred strip
sits behind the status bar in the wider layouts, and the page's scroll padding includes the
insets. Desktop windows keep the native title bar. The native shells ask for the server URL on
first launch; while no account is stored, the signed-out screens (sign-in, invite, recovery,
first-admin setup) show it with a **Change server** button.

## Accessibility

The target is **WCAG 2.2 level AA** on every platform. UI changes are reviewed with the
`ui-review` skill (`.claude/skills/ui-review`), which runs the `ui-a11y-reviewer` agent
(`.claude/agents/ui-a11y-reviewer.md`) and checks the running mock client.

- Every control has a label. Icons are `aria-hidden` and icon buttons carry `aria-label`s.
- Focus rings are always visible and gold (every field, switch, checkbox, slider and file picker
  shows its ring on any focus, also after a mouse click or a submit moved focus there; in Windows high contrast they use
  the system Highlight colour): a 2 px `focus` (`banana-700`) outline with a 2 px gap on
  buttons and links (`banana-200` on dark surfaces) and a `banana-700` ring on fields. `banana-700`
  keeps ≥ 3:1 on white, the cards, `banana-100`–`300` and `ink-900`; it is too faint on
  `banana-400`/`500`, so nothing focusable sits directly on those (the locked backdrop shows
  only the card), and the compact top bar is `banana-50/95` so rings on it stay ≥ 3:1
  even with a dark block scrolled underneath. Fields hide the outline with `outline-hidden`, which
  keeps it in Windows high-contrast mode, so focus shows there too. In
  the compact layout `<html>` has scroll padding for the top bar and bottom navigation, so a
  focused element never scrolls underneath them.
- The active navigation entry and list row use `aria-current="page"`, which also drives their
  styling: a banana fill with an `ink-500` ring (≥ 3:1), not colour alone.
- Field errors reach screen readers once, through the always-present regions of `bn-announcer`
  (`ui/announcer.ts`, rules in `FieldUi`): assertively when the user leaves a field that shows an
  error (politely if they moved into another field) or presses Enter in it (again on every Enter),
  politely when the error changes while they type, so it doesn't cut off their typing. Errors a
  submit attempt reveals on other fields are not announced: focus moves to the first invalid one,
  which reads its error through `aria-describedby`. Pressing the submit button with the mouse or by
  touch from inside a field (a press of under half a second) doesn't count as leaving it, and a
  reset forgets that a field was left. The file field counts as left only after a file was chosen,
  since opening the picker moves focus away.
- A sign-up submitted before the password's strength estimate arrived waits for it ("Checking
  password…") and then goes through or shows why not; it is never silently ignored. If the
  password or the screen changes meanwhile, it is dropped and the user submits again.
- The sign-in/unlock error and the editor's save error are the exception to the next point: they
  stay up while the next attempt runs (no layout shift), faded to 75 % (still ≥ 4.5:1) and back to
  full strength if that attempt fails too. A repeat of the same text would be silent as an alert,
  so they have no `role="alert"` and are read out through the announcer on every failure. The
  sign-in/unlock error is also part of the password field's description, so it can still be heard
  from the field after the announcement.
  The editor's save error sits under its header, next to Save and the other notices, and is
  scrolled into view when it appears.
- A focused vault row scrolls into view below the list's sticky header (its height is measured)
  and above the add button, never under either. The list header sticks at the top safe-area inset
  (in the split view its pane already starts there). On phones its title therefore tucks under the
  top bar and the search field stays just below it (on purpose: the bottom nav shows where you
  are, and the list keeps the height). The add menu opens
  upward from its button (Login nearest), Tab goes from the button into it, and it closes on Escape
  (focus back on the button) or when focus moves to something outside it.
- Banners and other errors use `role="alert"`; confirmation toasts are a polite live region and error toasts an
  alert region, both always in the DOM. The strength meter's word is read out ("Password
  strength: Strong"); only its bar is hidden from screen readers.
- Text contrast meets WCAG AA on both the peel and the fruit backgrounds.

### Accepted deviations

Open findings that are still to be fixed are tracked in [ACCESSIBILITY.md](ACCESSIBILITY.md).

Findings from a review that were deliberately not fixed, each with the reason and the conditions
under which it holds. Reviewers do not re-report these unless the conditions change.

None yet.

## Iconography & logo

Hand-drawn 24×24 stroke icons (`ui/icon.ts`). The logo is always the **whole banana**
(`ui/logo.ts`): a plump crescent from a short curved stem at the top end to the small dark tip
at the other end, with a soft ridge and highlight. `public/favicon.svg` is the same drawing, and
the desktop and Android icons are rendered from it (`pnpm --filter @banaan/desktop icons`, then
copy the Android mipmaps into `apps/mobile/android/.../res`). Empty states use an icon that
says what is (not) there (`bn-empty-state icon="…"`), not the logo.
