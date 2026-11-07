import { ChangeDetectionStrategy, Component, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconButton } from './button';
import { Control } from './form';

/** Password field with reveal toggle. Never autocompletes into the browser's password store. */
@Component({
  selector: 'bn-password-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Control, IconButton],
  host: { class: 'relative block' },
  template: `
    <input
      bnInput
      class="pr-12"
      [mono]="revealed()"
      [id]="inputId()"
      [type]="revealed() ? 'text' : 'password'"
      [(ngModel)]="value"
      [ngModelOptions]="{ standalone: true }"
      [attr.autocomplete]="autocomplete()"
      [attr.aria-describedby]="describedBy() || null"
      [placeholder]="placeholder()"
      spellcheck="false"
      autocapitalize="off"
      [required]="required()"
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
export class PasswordInput {
  readonly value = model('');
  readonly inputId = input('password');
  readonly placeholder = input('');
  readonly autocomplete = input('off');
  readonly describedBy = input('');
  readonly required = input(true);
  protected readonly revealed = signal(false);
}
