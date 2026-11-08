import { Component } from '@angular/core';

/** Busy indicator; inherits the text colour. */
@Component({
  selector: 'bn-spinner',
  host: { class: 'inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent', 'aria-hidden': 'true' },
  template: ``,
})
export class Spinner {}
