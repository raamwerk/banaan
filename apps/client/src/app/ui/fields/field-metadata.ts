import type { Signal } from '@angular/core';
import { type LogicFn, MetadataKey, type PathKind, type SchemaPath, type SchemaPathRules, createMetadataKey, metadata } from '@angular/forms/signals';
import type { IconName } from '../icon';

/**
 * Presentation metadata for the `*Field` controls (`ui/fields/`), set in
 * the form schema next to the validation rules:
 *
 *   form(model, (s) => {
 *     label(s.name, 'Name');
 *     placeholder(s.name, 'e.g. Banana Bank');
 *     label(s.password, () => (this.isNew() ? 'Choose a password' : 'Password'));
 *   });
 *
 * Every setter takes a constant or a logic function (reactive, gets the field context).
 * `required`, `maxLength`, `min` and `max` come from Angular's own rules.
 */

/** A select option. */
export interface FieldOption {
  readonly value: string;
  readonly label: string;
}

export type FieldInputType = 'text' | 'url' | 'search';
export type FieldInputMode = 'text' | 'url' | 'email' | 'numeric' | 'search';

type Key<M> = MetadataKey<Signal<M | undefined>, M, M | undefined>;
type Path<T, K extends PathKind> = SchemaPath<T, SchemaPathRules.Supported, K>;

export const LABEL: Key<string> = createMetadataKey<string>();
/** Keeps the label for assistive technology only (no room for a visible one, e.g. search). */
export const HIDE_LABEL: Key<boolean> = createMetadataKey<boolean>();
export const HINT: Key<string> = createMetadataKey<string>();
export const PLACEHOLDER: Key<string> = createMetadataKey<string>();
/** Autofill token. Defaults to `off`: nothing goes into the browser's stores unless asked for. */
export const AUTOCOMPLETE: Key<string> = createMetadataKey<string>();
export const INPUT_TYPE: Key<FieldInputType> = createMetadataKey<FieldInputType>();
export const INPUT_MODE: Key<FieldInputMode> = createMetadataKey<FieldInputMode>();
/**
 * Shows "(optional)" after the label. Forms that mix required and optional fields mark the optional
 * ones; forms where every field is required mark none (WCAG 3.3.2, DESIGN.md "Accessibility").
 * Shown by the fields that use `FieldFrame` (not the switch and checkbox, which are settings or
 * confirmations); a group of fields uses `bn-fieldset [optional]`.
 */
export const OPTIONAL: Key<boolean> = createMetadataKey<boolean>();
/**
 * Ids of other elements that describe the field, read after its own error and hint: e.g. a
 * form-level error about it (the sign-in error banner and the password). Space-separated; empty = none.
 */
export const DESCRIBED_BY: Key<string> = createMetadataKey<string>();
/** Monospace text, for keys and codes. */
export const MONO: Key<boolean> = createMetadataKey<boolean>();
/** Icon inside the start of a text field. */
export const ICON: Key<IconName> = createMetadataKey<IconName>();
export const OPTIONS: Key<readonly FieldOption[]> = createMetadataKey<readonly FieldOption[]>();
/** File types a file field offers (the `accept` attribute). */
export const ACCEPT: Key<string> = createMetadataKey<string>();

function setter<M>(key: Key<M>) {
  return <T, K extends PathKind = PathKind.Root>(path: Path<T, K>, value: M | LogicFn<T, M, K>): void => {
    const logic = (typeof value === 'function' ? value : () => value) as LogicFn<T, M, K>;
    metadata(path, key, logic as never);
  };
}

function flag(key: Key<boolean>) {
  const set = setter(key);
  return <T, K extends PathKind = PathKind.Root>(path: Path<T, K>, value: boolean | LogicFn<T, boolean, K> = true): void => set(path, value);
}

export const label = setter(LABEL);
export const hideLabel = flag(HIDE_LABEL);
export const optional = flag(OPTIONAL);
export const hint = setter(HINT);
export const placeholder = setter(PLACEHOLDER);
export const autocomplete = setter(AUTOCOMPLETE);
export const inputType = setter(INPUT_TYPE);
export const inputMode = setter(INPUT_MODE);
export const describedBy = setter(DESCRIBED_BY);
export const mono = flag(MONO);
export const icon = setter(ICON);
export const options = setter(OPTIONS);
export const accept = setter(ACCEPT);
