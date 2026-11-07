import type { VaultEngine } from './vault-engine';

/**
 * Message protocol between the UI thread and the crypto worker. Dependency-free on purpose: it is
 * imported by the worker bundle, which must not pull in Angular.
 */
type Methods<T> = { [K in keyof T as T[K] extends (...a: never[]) => unknown ? K : never]: T[K] };

/** Async view of VaultEngine; implemented in a Web Worker in the app and in-process in tests. */
export type CryptoEngine = {
  [K in keyof Methods<VaultEngine>]: VaultEngine[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never;
};

export type EngineMethod = keyof CryptoEngine;

export interface EngineRequest {
  id: number;
  method: EngineMethod;
  args: unknown[];
}

export type EngineResponse = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string };

/** The only engine methods callable from the UI thread (also the worker's allowlist). */
export const ENGINE_METHODS: readonly EngineMethod[] = [
  'isUnlocked',
  'registerStart',
  'registerFinish',
  'loginStart',
  'loginFinish',
  'loginComplete',
  'unlockLocal',
  'recoveryStart',
  'recoveryFinish',
  'openVaults',
  'decryptItems',
  'encryptItem',
  'encryptItems',
  'sealRefresh',
  'openRefresh',
  'generatePassword',
  'lock',
];

const METHOD_SET = new Set<string>(ENGINE_METHODS);

/** Proxies expose only engine methods (Angular DI probes e.g. `ngOnDestroy`, promises probe `then`). */
export const isEngineMethod = (m: string | symbol): m is EngineMethod => typeof m === 'string' && METHOD_SET.has(m);
