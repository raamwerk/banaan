import type { FieldTree } from '@angular/forms/signals';
import { moveFocus, submitAttempts } from './field-ui';

/**
 * Signal Forms `onInvalid` handler: after a submit attempt marked every field touched (so each one
 * shows its error), move focus to the first field with an error, so keyboard and screen-reader
 * users land on it and hear its message (WCAG 3.3.1, DESIGN.md "Accessibility").
 */
export function focusFirstInvalid(root: FieldTree<unknown>): void {
  submitAttempts.update((n) => n + 1);
  const first = root().errorSummary()[0]?.fieldTree();
  if (first) moveFocus(() => first.focusBoundControl());
}
