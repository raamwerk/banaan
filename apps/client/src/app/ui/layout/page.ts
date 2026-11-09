import { Component } from '@angular/core';

/** Content column of a screen. Entering it is animated by the route transition (core/route-transitions.ts). */
@Component({
  selector: 'bn-page',
  host: { class: 'mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-5 pb-28 md:px-8 md:pt-8 md:pb-12' },
  template: `<ng-content />`,
})
export class Page {}
