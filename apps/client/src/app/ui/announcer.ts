import { Component, Service, inject, signal } from '@angular/core';

export type Politeness = 'polite' | 'assertive';

/**
 * Screen-reader announcements that are not tied to an element appearing: a field's error when it
 * changes while the user types (polite), or when they leave the field or press Enter in it
 * (assertive). The two regions live in `bn-announcer`, always in the DOM, so every change is read.
 */
@Service()
export class Announcer {
  private readonly text = { polite: signal(''), assertive: signal('') };
  readonly polite = this.text.polite.asReadonly();
  readonly assertive = this.text.assertive.asReadonly();
  /** The last request, set at once (the regions update a moment later). */
  readonly last = signal<{ text: string; politeness: Politeness } | undefined>(undefined);
  private readonly timers: Record<Politeness, ReturnType<typeof setTimeout> | undefined> = { polite: undefined, assertive: undefined };

  say(text: string, politeness: Politeness): void {
    this.last.set({ text, politeness });
    const region = this.text[politeness];
    // Clear first, so the same text twice in a row (Enter pressed again) is read again. Polite
    // messages wait a little longer, so quick changes while typing collapse into one.
    region.set('');
    clearTimeout(this.timers[politeness]);
    this.timers[politeness] = setTimeout(
      () => {
        region.set(text);
        // Don't leave stale messages for someone browsing the page later.
        this.timers[politeness] = setTimeout(() => region.set(''), 5000);
      },
      politeness === 'polite' ? 450 : 50,
    );
  }
}

@Component({
  selector: 'bn-announcer',
  template: `
    <div class="sr-only" aria-live="polite" aria-atomic="true">{{ announcer.polite() }}</div>
    <div class="sr-only" aria-live="assertive" aria-atomic="true">{{ announcer.assertive() }}</div>
  `,
})
export class AnnouncerRegions {
  protected readonly announcer = inject(Announcer);
}
