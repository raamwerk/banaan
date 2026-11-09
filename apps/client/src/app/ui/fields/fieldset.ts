import { Component, input } from '@angular/core';

/** A captioned group of fields (e.g. the website rows). */
@Component({
  selector: 'bn-fieldset',
  template: `
    <fieldset class="flex min-w-0 flex-col gap-2">
      <legend class="mb-1.5 text-sm font-semibold text-ink-700">{{ legend() }}</legend>
      <ng-content />
    </fieldset>
  `,
})
export class Fieldset {
  readonly legend = input.required<string>();
}
