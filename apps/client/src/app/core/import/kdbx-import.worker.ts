/// <reference lib="webworker" />
import { importKdbx, KdbxImportError } from '@banaan/importers';

/**
 * Short-lived, key-less worker that parses an untrusted KeePass file (SECURITY.md §7). It never
 * sees Banaan keys; the UI terminates it after one import or on timeout, so a malicious file
 * (huge KDF, decompression bomb, parser bug) can at worst hang or crash this worker.
 */
addEventListener('message', async (ev: MessageEvent<{ file: ArrayBuffer; password: string; keyFile?: ArrayBuffer }>) => {
  try {
    const { items, skipped } = await importKdbx(ev.data.file, ev.data.password, ev.data.keyFile);
    postMessage({ ok: true, items, skipped });
  } catch (e) {
    postMessage({ ok: false, kind: e instanceof KdbxImportError ? e.kind : 'invalid-file' });
  }
});
