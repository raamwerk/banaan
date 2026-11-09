import { Component, input } from '@angular/core';
import { Icon, type IconName } from '../icon';

/** Friendly placeholder: an icon that says what's (not) here, a title and a line of text. */
@Component({
  selector: 'bn-empty-state',
  imports: [Icon],
  host: { class: 'flex animate-fade-in flex-col items-center gap-3 px-6 py-16 text-center' },
  template: `
    <div class="grid size-24 place-items-center rounded-full bg-banana-100 text-banana-700">
      <bn-icon [name]="icon()" class="[&_svg]:size-10 [&_svg]:stroke-[1.75]" />
    </div>
    @if (heading()) {
      <h2 class="mt-2 font-display text-lg font-semibold text-ink-900">{{ heading() }}</h2>
    }
    <p class="max-w-xs text-sm/relaxed text-ink-500"><ng-content /></p>
    <ng-content select="[actions]" />
  `,
})
export class EmptyState {
  readonly icon = input.required<IconName>();
  readonly heading = input('');
}
