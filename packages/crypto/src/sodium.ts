import sodiumModule from 'libsodium-wrappers-sumo';

export type Sodium = typeof sodiumModule;

let readyPromise: Promise<Sodium> | undefined;
let isReady = false;

/** Resolves libsodium once its WASM is initialised. Safe to call repeatedly. */
export function sodiumReady(): Promise<Sodium> {
  readyPromise ??= sodiumModule.ready.then(() => {
    isReady = true;
    return sodiumModule;
  });
  return readyPromise;
}

/**
 * Synchronous accessor for code paths that are only reachable after `sodiumReady()`
 * resolved (all public async entry points await it first). Throws if it has not resolved yet.
 */
export function sodium(): Sodium {
  if (!isReady) throw new Error('libsodium not initialised; await sodiumReady() first');
  return sodiumModule;
}
