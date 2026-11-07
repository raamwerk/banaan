import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon, type IconName } from './icon';

const STYLES = {
  side: 'flex h-10 items-center gap-3 rounded-xl px-3 text-[0.9375rem] font-medium text-ink-600 transition duration-150 hover:bg-ink-900/5 hover:text-ink-900 aria-[current=page]:bg-white aria-[current=page]:text-ink-900 aria-[current=page]:shadow-sm aria-[current=page]:ring-1 aria-[current=page]:ring-ink-900/[0.07]',
  bottom:
    'flex flex-col items-center justify-center gap-1 py-2 text-[0.6875rem] font-semibold text-ink-500 transition duration-150 aria-[current=page]:text-ink-900 [&[aria-current=page]_bn-icon]:bg-banana-300',
} as const;

/**
 * Main navigation entry. Use with routerLink and set `aria-current="page"` on the active entry;
 * the active look keys off aria-current.
 */
@Component({
  selector: 'a[bnNavLink]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class]': 'classes()' },
  template: `
    <bn-icon [name]="icon()" [class]="variant() === 'bottom' ? 'rounded-full px-4 py-1 transition-colors duration-200' : ''" />
    <span><ng-content /></span>
  `,
})
export class NavLink {
  readonly icon = input.required<IconName>();
  readonly variant = input<keyof typeof STYLES>('side');
  protected readonly classes = computed(() => STYLES[this.variant()]);
}
