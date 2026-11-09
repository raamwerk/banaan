import { DOCUMENT, inject } from '@angular/core';
import type { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';

/**
 * Route transitions (DESIGN.md "Motion"). Only the content area animates (view-transition names
 * `bn-main` and, in the split view, `bn-detail`); the shell's header and navigation stay still.
 * The kind of navigation picks the animation, via `html[data-nav]` (styles/motion.css):
 * - `forward`: deeper into the vault (list → item → edit): the new screen slides in from the end;
 * - `back`: the reverse;
 * - `switch`: another section (vault, generator, settings) or a sibling (item → item): a crossfade
 *   with a small lift.
 * Navigation within the vault also sets `html[data-nav-within=vault]`: in the split view the list
 * pane is part of both screens, so it stays still and only the detail pane animates.
 */
export type NavKind = 'forward' | 'back' | 'switch';

/** Where a URL sits: its top-level section and how deep inside the vault it is. */
function place(segments: readonly string[]): { section: string; depth: number } {
  const [first, , third] = segments;
  if (first === 'generator' || first === 'settings') return { section: first, depth: 0 };
  if (first === 'item') return { section: 'vault', depth: third === 'edit' ? 2 : 1 };
  if (first === 'new') return { section: 'vault', depth: 2 };
  return { section: 'vault', depth: 0 };
}

/** The section both URLs are in, or null when the navigation crosses sections. */
export function sharedSection(from: readonly string[], to: readonly string[]): string | null {
  const a = place(from).section;
  return a === place(to).section ? a : null;
}

export function navKind(from: readonly string[], to: readonly string[]): NavKind {
  const a = place(from);
  const b = place(to);
  if (a.section !== b.section || a.depth === b.depth) return 'switch';
  return b.depth > a.depth ? 'forward' : 'back';
}

/** URL path segments of the deepest primary route under `root`. */
function segments(root: ActivatedRouteSnapshot): string[] {
  const out: string[] = [];
  for (let r: ActivatedRouteSnapshot | null = root; r; r = r.firstChild) out.push(...r.url.map((s) => s.path));
  return out;
}

/** `withViewTransitions({ onViewTransitionCreated })`: runs in an injection context. */
export function onRouteTransition({ transition, from, to }: ViewTransitionInfo): void {
  const html = inject(DOCUMENT).documentElement;
  const a = segments(from);
  const b = segments(to);
  html.dataset['nav'] = navKind(a, b);
  html.dataset['navWithin'] = sharedSection(a, b) ?? '';
  void transition.finished.finally(() => {
    delete html.dataset['nav'];
    delete html.dataset['navWithin'];
  });
}
