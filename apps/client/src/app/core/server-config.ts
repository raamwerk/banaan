import { Service, signal } from '@angular/core';

/** Server origin for the desktop/mobile shells (the web app always uses its own origin). */
@Service()
export class ServerConfig {
  readonly url = signal('');
}
