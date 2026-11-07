import { type EnvironmentProviders, inject, makeEnvironmentProviders } from '@angular/core';
import { API } from '../app/core/api/api';
import { HttpApi } from '../app/core/api/http-api';
import { CRYPTO_ENGINE, workerEngine } from '../app/core/crypto/crypto-engine';
import { PlatformService } from '../app/core/platform.service';
import { ServerConfig } from '../app/core/server-config';
import { IndexedDbStore, LOCAL_STORE } from '../app/core/storage/local-store';
import { KDBX_PARSER, workerKdbxParser } from '../app/core/import/kdbx-import';
import { createCryptoWorker, createKdbxWorker } from './worker';

/**
 * Production backend: the real Banaan server. The web app talks to its own origin; the
 * desktop/mobile shells use the server URL the user entered (stored as a preference).
 * The `mock` build configuration replaces this file with backend.mock.ts.
 */

export function provideBackend(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: LOCAL_STORE, useFactory: () => new IndexedDbStore() },
    { provide: CRYPTO_ENGINE, useFactory: () => workerEngine(createCryptoWorker) },
    { provide: KDBX_PARSER, useValue: workerKdbxParser(createKdbxWorker) },
    {
      provide: API,
      useFactory: () => {
        const platform = inject(PlatformService);
        const server = inject(ServerConfig);
        return new HttpApi(() => (platform.needsServerUrl ? server.url() : ''));
      },
    },
  ]);
}
