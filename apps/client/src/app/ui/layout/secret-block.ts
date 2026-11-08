import { Component } from '@angular/core';

/** A secret shown once (recovery key, invite code): large, monospaced, selectable. */
@Component({
  selector: 'bn-secret-block',
  host: {
    class:
      'block rounded-2xl bg-ink-900 px-4 py-4 text-center font-mono text-[1.0625rem] leading-relaxed tracking-wider break-words text-banana-100 shadow-inner select-all',
  },
  template: `<ng-content />`,
})
export class SecretBlock {}
