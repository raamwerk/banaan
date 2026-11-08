import { Component, input } from '@angular/core';
import { Logo } from '../logo';

/** Friendly placeholder: a peeled banana, a title and a line of text. */
@Component({
  selector: 'bn-empty-state',
  imports: [Logo],
  host: { class: 'flex animate-fade-in flex-col items-center gap-3 px-6 py-16 text-center' },
  template: `
    <div class="grid size-24 place-items-center rounded-full bg-banana-100"><bn-logo [peeled]="true" class="size-14" /></div>
    @if (heading()) {
      <h2 class="mt-2 text-lg font-semibold text-ink-900">{{ heading() }}</h2>
    }
    <p class="max-w-xs text-sm leading-relaxed text-ink-500"><ng-content /></p>
    <ng-content select="[actions]" />
  `,
})
export class EmptyState {
  readonly heading = input('');
}
