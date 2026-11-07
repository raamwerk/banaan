import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API } from './core/api/api';
import { MOCK_BOOTSTRAP_TOKEN, MockApi } from './core/api/mock-api';
import { CRYPTO_ENGINE } from './core/crypto/crypto-engine';
import { KDBX_PARSER } from './core/import/kdbx-import';
import { inProcessEngine } from './core/crypto/in-process-engine';
import { SessionService } from './core/session.service';
import { LOCAL_STORE, MemoryStore } from './core/storage/local-store';

/** Test wiring: real crypto engine (in-process), mock server, in-memory storage. */
export function configureBanaanTest(shared?: { api?: MockApi; store?: MemoryStore }) {
  const api = shared?.api ?? new MockApi();
  const store = shared?.store ?? new MemoryStore();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: API, useValue: api },
      { provide: LOCAL_STORE, useValue: store },
      { provide: CRYPTO_ENGINE, useFactory: inProcessEngine },
      {
        provide: KDBX_PARSER,
        useValue: async (file: File, password: string) => {
          const { importKdbx } = await import('@banaan/importers');
          return importKdbx(await file.arrayBuffer(), password);
        },
      },
    ],
  });
  return { api, store };
}

export const ADMIN = { username: 'admin', password: 'ripe yellow banana peel orchard' };

export async function bootstrapAdmin(session: SessionService): Promise<void> {
  await session.boot();
  await session.register(ADMIN.username, ADMIN.password, { kind: 'bootstrap', token: MOCK_BOOTSTRAP_TOKEN });
}
