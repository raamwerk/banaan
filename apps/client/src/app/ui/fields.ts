import { Component, Directive, ElementRef, type Signal, booleanAttribute, computed, contentChild, effect, inject, input, model, viewChild } from '@angular/core';
import { FORM_FIELD, type FormCheckboxControl, type FormValueControl, type MetadataKey } from '@angular/forms/signals';
import { ACCEPT, AUTOCOMPLETE, HIDE_LABEL, HINT, ICON, INPUT_MODE, INPUT_TYPE, LABEL, MONO, OPTIONS, PLACEHOLDER } from './field-metadata';
import { Icon } from './icon';

/**
 * Everything a `*Field` control needs from the `[formField]` directive bound to it from outside:
 * the field state, its generated unique name (used as the control's `id` and the label's `for`),
 * the presentation metadata from the schema (`ui/field-metadata.ts`) and the error to show.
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

/** The hint, or the error once there is one. Ids match `FieldUi.describedBy`. */
@Component({
  selector: 'bn-field-message',
  template: `
    @if (ui().error()) {
      <p [id]="ui().errorId()" class="animate-fade-in text-sm font-medium text-red-700" role="alert">{{ ui().error() }}</p>
    } @else if (ui().hint()) {
      <p [id]="ui().hintId()" class="text-[0.8125rem] leading-snug text-ink-500">{{ ui().hint() }}</p>
    }
  `,
})
export class FieldMessage {
  readonly ui = input.required<FieldUi>();
}

/** Label above, the control, extra projected content, then hint or error. */
@Component({
  selector: 'bn-field-frame',
  imports: [FieldMessage],
  host: { class: 'flex flex-col gap-1.5' },
  template: `
    @if (ui().label()) {
      <label [for]="ui().id()" class="text-sm font-medium text-ink-700" [class.sr-only]="ui().hideLabel()">{{ ui().label() }}</label>
    }
    <ng-content />
    <bn-field-message [ui]="ui()" />
  `,
})
export class FieldFrame {
  readonly ui = input.required<FieldUi>();
}

/** Projected into a field: a button beside the control (e.g. "generate", "remove"). */
@Directive({ selector: '[bnFieldAction]' })
export class FieldAction {}

/** Projected into a text field: a button inside the end of the control (e.g. "filter"). */
@Directive({ selector: '[bnFieldSuffix]' })
export class FieldSuffix {}

const CONTROL =
  'block w-full rounded-xl bg-white px-3.5 py-2.5 text-[0.9375rem] text-ink-900 shadow-xs ring-1 ring-ink-900/12 transition duration-150 placeholder:text-ink-400 hover:ring-ink-900/20 focus:outline-none focus:ring-2 focus:ring-banana-500 disabled:opacity-60';
const FILE =
  'block w-full cursor-pointer text-sm text-ink-600 file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-ink-900/[0.06] file:px-4 file:py-2 file:text-sm file:font-semibold file:text-ink-800 hover:file:bg-ink-900/10';

/** Styles the native element inside a field. Internal to the `*Field` controls. */
@Directive({
  selector: 'input[bnControl], textarea[bnControl], select[bnControl]',
  host: { '[class]': 'classes()' },
})
export class Control {
  readonly mono = input(false, { transform: booleanAttribute });
  private readonly isFile = (inject(ElementRef).nativeElement as HTMLElement).getAttribute('type') === 'file';
  protected readonly classes = computed(() => (this.isFile ? FILE : CONTROL + (this.mono() ? ' font-mono tracking-wide' : '')));
}

/**
 * Single-line text. Metadata: label, hideLabel, hint, placeholder, autocomplete, inputType,
 * inputMode, mono, icon. Projects `[bnFieldSuffix]`, `[bnFieldAction]` and content below.
 * Spell checking and auto-correction are always off: field contents may be secrets, and some
 * browsers send spell-checked text to a remote service.
 */
