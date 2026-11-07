import { ChangeDetectionStrategy, Component, booleanAttribute, computed, input } from '@angular/core';
import { Icon, type IconName } from './icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BASE =
  'inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition duration-150 ease-smooth active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-ink-900 text-banana-100 shadow-md shadow-ink-900/15 hover:bg-ink-800',
  secondary: 'bg-white text-ink-800 shadow-sm ring-1 ring-ink-900/10 hover:bg-ink-50 hover:ring-ink-900/15',
  ghost: 'text-ink-700 hover:bg-ink-900/5 hover:text-ink-900',
  danger: 'bg-red-700 text-white shadow-md shadow-red-900/20 hover:bg-red-800',
};

const SIZES = { md: 'h-11 px-5 text-[0.9375rem]', sm: 'h-9 px-4 text-sm' } as const;

/**
 * Text button. Applied to a native <button> or <a> so semantics (type, disabled, routerLink)
 * stay native: `<button bnButton variant="secondary" icon="copy">Copy</button>`.
 */
@Component({
  selector: 'button[bnButton], a[bnButton]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class]': 'classes()' },
  template: `
    @if (icon(); as i) {
      <bn-icon [name]="i" [small]="size() === 'sm'" />
    }
    <ng-content />
  `,
})
export class Button {
  readonly variant = input<ButtonVariant>('primary');
  readonly size = input<keyof typeof SIZES>('md');
  readonly icon = input<IconName>();
  readonly block = input(false, { transform: booleanAttribute });
  protected readonly classes = computed(() =>
    [BASE, VARIANTS[this.variant()], SIZES[this.size()], this.block() ? 'w-full' : ''].join(' '),
  );
}

const ICON_BASE =
  'inline-grid shrink-0 cursor-pointer place-items-center rounded-full transition duration-150 ease-smooth active:scale-90 disabled:pointer-events-none disabled:opacity-35';
const ICON_VARIANTS = {
  plain: 'text-ink-600 hover:bg-ink-900/[0.06] hover:text-ink-900 aria-pressed:text-banana-600',
  tinted: 'bg-banana-200 text-banana-900 hover:bg-banana-300',
  /** On dark (ink) surfaces. */
  inverse: 'text-banana-200 hover:bg-white/10 hover:text-banana-50',
} as const;
const ICON_SIZES = { md: 'size-10', lg: 'size-11', sm: 'size-8' } as const;

/**
 * Round icon-only button. Always give it an aria-label:
 * `<button bnIconButton icon="copy" aria-label="Copy password"></button>`.
 */
@Component({
  selector: 'button[bnIconButton], a[bnIconButton]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class]': 'classes()' },
  template: `<bn-icon [name]="icon()" [filled]="filled()" [small]="size() === 'sm'" />`,
})
export class IconButton {
  readonly icon = input.required<IconName>();
  readonly filled = input(false);
  readonly variant = input<keyof typeof ICON_VARIANTS>('plain');
  readonly size = input<keyof typeof ICON_SIZES>('md');
  protected readonly classes = computed(() => [ICON_BASE, ICON_VARIANTS[this.variant()], ICON_SIZES[this.size()]].join(' '));
}
