import { Component, booleanAttribute, computed, input } from '@angular/core';

/** A white surface. `flush` drops the padding (for lists of rows), `heading` adds a title. */
@Component({
  selector: 'bn-card',
  host: { '[class]': 'classes()' },
  template: `
    @if (heading()) {
      <div class="flex flex-col gap-1">
        <h2 class="text-base font-semibold text-ink-900">{{ heading() }}</h2>
        @if (description()) {
          <p class="text-sm leading-relaxed text-ink-500">{{ description() }}</p>
        }
      </div>
    }
    <ng-content />
  `,
})
export class Card {
  readonly heading = input('');
  readonly description = input('');
  readonly flush = input(false, { transform: booleanAttribute });
  protected readonly classes = computed(
    () =>
      'flex flex-col rounded-2xl bg-white shadow-sm shadow-ink-900/5 ring-1 ring-ink-900/[0.07] ' +
      (this.flush() ? 'divide-y divide-ink-900/6 overflow-hidden' : 'gap-5 p-5'),
  );
}
