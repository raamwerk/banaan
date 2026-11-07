import { EngineError } from './crypto-engine';
import { type CryptoEngine, isEngineMethod } from './engine-protocol';
import { VaultEngine } from './vault-engine';

/** Runs the engine in the calling thread (unit tests only: the app always uses the worker). */
export function inProcessEngine(): CryptoEngine {
  const engine = new VaultEngine();
  const ready = engine.init();
  return new Proxy({} as CryptoEngine, {
    get: (_t, method: string | symbol) =>
      // Not a thenable: awaiting the proxy must not call into the engine.
      !isEngineMethod(method) ? undefined : async (...args: unknown[]) => {
      await ready;
      const fn = (engine as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
      if (typeof fn !== 'function') throw new EngineError('UnknownMethod');
      try {
        return await fn.apply(engine, args);
      } catch (e) {
        throw new EngineError(e instanceof Error ? e.name : 'Error');
      }
    },
  });
}

