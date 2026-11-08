import { Component, input } from '@angular/core';
import { Icon, type IconName } from '../icon';

/**
 * A row inside a flush card: optional icon, a label (small caps) or title, the projected value,
 * and `[actions]` on the right.
 */
@Component({
  selector: 'bn-row',
  imports: [Icon],
  host: { class: 'flex min-h-16 items-center gap-3 px-5 py-3' },
  template: `
    @if (icon(); as i) {
      <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-banana-100 text-banana-800"><bn-icon [name]="i" /></span>
    }
    <div class="min-w-0 flex-1">
      @if (label()) {
        <div class="text-xs font-semibold tracking-wide text-ink-500 uppercase">{{ label() }}</div>
      }
      <div class="text-[0.9375rem] wrap-break-word text-ink-900" [class.mt-0.5]="!!label()"><ng-content /></div>
    </div>
    <div class="-mr-2 flex shrink-0 items-center gap-0.5"><ng-content select="[actions]" /></div>
  `,
})
export class Row {
  readonly label = input('');
  readonly icon = input<IconName>();
}
