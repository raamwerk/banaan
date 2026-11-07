import { ChangeDetectionStrategy, Component, booleanAttribute, computed, input, output } from '@angular/core';
import { Icon, type IconName } from './icon';
import { Logo } from './logo';

/** Content column of a screen, with an entrance animation. */
@Component({
  selector: 'bn-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mx-auto flex w-full max-w-2xl animate-rise flex-col gap-5 px-4 pt-5 pb-28 md:px-8 md:pt-8 md:pb-12' },
  template: `<ng-content />`,
})
export class Page {}

/**
 * Screen header: `[leading]` (back/close), a title, and `[actions]` on the right.
 */
@Component({
  selector: 'bn-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex min-h-11 items-center gap-2' },
  template: `
    <ng-content select="[leading]" />
    @if (heading()) {
      <h1 class="min-w-0 flex-1 truncate text-2xl font-bold tracking-tight text-ink-900">{{ heading() }}</h1>
    } @else {
      <span class="flex-1"></span>
    }
    <ng-content select="[actions]" />
  `,
})
export class PageHeader {
  readonly heading = input('');
}

/** A white surface. `flush` drops the padding (for lists of rows), `heading` adds a title. */
@Component({
  selector: 'bn-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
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
      (this.flush() ? 'divide-y divide-ink-900/[0.06] overflow-hidden' : 'gap-5 p-5'),
  );
}

/**
 * A row inside a flush card: optional icon, a label (small caps) or title, the projected value,
 * and `[actions]` on the right.
 */
@Component({
  selector: 'bn-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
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
      <div class="text-[0.9375rem] break-words text-ink-900" [class.mt-0.5]="!!label()"><ng-content /></div>
    </div>
    <div class="-mr-2 flex shrink-0 items-center gap-0.5"><ng-content select="[actions]" /></div>
  `,
})
export class Row {
  readonly label = input('');
  readonly icon = input<IconName>();
}

/** Collapsible section for advanced things (native <details>). */
@Component({
  selector: 'bn-disclosure',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { class: 'block' },
  template: `
    <details class="group" [open]="open()" (toggle)="onToggle($event)">
      <summary
        class="flex cursor-pointer list-none items-center gap-2 rounded-lg py-2 text-sm font-semibold text-ink-600 select-none hover:text-ink-900 [&::-webkit-details-marker]:hidden"
      >
        <bn-icon name="chevron" [small]="true" class="transition-transform duration-200 group-open:rotate-90" />
        {{ summary() }}
      </summary>
      <div class="flex animate-rise flex-col gap-4 pt-3"><ng-content /></div>
    </details>
  `,
})
export class Disclosure {
  readonly summary = input.required<string>();
  readonly open = input(false);
  readonly toggled = output<boolean>();

  protected onToggle(e: Event): void {
    this.toggled.emit((e.target as HTMLDetailsElement).open);
  }
}

/** Friendly placeholder: a peeled banana, a title and a line of text. */
@Component({
  selector: 'bn-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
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

const TONES = {
  warn: 'bg-banana-100 text-banana-900 ring-banana-300',
  danger: 'bg-red-50 text-red-800 ring-red-200',
  info: 'bg-white text-ink-700 ring-ink-900/10',
} as const;

/** Inline notice. */
@Component({
  selector: 'bn-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class]': 'classes()' },
  template: `
    @if (icon(); as i) {
      <bn-icon [name]="i" class="mt-0.5" />
    }
    <div class="min-w-0 flex-1"><ng-content /></div>
  `,
})
export class Banner {
  readonly tone = input<keyof typeof TONES>('warn');
  readonly icon = input<IconName>();
  protected readonly classes = computed(() => `flex animate-fade-in items-start gap-3 rounded-2xl px-4 py-3 text-sm leading-relaxed ring-1 ${TONES[this.tone()]}`);
}

/** A secret shown once (recovery key, invite code): large, monospaced, selectable. */
@Component({
  selector: 'bn-secret-block',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class:
      'block rounded-2xl bg-ink-900 px-4 py-4 text-center font-mono text-[1.0625rem] leading-relaxed tracking-wider break-words text-banana-100 shadow-inner select-all',
  },
  template: `<ng-content />`,
})
export class SecretBlock {}

/** Busy indicator; inherits the text colour. */
@Component({
  selector: 'bn-spinner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent', 'aria-hidden': 'true' },
  template: ``,
})
export class Spinner {}

/** Letter tile for an item: banana for logins, green for notes. */
@Component({
  selector: 'bn-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'classes()', 'aria-hidden': 'true' },
  template: `{{ letter() }}`,
})
export class Avatar {
  readonly name = input('');
  readonly kind = input<'login' | 'note'>('login');
  readonly large = input(false, { transform: booleanAttribute });
  protected readonly letter = computed(() => ([...this.name().trim()][0] ?? '•').toUpperCase());
  protected readonly classes = computed(
    () =>
      'grid shrink-0 place-items-center font-bold ' +
      (this.large() ? 'size-14 rounded-2xl text-2xl ' : 'size-10 rounded-xl text-base ') +
      (this.kind() === 'note' ? 'bg-stem-100 text-stem-600' : 'bg-banana-200 text-banana-900'),
  );
}

/** Pressable filter pill. */
@Component({
  selector: 'button[bnChip]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.aria-pressed]': 'pressed()',
    class:
      'h-8 cursor-pointer rounded-full bg-white px-3.5 text-sm font-medium text-ink-700 ring-1 ring-ink-900/10 transition duration-150 hover:ring-ink-900/20 aria-pressed:bg-ink-900 aria-pressed:text-banana-100 aria-pressed:ring-ink-900',
  },
  template: `<ng-content />`,
})
export class Chip {
  readonly pressed = input(false);
}
