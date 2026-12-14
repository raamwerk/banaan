---
name: ui-review
description: Review Banaan's UI for accessibility (WCAG 2.2 AA) and UI/UX problems — a static review by the ui-a11y-reviewer agent plus a live check of the running mock client in the built-in browser (keyboard, accessibility tree, focus, contrast, layouts, reduced motion). Use after UI changes in apps/client, before opening a PR that touches the UI, and when asked for a UI, UX, accessibility or WCAG audit.
---

# ui-review: accessibility and UI/UX review

You review the Banaan client for WCAG 2.2 AA conformance and UI/UX antipatterns, then report. You
do **not** fix anything during the review: the user decides which findings to address.

## 0. Scope

- **Change review** (default when the branch has UI changes): the files changed against `main`
  under `apps/client/src/**` (templates, `ui/`, `styles.css`, `styles/*.css`, `index.html`), plus
  the screens that use a changed `ui/` component. Get them with `git diff --name-only main...HEAD`
  and the working tree.
- **Full audit** (when asked, or when the scope is unclear — ask): every screen and component.

## 1. Static review

Run the `ui-a11y-reviewer` agent (`.claude/agents/ui-a11y-reviewer.md`) with the scope from §0.
If that agent type is not available in this session (agents are discovered at session start), run a
`general-purpose` agent told to read that file, adopt it completely and stay read-only. For a full
audit, split the work so each agent reads its files closely, for example (a) `ui/**` and
`styles.css`/`styles/*.css`, (b) `features/auth`, `features/shell` and `app.ts`, (c)
`features/vault`, `features/generator`, `features/settings`.

Tell every agent: each observation of something that could be better is a numbered finding, `info`
and polish included. No unnumbered remarks, "polish" lists or side notes; only checks that passed
go unnumbered under "verified fine".

## 2. Live check

Start the `client-mock` configuration from `.claude/launch.json` with `preview_start` (the
in-browser mock backend; no account, no network, no real secrets). Use only made-up test data. Never
enter real passwords or keys.

Walk through: sign up / sign in, the recovery kit, unlock, the vault list, an item (reveal, copy,
TOTP), the editor with the generator, settings with **Advanced** open, lock. At each step:

1. **Accessibility tree** (`read_page`): names, roles, states, headings, landmarks, live regions.
2. **Keyboard**: Tab / Shift+Tab / Enter / Space / Escape through the screen with `computer` key
   presses; after each route change, lock/unlock and dialog close, read `document.activeElement`
   with `javascript_tool` (inspection only) to confirm where focus went and that a focus ring is
   visible and not covered by the header, bottom nav or toasts.
3. **Contrast**: read computed `color` / `background-color` (walk up to the first opaque
   background) for text, placeholders, hints, chips and borders, and compute the ratio.
4. **Layouts**: `resize_window` to 375×812 (compact), 768×1024 (medium), desktop (expanded), and a
   320 px wide viewport for reflow (1.4.10); check for horizontal scroll
   (`document.documentElement.scrollWidth > innerWidth`) and clipped text.
5. **Reduced motion**: confirm the `prefers-reduced-motion` rules in `motion.css` cover what you saw
   animate (the pane cannot emulate the media query; read the CSS and computed durations).
6. Check the items the agent listed under "Needs a live check".

Reset the viewport with `resize_window` preset `desktop` and stop the server with `preview_stop`
when done.

## 3. Report

Merge static and live results into one list, removing duplicates, most severe first, with the
agent's format. **Number everything**: every observation, down to `info`, is a finding with its own
id. Nothing is left in an unnumbered remark, a polish list or a summary line, so nothing gets lost.
Each finding has: id, severity, WCAG SC (or `UX` / `DESIGN.md`), `file:line`, scenario, fix. Mark
each finding as confirmed live, static only, or live only. Leave out anything already listed in
DESIGN.md → Accessibility → Accepted deviations. A finding already listed in ACCESSIBILITY.md keeps
its id there and is marked as known. End with what could not be verified (real screen
readers — NVDA, TalkBack, VoiceOver — and the native Tauri/Android shells).

Then ask the user which findings to fix now, listing every id (grouping by severity is fine; leaving
`low` or `info` findings out of the question is not). For each one they put off, add it to ACCESSIBILITY.md
(problem, where, WCAG SC); for each one they decline, offer to record it as an accepted deviation
in DESIGN.md with the reason. Remove a finding from ACCESSIBILITY.md in the change that fixes it. Fixes follow CLAUDE.md: shared problems are fixed
in the `ui/` component, DESIGN.md is updated in the same change, and the `appsec-reviewer` runs
too if a fix touches secrets, clipboard, storage or CSP.
