import { Component, ElementRef, model, viewChild } from '@angular/core';
import { type FormCheckboxControl } from '@angular/forms/signals';
import { Icon } from '../icon';
import { FieldUi } from './field-ui';
import { FieldMessage } from './field-message';

/**
 * Checkbox with its label beside it. Use it for something the user confirms or picks that only
 * counts when the form is submitted (e.g. "I have stored my recovery key"); a setting that applies
 * at once is a `bn-switch-field`. Metadata: label, hint.
 */
@Component({
  selector: 'bn-checkbox-field',
  imports: [FieldMessage, Icon],
  host: { class: 'block' },
  template: `
    <label
      [for]="ui.id()"
      class="flex cursor-pointer items-start gap-3 py-1.5 text-[0.9375rem] leading-snug text-ink-800 has-disabled:cursor-not-allowed has-disabled:text-ink-500 forced-colors:has-disabled:text-[GrayText]"
    >
      <!-- One line tall, so the box sits centred on the label's first line however it wraps. -->
      <span class="relative grid h-lh w-5 shrink-0 place-items-center">
        <input
          #control
          type="checkbox"
          [id]="ui.id()"
          [checked]="checked()"
          (change)="checked.set(control.checked)"
          (focus)="ui.enter()"
          (blur)="ui.touch()"
          [disabled]="ui.disabled()"
          [required]="ui.required()"
          [attr.aria-invalid]="ui.invalid() ? 'true' : null"
          [attr.aria-describedby]="ui.describedBy()"
          class="peer size-5 cursor-pointer appearance-none rounded-md border-[1.5px] border-ink-500 bg-white transition-colors duration-150 hover:border-ink-700 checked:border-ink-900 checked:bg-ink-900 focus:outline-2 focus:outline-offset-2 focus:outline-focus aria-invalid:border-red-700 forced-colors:border-[CanvasText] forced-colors:bg-[Canvas] forced-color-adjust-none forced-colors:checked:border-[Highlight] forced-colors:checked:bg-[Highlight] forced-colors:focus:outline-[Highlight] forced-colors:aria-invalid:border-[3px] forced-colors:aria-invalid:border-[CanvasText] forced-colors:checked:aria-invalid:border-[CanvasText] forced-colors:disabled:border-[GrayText] disabled:cursor-not-allowed disabled:opacity-60"
        />
        <bn-icon
          name="check"
          [small]="true"
          class="pointer-events-none absolute scale-50 text-banana-100 opacity-0 transition duration-150 ease-spring peer-checked:scale-100 peer-checked:opacity-100 forced-colors:text-[HighlightText] forced-color-adjust-none"
        />
      </span>
      <span>{{ ui.label() }}</span>
    </label>
    <bn-field-message class="pl-8" [ui]="ui" />
  `,
})
export class CheckboxField implements FormCheckboxControl {
  readonly checked = model(false);
  protected readonly ui = new FieldUi();
  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }
}
