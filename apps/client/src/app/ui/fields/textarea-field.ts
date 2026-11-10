import { Component, ElementRef, input, model, viewChild } from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { FieldUi } from './field-ui';
import { FieldFrame } from './field-frame';
import { Control } from './control';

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
        (focus)="ui.enter()"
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
