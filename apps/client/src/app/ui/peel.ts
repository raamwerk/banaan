import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Full-screen banana peel shown while locked (DESIGN.md "The peel"). When `open` becomes
 * true the four strips fold outward and down, revealing the light fruit (the app) beneath.
 */
@Component({
  selector: 'bn-peel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <div class="peel" [class.peel--open]="open()">
      @for (s of strips; track s) {
        <div class="peel__strip">
          <div class="peel__face"></div>
          <div class="peel__back"></div>
        </div>
      }
      <div class="peel__stem"></div>
    </div>
  `,
})
export class Peel {
  readonly open = input(false);
  protected readonly strips = [0, 1, 2, 3];
  protected readonly state = computed(() => (this.open() ? 'open' : 'closed'));
}
