import { Component, input } from '@angular/core';

/** A captioned group of fields (e.g. the website rows). */
@Component({
  selector: 'bn-fieldset',
  template: `
    <fieldset class="flex min-w-0 flex-col gap-2">
      <legend class="mb-1.5 text-sm font-semibold text-ink-700">
        {{ legend() }}
        @if (optional()) {
          <span class="font-normal text-ink-500">(optional)</span>
        }
      </legend>
      <ng-content />
    </fieldset>
  `,
})
export class Fieldset {
  readonly legend = input.required<string>();
  /** Marks the whole group optional, like `optional()` does for a single field's label. */
  readonly optional = input(false);
}
