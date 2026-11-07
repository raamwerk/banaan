import { Injectable, signal } from '@angular/core';

/** Server origin for the desktop/mobile shells (the web app always uses its own origin). */
@Injectable({ providedIn: 'root' })
export class ServerConfig {
  readonly url = signal('');
}
