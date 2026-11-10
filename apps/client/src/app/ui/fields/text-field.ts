import { Component, ElementRef, contentChild, model, viewChild } from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { Icon } from '../icon';
import { ICON, INPUT_MODE, INPUT_TYPE } from './field-metadata';
import { FieldUi } from './field-ui';
import { FieldFrame } from './field-frame';
import { FieldSuffix } from './field-slots';
import { Control } from './control';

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
            (focus)="ui.enter()"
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
