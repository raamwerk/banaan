import { Component, input } from '@angular/core';
import { FieldUi } from './field-ui';

/**
 * The hint, and below it the error once there is one (screen readers hear it as `FieldUi`
 * describes). Ids match `FieldUi.describedBy`.
 */
@Component({
  selector: 'bn-field-message',
  host: { class: 'flex flex-col gap-1' },
  template: `
    @if (ui().shownHint()) {
      <p [id]="ui().hintId()" class="text-[0.8125rem] leading-snug text-ink-500">{{ ui().shownHint() }}</p>
    }
    @if (ui().error()) {
      <p [id]="ui().errorId()" class="animate-fade-in text-sm font-medium text-red-700">{{ ui().error() }}</p>
    }
  `,
})
export class FieldMessage {
  readonly ui = input.required<FieldUi>();
}
