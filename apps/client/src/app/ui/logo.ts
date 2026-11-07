import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The Banaan mark: a banana, closed (peel) or peeled (fruit showing). */
@Component({
  selector: 'bn-logo',
  host: { class: 'block' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="size-full" viewBox="0 0 96 96" role="img" aria-label="Banaan">
      <defs>
        <linearGradient id="bn-peel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#f6cf3e" />
          <stop offset="0.6" stop-color="#e2ab12" />
          <stop offset="1" stop-color="#c58d00" />
        </linearGradient>
        <linearGradient id="bn-flesh" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fffbe8" />
          <stop offset="1" stop-color="#fbe9a8" />
        </linearGradient>
      </defs>
      <!-- stem -->
      <path d="M66 12c3-4 8-5 11-3l-3 9-6 1z" fill="#5b3a12" />
      @if (peeled()) {
        <!-- fruit -->
        <path d="M70 18c6 22 0 46-20 58-8 5-18 7-27 5 14-6 25-17 31-31 5-11 7-22 6-32z" fill="url(#bn-flesh)" stroke="#d9b54a" stroke-width="1.5" />
        <!-- open peel flaps -->
        <path d="M60 19c-14 6-26 2-34-6 6 12 18 18 33 17z" fill="url(#bn-peel)" />
        <path d="M74 20c10 8 13 20 10 32-3-10-9-18-17-23z" fill="url(#bn-peel)" />
        <path d="M66 22c-2 16-12 34-30 46 10-1 20-6 27-14 6-9 8-20 7-31z" fill="url(#bn-peel)" opacity="0.92" />
      } @else {
        <!-- whole banana -->
        <path d="M70 18c6 22 0 46-20 58-8 5-18 7-27 5-3-1-3-4 0-5 14-6 25-17 31-31 5-11 7-22 6-32z" fill="url(#bn-peel)" />
        <path d="M66 22c2 18-6 38-22 49" fill="none" stroke="#a97700" stroke-width="2" stroke-linecap="round" opacity="0.55" />
        <path d="M23 76c-2 1-2 4 0 5" fill="none" stroke="#5b3a12" stroke-width="4" stroke-linecap="round" />
      }
    </svg>
  `,
})
export class Logo {
  readonly peeled = input(false);
}
