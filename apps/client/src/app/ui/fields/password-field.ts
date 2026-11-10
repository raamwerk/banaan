import { Component, ElementRef, effect, model, signal, viewChild } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { IconButton } from '../button';
import { Control } from './control';
import { FieldFrame } from './field-frame';
import { FieldUi } from './field-ui';

/**
 * Password with a reveal toggle. Metadata: label, hideLabel, hint, placeholder, autocomplete
 * (default `off`; Chromium may still offer its password manager on password inputs, SECURITY.md §7).
 * Projects `[bnFieldAction]` beside the control and other content below it (e.g. a strength meter).
 */
@Component({
  selector: 'bn-password-field',
  imports: [Control, FieldFrame, IconButton],
  host: { class: 'block' },
  template: `
    <bn-field-frame [ui]="ui">
      <div class="flex items-center gap-2">
        <div class="relative min-w-0 flex-1">
          <input
            #control
            bnControl
            class="pr-12"
            [mono]="revealed()"
            [id]="ui.id()"
            [type]="revealed() ? 'text' : 'password'"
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
          />
          <button
            bnIconButton
            type="button"
            class="absolute top-1/2 right-1 -translate-y-1/2"
            [icon]="revealed() ? 'eye-off' : 'eye'"
            (click)="revealed.set(!revealed())"
            [attr.aria-label]="revealed() ? 'Hide' : 'Show'"
          ></button>
        </div>
        <ng-content select="[bnFieldAction]" />
      </div>
      <ng-content />
    </bn-field-frame>
  `,
})
export class PasswordField implements FormValueControl<string> {
  readonly value = model('');
  protected readonly ui = new FieldUi();
  protected readonly revealed = signal(false);
  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');

  constructor() {
    // Hide again once the field is cleared (e.g. the auth screen changing mode).
    effect(() => {
      if (!this.value()) this.revealed.set(false);
    });
  }

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }
}
