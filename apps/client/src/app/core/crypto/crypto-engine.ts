import { InjectionToken } from '@angular/core';
import { type CryptoEngine, type EngineRequest, type EngineResponse, isEngineMethod } from './engine-protocol';

export type { CryptoEngine, EngineMethod } from './engine-protocol';

/** Error names that may cross the worker boundary (messages never do: they could contain data). */
export class EngineError extends Error {
  constructor(public readonly kind: string) {
    super(kind);
    this.name = 'EngineError';
  }
}

export const CRYPTO_ENGINE = new InjectionToken<CryptoEngine>('CRYPTO_ENGINE');

/** A lock that the worker does not acknowledge within this time kills the worker (audit M1). */
const LOCK_TIMEOUT_MS = 2_000;

/**
 * Talks to the dedicated crypto worker. Self-healing: if the worker errors, or does not answer a
 * `lock` in time (e.g. stuck in a long computation), it is terminated — which is a guaranteed wipe
 * of every key it held — and a fresh worker is started. Pending calls are rejected.
 */
export function workerEngine(create: () => Worker): CryptoEngine {
  let nextId = 1;
  let worker: Worker;
  const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();

  const spawn = () => {
    worker = create();
    worker.addEventListener('message', (ev: MessageEvent<EngineResponse>) => {
      const w = waiting.get(ev.data.id);
      if (!w) return;
      waiting.delete(ev.data.id);
      if (ev.data.ok) w.resolve(ev.data.value);
      else w.reject(new EngineError(ev.data.error));
    });
    worker.addEventListener('error', () => restart('WorkerError'));
    worker.addEventListener('messageerror', () => restart('WorkerError'));
  };

  const restart = (reason: string) => {
    worker.terminate();
    for (const w of waiting.values()) w.reject(new EngineError(reason));
    waiting.clear();
    spawn();
  };

  const call = (method: EngineRequest['method'], args: unknown[]) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, method, args } satisfies EngineRequest);
    });

  spawn();

  return new Proxy({} as CryptoEngine, {
    get: (_t, method: string | symbol) => {
      if (!isEngineMethod(method)) return undefined;
      if (method === 'lock') {
        return async () => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const timeout = new Promise<'timeout'>((r) => (timer = setTimeout(() => r('timeout'), LOCK_TIMEOUT_MS)));
          const result = await Promise.race([call('lock', []).catch(() => 'failed'), timeout]);
          clearTimeout(timer);
          if (result === 'timeout' || result === 'failed') restart('Locked');
        };
      }
      return (...args: unknown[]) => call(method, args);
    },
  });
}
