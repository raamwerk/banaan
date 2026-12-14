import { Component, ElementRef, effect, model, viewChild } from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { ACCEPT } from './field-metadata';
import { FieldUi } from './field-ui';
import { FieldFrame } from './field-frame';
import { Control } from './control';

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
        (change)="value.set(control.files?.[0] ?? null); ui.touch()"
        (focus)="ui.enter()"
        (blur)="ui.exit()"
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
