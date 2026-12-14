import { Component, ElementRef, model, viewChild } from '@angular/core';
import { type FormCheckboxControl } from '@angular/forms/signals';
import { FieldUi } from './field-ui';
import { FieldMessage } from './field-message';

/**
 * On/off switch backed by a real checkbox, label beside it, for a setting that applies at once. For
 * something the user confirms or picks that only counts on submit, use `bn-checkbox-field`.
 * Metadata: label, hint.
 */
@Component({
  selector: 'bn-switch-field',
  imports: [FieldMessage],
  host: { class: 'block' },
  template: `
    <label
      [for]="ui.id()"
      class="flex cursor-pointer items-start justify-between gap-4 py-1.5 text-[0.9375rem] leading-snug text-ink-800 has-disabled:cursor-not-allowed has-disabled:text-ink-500 forced-colors:has-disabled:text-[GrayText]"
    >
      <!-- The track (h-6) and the label's first line share a centre however the label wraps: the
           taller of the two sets the row and the other is padded or centred to match. -->
      <span class="pt-[max(0px,calc((--spacing(6)-1lh)/2))]">{{ ui.label() }}</span>
      <span class="grid h-lh min-h-6 shrink-0 place-items-center">
        <input
          #control
          type="checkbox"
          role="switch"
          [id]="ui.id()"
          [checked]="checked()"
          (change)="checked.set(control.checked)"
          (focus)="ui.enter()"
          (blur)="ui.touch()"
          [disabled]="ui.disabled()"
          [required]="ui.required()"
          [attr.aria-invalid]="ui.invalid() ? 'true' : null"
          [attr.aria-describedby]="ui.describedBy()"
          class="relative h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-ink-500 transition-colors duration-200 before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-white before:shadow-sm before:transition-transform before:duration-200 before:ease-spring checked:bg-stem-500 checked:before:translate-x-4 focus:outline-2 focus:outline-offset-2 focus:outline-focus forced-colors:focus:outline-[Highlight] forced-colors:border forced-colors:border-[CanvasText] forced-colors:bg-[Canvas] forced-color-adjust-none forced-colors:before:bg-[CanvasText] forced-colors:checked:bg-[Highlight] forced-colors:checked:before:bg-[HighlightText] forced-colors:disabled:border-[GrayText] forced-colors:disabled:before:bg-[GrayText] disabled:cursor-not-allowed disabled:opacity-60"
        />
      </span>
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
