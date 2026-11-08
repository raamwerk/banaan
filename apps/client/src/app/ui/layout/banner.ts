import { Component, computed, input } from '@angular/core';
import { Icon, type IconName } from '../icon';

const TONES = {
  warn: 'bg-banana-100 text-banana-900 ring-banana-300',
  danger: 'bg-red-50 text-red-800 ring-red-200',
  info: 'bg-white text-ink-700 ring-ink-900/10',
} as const;

/** Inline notice. */
@Component({
  selector: 'bn-banner',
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