@Component({
  selector: 'bn-text-field',
  imports: [Control, FieldFrame, Icon],
  host: { class: 'block' },
  template: `
    <bn-field-frame [ui]="ui">
      <div class="flex items-center gap-1">
        <div class="relative min-w-0 flex-1">
          @if (icon()) {
            <bn-icon [name]="icon()!" class="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-400" />
          }
          <input
            #control
            bnControl
            [class.pl-11]="!!icon()"
            [class.pr-12]="!!suffix()"
            [mono]="ui.mono()"
            [id]="ui.id()"
            [type]="type()"
            [value]="value()"
            (input)="value.set(control.value)"
            (blur)="ui.touch()"
            [disabled]="ui.disabled()"
            [readOnly]="ui.readonly()"
            [required]="ui.required()"
            [attr.maxlength]="ui.maxLength()"
            [attr.aria-invalid]="ui.invalid() ? 'true' : null"
            [attr.aria-describedby]="ui.describedBy()"
            [attr.autocomplete]="ui.autocomplete()"
            [attr.inputmode]="inputMode()"
            [placeholder]="ui.placeholder()"
            spellcheck="false"
            autocapitalize="off"
            autocorrect="off"
          />
          <div class="absolute top-1/2 right-1 flex -translate-y-1/2"><ng-content select="[bnFieldSuffix]" /></div>
        </div>
        <ng-content select="[bnFieldAction]" />
      </div>
      <ng-content />
    </bn-field-frame>
  `,
})
export class TextField implements FormValueControl<string> {
  readonly value = model('');
  protected readonly ui = new FieldUi();
  protected readonly type = this.ui.meta(INPUT_TYPE, 'text');
  protected readonly inputMode = this.ui.meta(INPUT_MODE, null);
  protected readonly icon = this.ui.meta(ICON, null);
  protected readonly suffix = contentChild(FieldSuffix);
  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }
}

/** Multi-line text. Metadata: label, hideLabel, hint, placeholder, mono. `rows` is layout. */
@Component({
  selector: 'bn-textarea-field',
  imports: [Control, FieldFrame],
  host: { class: 'block' },
  template: `
    <bn-field-frame [ui]="ui">
      <textarea
        #control
        bnControl
        [mono]="ui.mono()"
        [id]="ui.id()"
        [rows]="rows()"
        [value]="value()"
        (input)="value.set(control.value)"
        (blur)="ui.touch()"
        [disabled]="ui.disabled()"
        [readOnly]="ui.readonly()"
        [required]="ui.required()"
        [attr.maxlength]="ui.maxLength()"
        [attr.aria-invalid]="ui.invalid() ? 'true' : null"
        [attr.aria-describedby]="ui.describedBy()"
        [attr.autocomplete]="ui.autocomplete()"
        [placeholder]="ui.placeholder()"
        spellcheck="false"
        autocapitalize="off"
        autocorrect="off"
      ></textarea>
      <ng-content />
    </bn-field-frame>
  `,
})
export class TextareaField implements FormValueControl<string> {
  readonly value = model('');
  readonly rows = input(3);
  protected readonly ui = new FieldUi();
  private readonly control = viewChild.required<ElementRef<HTMLTextAreaElement>>('control');

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }
}

/** Drop-down over string values. Metadata: label, hideLabel, hint, options. */
@Component({
  selector: 'bn-select-field',
  imports: [Control, FieldFrame],
  host: { class: 'block' },
  template: `
    <bn-field-frame [ui]="ui">
      <select
        #control
        bnControl
        [id]="ui.id()"
        (change)="value.set(control.value)"
        (blur)="ui.touch()"
        [disabled]="ui.disabled()"
        [required]="ui.required()"
        [attr.aria-invalid]="ui.invalid() ? 'true' : null"
        [attr.aria-describedby]="ui.describedBy()"
      >
        @for (o of options(); track o.value) {
          <option [value]="o.value" [selected]="o.value === value()">{{ o.label }}</option>
        }
      </select>
      <ng-content />
    </bn-field-frame>
  `,
})
export class SelectField implements FormValueControl<string> {
  readonly value = model('');
  protected readonly ui = new FieldUi();
  protected readonly options = this.ui.meta(OPTIONS, []);
  private readonly control = viewChild.required<ElementRef<HTMLSelectElement>>('control');

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }
}

