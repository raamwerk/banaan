import { Component, input, output } from '@angular/core';
import { Icon } from '../icon';

/** Collapsible section for advanced things (native <details>). */
@Component({
  selector: 'bn-disclosure',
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
