import type { FieldTree } from '@angular/forms/signals';

/**
 * Signal Forms `onInvalid` handler: after a submit attempt marked every field touched (so each one
 * shows its error), move focus to the first field with an error, so keyboard and screen-reader
 * users land on it and hear its message (WCAG 3.3.1, DESIGN.md "Accessibility").
 */
export function focusFirstInvalid(root: FieldTree<unknown>): void {
  root().errorSummary()[0]?.fieldTree().focusBoundControl();
}
