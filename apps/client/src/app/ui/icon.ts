import { Component, computed, input } from '@angular/core';

/** Hand-drawn 24×24 stroke icons (no icon fonts / third-party requests). */
const PATHS = {
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-4-4'],
  plus: ['M12 5v14', 'M5 12h14'],
  copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  'eye-off': [
    'M3 3l18 18',
    'M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1',
    'M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6',
    'M9.9 9.9a3 3 0 0 0 4.2 4.2',
  ],
  lock: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  key: ['M10.8 10.8a4.5 4.5 0 1 1 .9-.9', 'M11.4 11.4L20.5 20.5', 'M20.5 20.5l1.8-1.8', 'M18 18l1.6-1.6'],
  note: ['M6 3h9l4 4v14H6z', 'M14 3v5h5', 'M9 13h7', 'M9 17h5'],
  // A rounded die showing five, tilted 12° for a rolled, playful look. Pips are small circles that
  // the 2px stroke fills in.
  dice: [
    'M6.53 5.5L14.35 3.83A3.5 3.5 0 0 1 18.5 6.53L20.17 14.35A3.5 3.5 0 0 1 17.47 18.5L9.65 20.17A3.5 3.5 0 0 1 5.5 17.47L3.83 9.65A3.5 3.5 0 0 1 6.53 5.5z',
    'M7.6 9.5a.55 .55 0 1 0 1.1 0a.55 .55 0 1 0-1.1 0',
    'M13.95 8.15a.55 .55 0 1 0 1.1 0a.55 .55 0 1 0-1.1 0',
    'M11.45 12a.55 .55 0 1 0 1.1 0a.55 .55 0 1 0-1.1 0',
    'M8.95 15.85a.55 .55 0 1 0 1.1 0a.55 .55 0 1 0-1.1 0',
    'M15.3 14.5a.55 .55 0 1 0 1.1 0a.55 .55 0 1 0-1.1 0',
  ],
  settings: [
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  ],
  back: ['M15 18l-6-6 6-6'],
  chevron: ['M9 6l6 6-6 6'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13 7l4 4'],
  trash: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
  star: ['M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z'],
  link: [
    'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1',
    'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  ],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v6H4V6h6'],
  refresh: ['M20 11a8 8 0 0 0-14.9-3', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.9 3', 'M20 20v-4h-4'],
  upload: ['M12 16V4', 'M7 9l5-5 5 5', 'M4 20h16'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21a8 8 0 0 1 16 0'],
  shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  filter: ['M4 6h16', 'M7 12h10', 'M10 18h4'],
  check: ['M5 12l5 5 9-10'],
  alert: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17h.01'],
  cloud: ['M7 18a5 5 0 0 1-.6-10 6 6 0 0 1 11.3 1.6A4 4 0 0 1 17 18z'],
  'cloud-off': [
    'M3 3l18 18',
    'M7 18a5 5 0 0 1-1.6-9.7',
    'M10 6.3A6 6 0 0 1 17.7 9.6 4 4 0 0 1 20 16.5',
  ],
  logout: ['M15 4h4v16h-4', 'M10 16l-4-4 4-4', 'M6 12h10'],
  print: ['M7 9V3h10v6', 'M7 17H5v-6h14v6h-2', 'M7 14h10v7H7z'],
  device: ['M4 5h16v11H4z', 'M9 20h6', 'M12 16v4'],
  invite: ['M16 19a4 4 0 0 0-8 0', 'M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19 8v6', 'M16 11h6'],
} as const;

export type IconName = keyof typeof PATHS;

@Component({
  selector: 'bn-icon',
  host: { class: 'inline-flex shrink-0' },
  template: `
    <svg
      [class]="(small() ? 'size-4' : 'size-5') + (filled() ? ' fill-current' : ' fill-none')"
      viewBox="0 0 24 24"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      @for (d of paths(); track $index) {
        <path [attr.d]="d" />
      }
    </svg>
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly small = input(false);
  /** Fills the shape (e.g. a set favourite star). */
  readonly filled = input(false);
  protected readonly paths = computed(() => PATHS[this.name()]);
}
