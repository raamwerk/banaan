import { type EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { API } from '../app/core/api/api';
import { MockApi } from '../app/core/api/mock-api';
import { CRYPTO_ENGINE, workerEngine } from '../app/core/crypto/crypto-engine';
import { LOCAL_STORE, MemoryStore } from '../app/core/storage/local-store';
import { KDBX_PARSER, workerKdbxParser } from '../app/core/import/kdbx-import';
import { createCryptoWorker, createKdbxWorker } from './worker';

/**
 * Local-development backend (`pnpm dev:mock`): an in-browser mock server running the real
 * OPAQUE server code, and in-memory storage (a reload starts fresh). Never used in production
 * builds. Bootstrap token: see MOCK_BOOTSTRAP_TOKEN in mock-api.ts.
 */
export function provideBackend(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: LOCAL_STORE, useFactory: () => new MemoryStore() },
    { provide: CRYPTO_ENGINE, useFactory: () => workerEngine(createCryptoWorker) },
    { provide: KDBX_PARSER, useValue: workerKdbxParser(createKdbxWorker) },
    { provide: API, useFactory: () => new MockApi({ latencyMs: 250 }) },
  ]);
}
