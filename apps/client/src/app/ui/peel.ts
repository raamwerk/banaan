import { NgTemplateOutlet } from '@angular/common';
import { Component, input, linkedSignal } from '@angular/core';

/** Strips per half; must match `--n` in peel.css. */
const STRIPS = 16;

/**
 * Full-screen banana peel shown while locked (DESIGN.md "The peel"): two halves split by a seam
 * at 30° from vertical. When `open` becomes true the halves peel apart from the seam: each one
 * curls outward towards its own edge, showing its pale inside, and rolls off the screen, revealing
 * the light fruit (the app) beneath. Locking rolls them back.
 *
 * To bend like a real peel, each half is a chain of strips parallel to the seam: every strip is
 * hinged on the edge of its neighbour (nested elements, from the outer edge in towards the seam),
 * so small rotations add up to a curl. Styles: src/styles/peel.css.
 */
@Component({
  selector: 'bn-peel',
  imports: [NgTemplateOutlet],
  host: { 'aria-hidden': 'true' },
  template: `
    <ng-template #strip let-i>
      <div class="peel__strip" [style.--i]="i">
        <div class="peel__face"></div>
        <div class="peel__back"></div>
        @if (i < last) {
          <ng-container *ngTemplateOutlet="strip; context: { $implicit: i + 1 }" />
        }
      </div>
    </ng-template>
    <div class="peel" [class.peel--open]="open()" [class.peel--closing]="closing()">
      <div class="peel__frame">
        <div class="peel__half peel__half--left"><ng-container *ngTemplateOutlet="strip; context: { $implicit: 0 }" /></div>
        <div class="peel__half peel__half--right"><ng-container *ngTemplateOutlet="strip; context: { $implicit: 0 }" /></div>
      </div>
    </div>
  `,
})
export class Peel {
  readonly open = input(false);
  protected readonly last = STRIPS - 1;
  /** Closed after having been open: plays the peel backwards (but not on first render). */
  protected readonly closing = linkedSignal<boolean, boolean>({
    source: this.open,
    computation: (open, previous) => !open && (previous?.source === true || previous?.value === true),
  });
}
