import type { FieldTree } from '@angular/forms/signals';
import { moveFocus, submitAttempts } from './field-ui';

/**
 * Signal Forms `onInvalid` handler: after a submit attempt marked every field touched (so each one
 * shows its error), move focus to the first field with an error, so keyboard and screen-reader
 * users land on it and hear its message (WCAG 3.3.1, DESIGN.md "Accessibility").
 *
 * "First" is on screen, not in the model (the two can differ), and an error with a message beats
 * one without (e.g. a password whose strength verdict is still missing), so focus never lands on a
 * field that says "invalid" without saying why.
 */
export function focusFirstInvalid(root: FieldTree<unknown>): void {
  submitAttempts.update((n) => n + 1);
  const errors = root().errorSummary();
  const candidates = errors.some((e) => e.message) ? errors.filter((e) => e.message) : errors;
  const placed = candidates.map((e) => {
    const field = e.fieldTree();
    return { field, el: globalThis.document?.getElementById(field.name()) };
  });
  // Stable sort: fields without a control on screen keep their model order, after the others.
  placed.sort((a, b) => {
    if (!a.el || !b.el) return a.el ? -1 : b.el ? 1 : 0;
    return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  const first = placed[0]?.field;
  if (first) moveFocus(() => first.focusBoundControl());
}
