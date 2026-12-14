import { Component, input } from '@angular/core';
import { FieldUi } from './field-ui';
import { FieldMessage } from './field-message';

/** Label above, the control, extra projected content, then the hint and, below it, the error. */
@Component({
  selector: 'bn-field-frame',
  imports: [FieldMessage],
  host: { class: 'flex flex-col gap-1.5' },
  template: `
    @if (ui().label()) {
      <label [for]="ui().id()" class="text-sm font-semibold text-ink-700" [class.sr-only]="ui().hideLabel()"
        >{{ ui().label() }}
        @if (ui().optional()) {
          <span class="font-normal text-ink-500">(optional)</span>
        }
      </label>
    }
    <ng-content />
    <bn-field-message [ui]="ui()" />
  `,
})
export class FieldFrame {
  readonly ui = input.required<FieldUi>();
}
