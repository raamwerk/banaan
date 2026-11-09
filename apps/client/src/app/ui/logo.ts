import { Component } from '@angular/core';

/** Unique gradient/clip ids per instance, so several logos on one page never share definitions. */
let nextId = 0;

/** The Banaan mark: a whole banana, stem at the top end, dark tip at the other. */
@Component({
  selector: 'bn-logo',
  host: { class: 'block' },
  template: `
    <svg class="size-full" viewBox="0 0 96 96" role="img" aria-label="Banaan">
      <defs>
        <linearGradient [attr.id]="id + '-peel'" x1="0.2" y1="0" x2="0.9" y2="1">
          <stop offset="0" stop-color="#ffdb4d" />
          <stop offset="0.5" stop-color="#f5c21f" />
          <stop offset="1" stop-color="#dc9c05" />
        </linearGradient>
        <linearGradient [attr.id]="id + '-stem'" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#5a4612" />
          <stop offset="1" stop-color="#9a8a2a" />
        </linearGradient>
        <clipPath [attr.id]="id + '-body'"><path [attr.d]="body" /></clipPath>
      </defs>
      <!-- stem -->
      <path
        d="M64.5 21C64.3 15 65.6 10.6 68.6 8.2C69.8 7.3 72.6 7.6 73.4 8.9C74 9.9 73.6 11 72.9 12C71.2 14.6 71 17.6 71.6 21Z"
        [attr.fill]="'url(#' + id + '-stem)'"
      />
      <!-- peel -->
      <path [attr.d]="body" [attr.fill]="'url(#' + id + '-peel)'" />
      <g [attr.clip-path]="'url(#' + id + '-body)'">
        <!-- ridge, highlight and the dark tip, all kept inside the peel -->
        <path d="M68.5 22C79 46 64 75 25 82" fill="none" stroke="#c88a04" stroke-width="1.5" stroke-linecap="round" opacity="0.5" />
        <path d="M65.5 28C66.5 49 54 67 30 76" fill="none" stroke="#fff4b8" stroke-width="3" stroke-linecap="round" opacity="0.7" />
        <circle cx="19" cy="81" r="5" fill="#4a3210" />
      </g>
    </svg>
  `,
})
export class Logo {
  protected readonly id = `bn-logo-${nextId++}`;
  protected readonly body = 'M73 19C91 43 76 82 24 85C17.5 85.5 15 80.5 19.5 77.5C52 69 65 50 63 21C64.5 16.5 71 16 73 19Z';
}
