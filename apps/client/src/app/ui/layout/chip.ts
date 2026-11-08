import { Component, input } from '@angular/core';

/** Pressable filter pill. */
@Component({
  selector: 'button[bnChip]',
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
