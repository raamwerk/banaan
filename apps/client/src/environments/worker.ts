/**
 * Creates the dedicated crypto worker. The `new Worker(new URL(...))` form is what Angular's
 * build recognises and bundles. Under Trusted Types the URL passes through the narrow
 * `default` policy installed in main.ts (same-origin worker scripts only).
 */
export function createKdbxWorker(): Worker {
  return new Worker(new URL('../app/core/import/kdbx-import.worker', import.meta.url), { type: 'module', name: 'banaan-kdbx' });
}

export function createCryptoWorker(): Worker {
  return new Worker(new URL('../app/core/crypto/crypto.worker', import.meta.url), { type: 'module', name: 'banaan-crypto' });
}
