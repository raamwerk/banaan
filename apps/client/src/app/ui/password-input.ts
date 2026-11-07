import { ChangeDetectionStrategy, Component, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Icon } from './icon';

/** Password field with reveal toggle. Never autocompletes into the browser's password store. */
@Component({
  selector: 'bn-password-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Icon],
  template: `
    <div class="input-wrap">
      <input
        [id]="inputId()"
        [type]="revealed() ? 'text' : 'password'"
        [(ngModel)]="value"
        [ngModelOptions]="{ standalone: true }"
        [attr.autocomplete]="autocomplete()"
        [attr.aria-describedby]="describedBy() || null"
        [placeholder]="placeholder()"
        [class.mono]="revealed()"
        spellcheck="false"
        autocapitalize="off"
        [required]="required()"
      />
      <button type="button" class="btn btn--icon" (click)="revealed.set(!revealed())" [attr.aria-label]="revealed() ? 'Hide' : 'Show'">
        <bn-icon [name]="revealed() ? 'eye-off' : 'eye'" />
      </button>
    </div>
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
