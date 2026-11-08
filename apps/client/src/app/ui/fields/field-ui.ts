import { type Signal, computed, inject } from '@angular/core';
import { FORM_FIELD, type MetadataKey } from '@angular/forms/signals';
import { AUTOCOMPLETE, HIDE_LABEL, HINT, LABEL, MONO, PLACEHOLDER } from './field-metadata';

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

  touch(): void {
    this.state().markAsTouched();
  }
}
