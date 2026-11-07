import { InjectionToken } from '@angular/core';

export type KdbxErrorKind = 'too-large' | 'invalid-credentials' | 'invalid-file' | 'unsupported' | 'timeout';

export class KdbxError extends Error {
  constructor(public readonly kind: KdbxErrorKind) {
    super(kind);
    this.name = 'KdbxError';
  }
}

export interface KdbxParsed {
  items: unknown[];
  skipped: number;
}

/** Parses a KeePass file in an isolated, terminable worker (see kdbx-import.worker.ts). */
export type KdbxParser = (file: File, password: string, keyFile?: File) => Promise<KdbxParsed>;

export const KDBX_PARSER = new InjectionToken<KdbxParser>('KDBX_PARSER');

/** Same limit as the importer; checked before the file is even read into memory. */
export const MAX_KDBX_BYTES = 64 * 1024 * 1024;
const TIMEOUT_MS = 3 * 60_000;

export function workerKdbxParser(create: () => Worker): KdbxParser {
  return async (file, password, keyFile) => {
    if (file.size > MAX_KDBX_BYTES || (keyFile && keyFile.size > 1024 * 1024)) throw new KdbxError('too-large');
    const buffer = await file.arrayBuffer();
    const keyBuffer = keyFile ? await keyFile.arrayBuffer() : undefined;
    const worker = create();
    try {
      return await new Promise<KdbxParsed>((resolve, reject) => {
        const timer = setTimeout(() => reject(new KdbxError('timeout')), TIMEOUT_MS);
        worker.onmessage = (ev: MessageEvent<{ ok: true; items: unknown[]; skipped: number } | { ok: false; kind: KdbxErrorKind }>) => {
          clearTimeout(timer);
          if (ev.data.ok) resolve({ items: ev.data.items, skipped: ev.data.skipped });
          else reject(new KdbxError(ev.data.kind));
        };
        worker.onerror = () => {
          clearTimeout(timer);
          reject(new KdbxError('invalid-file'));
        };
        const transfer = keyBuffer ? [buffer, keyBuffer] : [buffer];
        worker.postMessage({ file: buffer, password, ...(keyBuffer ? { keyFile: keyBuffer } : {}) }, transfer);
      });
    } finally {
      // Always terminate: the worker's heap held the decrypted database.
      worker.terminate();
    }
  };
}
