/// <reference lib="webworker" />
import { ENGINE_METHODS, type EngineRequest, type EngineResponse } from './engine-protocol';
import { VaultEngine } from './vault-engine';

/**
 * Dedicated crypto worker: holds all key material and runs Argon2id off the UI thread
 * (SECURITY.md §4.6, §7). Only whitelisted methods are callable; errors cross the boundary as
 * their class name only.
 */
const engine = new VaultEngine();
const ready = engine.init();

const ALLOWED = new Set<string>(ENGINE_METHODS);

addEventListener('message', async (ev: MessageEvent<EngineRequest>) => {
  const { id, method, args } = ev.data;
  let response: EngineResponse;
  try {
    await ready;
    if (!ALLOWED.has(method)) throw new Error('UnknownMethod');
    const fn = (engine as unknown as Record<string, (...a: unknown[]) => unknown>)[method]!;
    response = { id, ok: true, value: await fn.apply(engine, args) };
  } catch (e) {
    response = { id, ok: false, error: e instanceof Error ? e.name : 'Error' };
  }
  postMessage(response);
});
