import { Component, ElementRef, model, viewChild } from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { OPTIONS } from './field-metadata';
import { FieldUi } from './field-ui';
import { FieldFrame } from './field-frame';
import { Control } from './control';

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
        (focus)="ui.enter()"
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
