import { DOCUMENT, DestroyRef, type Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { Announcer } from '../announcer';
import { FORM_FIELD, type MetadataKey } from '@angular/forms/signals';
import { AUTOCOMPLETE, DESCRIBED_BY, HIDE_LABEL, HINT, LABEL, MONO, OPTIONAL, PLACEHOLDER } from './field-metadata';

let movingFocus = false;

/** Counts submit attempts that ended invalid, so a field the user is in can say its error again. */
export const submitAttempts = signal(0);

/** How many fields have focus (0 or 1): another field's error then doesn't interrupt assertively. */
const focusedFields = signal(0);

/** When the pointer last went down on a submit button (a mouse or touch submit, any browser). */
let pointerSubmitAt = 0;
let pointerWatched = false;
function watchPointer(doc: Document): void {
  if (pointerWatched) return;
  pointerWatched = true;
  doc.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target instanceof Element && e.target.closest('button[type="submit"]')) pointerSubmitAt = Date.now();
    },
    { capture: true },
  );
  doc.addEventListener('pointercancel', () => (pointerSubmitAt = 0), { capture: true });
}

/**
 * Runs `fn`, which moves focus to a field (e.g. the first invalid one after a submit attempt), so
 * that this focus doesn't count as the user being in the field: the field reads its error through
 * `aria-describedby` as it gets focus, and an alert on top would say it twice.
 */
export function moveFocus(fn: () => void): void {
  movingFocus = true;
  try {
    fn();
  } finally {
    movingFocus = false;
  }
}

/**
 * Everything a `*Field` control needs from the `[formField]` directive bound to it from outside:
 * the field state, its generated unique name (used as the control's `id` and the label's `for`),
 * the presentation metadata from the schema (`field-metadata.ts`) and the error to show.
 * Create one per control: `protected readonly ui = new FieldUi();`.
 */
export class FieldUi {
  private readonly formField = inject(FORM_FIELD);
  readonly state = this.formField.state;

  readonly id = computed(() => this.state().name());
  readonly hintId = computed(() => `${this.id()}-hint`);
  readonly errorId = computed(() => `${this.id()}-error`);
  readonly label = this.meta(LABEL, '');
  readonly hideLabel = this.meta(HIDE_LABEL, false);
  readonly hint = this.meta(HINT, '');
  readonly placeholder = this.meta(PLACEHOLDER, '');
  readonly autocomplete = this.meta(AUTOCOMPLETE, 'off');
  readonly mono = this.meta(MONO, false);
  private readonly optionalMeta = this.meta(OPTIONAL, false);
  private readonly alsoDescribedBy = this.meta(DESCRIBED_BY, '');

  readonly disabled = computed(() => this.state().disabled());
  readonly readonly = computed(() => this.state().readonly());
  readonly required = computed(() => this.state().required());
  /** Marked optional in the schema (and not required after all). */
  readonly optional = computed(() => this.optionalMeta() && !this.required());
  readonly maxLength = computed(() => this.state().maxLength?.() ?? null);
  /** The first error with a message, once the user has left the field (or tried to submit). */
  readonly error = computed(() => (this.state().touched() ? (this.formField.errors().find((e) => e.message)?.message ?? '') : ''));
  readonly invalid = computed(() => this.state().touched() && this.state().invalid());
  /**
   * The hint stays visible next to an error, so the guidance is there while the user corrects the
   * input (GOV.UK and USWDS do the same). Hidden only while the error says exactly the same (the new
   * password's strength warning).
   */
  readonly shownHint = computed(() => {
    const hint = this.hint();
    return hint && hint !== this.error() ? hint : '';
  });
  /** Error first, then the hint: what's wrong, then the guidance; then anything the schema adds. */
  readonly describedBy = computed(
    () => [this.error() && this.errorId(), this.shownHint() && this.hintId(), this.alsoDescribedBy()].filter(Boolean).join(' ') || null,
  );

  meta<M, F = M>(key: MetadataKey<Signal<M | undefined>, M, M | undefined>, fallback: F): Signal<M | F> {
    return computed(() => this.state().metadata(key)?.() ?? fallback);
  }

  /**
   * How a field's error reaches screen readers (through `Announcer`), so each is heard once:
   * - when the user leaves the field and it shows an error: assertive;
   * - when they press Enter in it (also again, with the same error): assertive;
   * - when it changes while they type in it: polite, so it doesn't cut off their typing;
   * - errors a submit attempt reveals on other fields: not at all. The submit moves focus to the
   *   first invalid field, which reads its error through `aria-describedby`.
   * "Left" is forgotten when the field is reset (`touched` goes back to false).
   */
  private readonly announcer = inject(Announcer);
  private readonly watching = watchPointer(inject(DOCUMENT));
  // A focused field removed from the page (lock, screen change) may never fire blur.
  private readonly cleanup = inject(DestroyRef).onDestroy(() => this.exit());
  private readonly focused = signal(false);
  private readonly left = signal(false);
  private lastError = '';
  private lastAttempt = untracked(submitAttempts);
  private readonly forgetLeft = effect(() => {
    if (!this.state().touched()) this.left.set(false);
  });
  private readonly blurWhenDisabled = effect(() => {
    // A control disabled (or removed) while focused may never fire blur.
    if (this.state().disabled()) untracked(() => this.exit());
  });
  private readonly speak = effect(() => {
    const error = this.error();
    const attempt = submitAttempts();
    untracked(() => {
      const changed = error !== this.lastError;
      const retried = attempt !== this.lastAttempt;
      this.lastError = error;
      this.lastAttempt = attempt;
      if (!error || !(changed || retried)) return;
      if (this.focused()) this.announcer.say(error, changed && !retried && this.state().dirty() ? 'polite' : 'assertive');
      else if (changed && this.left()) this.announcer.say(error, focusedFields() > 0 ? 'polite' : 'assertive');
    });
  });

  /** Call on the control's `focus` event. */
  enter(): void {
    if (this.focused()) return;
    this.focused.set(true);
    focusedFields.update((n) => n + 1);
    if (movingFocus) {
      // Focus moved here by a submit: the field reads its current error itself, so don't announce
      // that one; from now on the user is in this field (Enter again, typing) like any other.
      this.lastError = untracked(this.error);
      this.lastAttempt = untracked(submitAttempts);
    }
  }

  /** Call on the control's `blur` event when leaving must not count as "left" (the file picker). */
  exit(): void {
    if (!this.focused()) return;
    this.focused.set(false);
    focusedFields.update((n) => n - 1);
  }

  /**
   * Call on the control's `blur` event. Two blurs don't count as leaving, because the submit then
   * focuses the first invalid field, which reads its error: pressing a submit button with the mouse
   * or by touch from inside the field, and focus moved away by a submit attempt itself.
   */
  touch(): void {
    this.exit();
    this.state().markAsTouched();
    if (!movingFocus && Date.now() - pointerSubmitAt > 500) this.left.set(true);
  }
}