/** Slider over a number. Metadata: label, hideLabel, hint; bounds from the `min`/`max` rules. */
@Component({
  selector: 'bn-range-field',
  imports: [FieldFrame],
  host: { class: 'block' },
  template: `
    <bn-field-frame [ui]="ui">
      <input
        #control
        type="range"
        class="w-full cursor-pointer accent-ink-900 disabled:cursor-not-allowed disabled:opacity-60"
        [id]="ui.id()"
        [attr.min]="lower()"
        [attr.max]="upper()"
        [value]="value()"
        (input)="value.set(control.valueAsNumber)"
        (blur)="ui.touch()"
        [disabled]="ui.disabled()"
        [attr.aria-invalid]="ui.invalid() ? 'true' : null"
        [attr.aria-describedby]="ui.describedBy()"
      />
      <ng-content />
    </bn-field-frame>
  `,
})
export class RangeField implements FormValueControl<number> {
  readonly value = model(0);
  protected readonly ui = new FieldUi();
  protected readonly lower = computed(() => this.ui.state().min?.() ?? null);
  protected readonly upper = computed(() => this.ui.state().max?.() ?? null);
  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }
}

/** On/off switch backed by a real checkbox, label beside it. Metadata: label, hint. */
@Component({
  selector: 'bn-switch-field',
  imports: [FieldMessage],
  host: { class: 'block' },
  template: `
    <label [for]="ui.id()" class="flex cursor-pointer items-center justify-between gap-4 py-1.5 has-[:disabled]:cursor-not-allowed">
      <span class="text-[0.9375rem] text-ink-800">{{ ui.label() }}</span>
      <input
        #control
        type="checkbox"
        role="switch"
        [id]="ui.id()"
        [checked]="checked()"
        (change)="checked.set(control.checked)"
        (blur)="ui.touch()"
        [disabled]="ui.disabled()"
        [required]="ui.required()"
        [attr.aria-invalid]="ui.invalid() ? 'true' : null"
        [attr.aria-describedby]="ui.describedBy()"
        class="relative h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-ink-900/15 transition-colors duration-200 before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-white before:shadow-sm before:transition-transform before:duration-200 before:ease-spring checked:bg-stem-500 checked:before:translate-x-4 disabled:cursor-not-allowed disabled:opacity-60"
      />
    </label>
    <bn-field-message [ui]="ui" />
  `,
})
export class SwitchField implements FormCheckboxControl {
  readonly checked = model(false);
  protected readonly ui = new FieldUi();
  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }
}

/** Picks one file. The value is the `File` (or null); clearing the value clears the picker. Metadata: label, hint, accept. */
@Component({
  selector: 'bn-file-field',
  imports: [Control, FieldFrame],
  host: { class: 'block' },
  template: `
    <bn-field-frame [ui]="ui">
      <input
        #control
        bnControl
        type="file"
        [id]="ui.id()"
        [accept]="accept()"
        (change)="value.set(control.files?.[0] ?? null)"
        (blur)="ui.touch()"
        [disabled]="ui.disabled()"
        [required]="ui.required()"
        [attr.aria-invalid]="ui.invalid() ? 'true' : null"
        [attr.aria-describedby]="ui.describedBy()"
      />
      <ng-content />
    </bn-field-frame>
  `,
})
export class FileField implements FormValueControl<File | null> {
  readonly value = model<File | null>(null);
  protected readonly ui = new FieldUi();
  protected readonly accept = this.ui.meta(ACCEPT, '');
  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');

  constructor() {
    // A file input's value can only be cleared from code, not set.
    effect(() => {
      const input = this.control().nativeElement;
      if (!this.value() && input.value) input.value = '';
    });
  }

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }
}

/** A captioned group of fields (e.g. the website rows). */
@Component({
  selector: 'bn-fieldset',
  template: `
    <fieldset class="flex min-w-0 flex-col gap-2">
      <legend class="mb-1.5 text-sm font-medium text-ink-700">{{ legend() }}</legend>
      <ng-content />
    </fieldset>
  `,
})
export class Fieldset {
  readonly legend = input.required<string>();
}
