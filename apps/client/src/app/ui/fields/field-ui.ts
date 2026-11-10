import { type Signal, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { FORM_FIELD, type MetadataKey } from '@angular/forms/signals';
import { AUTOCOMPLETE, HIDE_LABEL, HINT, LABEL, MONO, PLACEHOLDER } from './field-metadata';

let movingFocus = false;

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

  readonly disabled = computed(() => this.state().disabled());
  readonly readonly = computed(() => this.state().readonly());
  readonly required = computed(() => this.state().required());
  readonly maxLength = computed(() => this.state().maxLength?.() ?? null);
  /** The first error with a message, once the user has left the field (or tried to submit). */
  readonly error = computed(() => (this.state().touched() ? (this.formField.errors().find((e) => e.message)?.message ?? '') : ''));
  readonly invalid = computed(() => this.state().touched() && this.state().invalid());
  readonly describedBy = computed(() => (this.error() ? this.errorId() : this.hint() ? this.hintId() : null));

  meta<M, F = M>(key: MetadataKey<Signal<M | undefined>, M, M | undefined>, fallback: F): Signal<M | F> {
    return computed(() => this.state().metadata(key)?.() ?? fallback);
  }

  /**
   * Whether an error is announced (`role="alert"`): while the user is in this field (pressing Enter
   * in it), once they edited it, or once they have left it. Errors that a submit attempt reveals on the
   * other fields stay silent: the submit moves focus to the first invalid one, which reads its error
   * through `aria-describedby`, so each error is heard once and they don't all interrupt together.
   * "Left" is forgotten when the field is reset (`touched` goes back to false).
   */
  private readonly focused = signal(false);
  private readonly left = signal(false);
  private readonly forgetLeft = effect(() => {
    if (!this.state().touched()) this.left.set(false);
  });
  /**
   * Decided each time the error text appears or changes, never flipped onto text already on screen
   * (screen readers differ on whether that is read out).
   */
  private readonly announceState = linkedSignal({ source: () => this.error(), computation: (error) => !!error && untracked(() => this.focused() || this.left() || this.state().dirty()) });
  readonly announce = this.announceState.asReadonly();
  private readonly blurWhenDisabled = effect(() => {
    // A control disabled (or removed) while focused may never fire blur.
    if (this.state().disabled()) this.focused.set(false);
  });

  /** Call on the control's `focus` event. */
  enter(): void {
    if (!movingFocus) this.focused.set(true);
  }

  /** Call on the control's `blur` event when leaving must not count as "left" (the file picker). */
  exit(): void {
    this.focused.set(false);
  }

  /** Call on the control's `blur` event. */
  touch(): void {
    this.exit();
    this.state().markAsTouched();
    this.left.set(true);
  }
}
