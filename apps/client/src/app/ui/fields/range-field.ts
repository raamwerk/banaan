import { Component, ElementRef, computed, model, viewChild } from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { FieldUi } from './field-ui';
import { FieldFrame } from './field-frame';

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
        class="w-full cursor-pointer accent-ink-900 focus:outline-2 focus:outline-offset-2 focus:outline-focus forced-colors:focus:outline-[Highlight] disabled:cursor-not-allowed disabled:opacity-60"
        [id]="ui.id()"
        [attr.min]="lower()"
        [attr.max]="upper()"
        [value]="value()"
        (input)="value.set(control.valueAsNumber)"
        (focus)="ui.enter()"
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
