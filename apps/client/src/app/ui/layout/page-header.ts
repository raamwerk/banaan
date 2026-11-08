import { Component, input } from '@angular/core';

/**
 * Screen header: `[leading]` (back/close), a title, and `[actions]` on the right.
 */
@Component({
  selector: 'bn-page-header',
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
