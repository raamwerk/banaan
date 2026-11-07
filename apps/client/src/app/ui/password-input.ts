import { ChangeDetectionStrategy, Component, ElementRef, input, model, output, signal, viewChild } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { IconButton } from './button';
import { Control } from './form';

/**
 * Password field with reveal toggle, bound with `[formField]` (signal forms custom control).
 * Never autocompletes into the browser's password store unless `autocomplete` says so.
 */
@Component({
  selector: 'bn-password-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Control, IconButton],
  host: { class: 'relative block' },
  template: `
    <input
      #field
      bnInput
      class="pr-12"
      [mono]="revealed()"
      [id]="inputId()"
      [type]="revealed() ? 'text' : 'password'"
      [value]="value()"
      (input)="value.set(field.value)"
      (blur)="touch.emit()"
      [disabled]="disabled()"
      [required]="required()"
      [attr.aria-invalid]="invalid() && touched() ? 'true' : null"
      [attr.autocomplete]="autocomplete()"
      [attr.aria-describedby]="describedBy() || null"
      [placeholder]="placeholder()"
      spellcheck="false"
      autocapitalize="off"
    />
    <button
      bnIconButton
      type="button"
      class="absolute top-1/2 right-1 -translate-y-1/2"
      [icon]="revealed() ? 'eye-off' : 'eye'"
      (click)="revealed.set(!revealed())"
      [attr.aria-label]="revealed() ? 'Hide' : 'Show'"
    ></button>
  `,
})
export class PasswordInput implements FormValueControl<string> {
  // FormValueControl: kept in sync by the [formField] directive.
  readonly value = model('');
  readonly disabled = input(false);
  readonly required = input(false);
  readonly invalid = input(false);
  readonly touched = input(false);
  readonly touch = output<void>();

  readonly inputId = input('password');
  readonly placeholder = input('');
  readonly autocomplete = input('off');
  readonly describedBy = input('');
  protected readonly revealed = signal(false);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  focus(options?: FocusOptions): void {
    this.field().nativeElement.focus(options);
  }
}
