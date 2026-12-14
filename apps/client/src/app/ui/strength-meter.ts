import { Component, computed, input } from '@angular/core';

const COLORS = ['bg-red-500', 'bg-orange-500', 'bg-banana-500', 'bg-stem-500', 'bg-stem-600'];
const LABELS = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];

/** Five-segment password strength bar (score 0–4, or null when empty). */
@Component({
  selector: 'bn-strength-meter',
  host: { class: 'flex items-center gap-3' },
  template: `
    <div class="flex flex-1 gap-1" aria-hidden="true">
      @for (i of segments; track i) {
        <span class="h-1.5 flex-1 rounded-full transition-colors duration-300" [class]="score() !== null && i <= score()! ? color() : 'bg-ink-900/10'"></span>
      }
    </div>
    <span class="w-20 text-right text-xs font-medium text-ink-500">
      @if (label()) {
        <span class="sr-only">Password strength: </span>{{ label() }}
      }
    </span>
  `,
})
export class StrengthMeter {
  readonly score = input<number | null>(null);
  protected readonly segments = [0, 1, 2, 3, 4];
  protected readonly color = computed(() => COLORS[this.score() ?? 0]);
  protected readonly label = computed(() => (this.score() === null ? '' : LABELS[this.score()!]));
}
