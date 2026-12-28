import { argon2d, argon2id } from 'hash-wasm';
import * as kdbxweb from 'kdbxweb';

/**
 * KeePass (KDBX 3.1 / 4.x) importer. Runs entirely on the user's device (in the crypto worker);
 * the decrypted database never leaves it. Treats the file as untrusted input: size and count
 * limits, string truncation, no prototype-polluting maps (SECURITY.md §7).
 */

export const KDBX_LIMITS = {
  maxFileBytes: 64 * 1024 * 1024,
  maxEntries: 10_000,
  name: 256,
  username: 512,
  password: 4096,
  url: 2048,
  notes: 32_768,
} as const;

export interface ImportedLogin {
  type: 'login';
  name: string;
  username: string;
  password: string;
  urls: string[];
  totp: string;
  notes: string;
  favorite: false;
  createdAt: number;
  updatedAt: number;
}

export interface KdbxImportResult {
  items: ImportedLogin[];
  /** Entries skipped (recycle bin, empty, or over the limit). */
  skipped: number;
}

export class KdbxImportError extends Error {
  constructor(public readonly kind: 'too-large' | 'invalid-credentials' | 'invalid-file' | 'unsupported') {
    super(kind);
    this.name = 'KdbxImportError';
  }
}

let argonInstalled = false;
function installArgon2(): void {
  if (argonInstalled) return;
  kdbxweb.CryptoEngine.setArgon2Impl(async (password, salt, memory, iterations, length, parallelism, type, version) => {
    // hash-wasm only computes Argon2 v1.3; accepting 0x10 would derive a wrong key and blame the password.
    if (version !== 0x13) throw new KdbxImportError('unsupported');
    // KeePass memory is in bytes; kdbxweb passes KiB here.
    if (memory > 1024 * 1024 || iterations > 1000 || parallelism > 64) throw new KdbxImportError('unsupported');
    const args = {
      password: new Uint8Array(password),
      salt: new Uint8Array(salt),
      memorySize: memory,
      iterations,
      parallelism,
      hashLength: length,
      outputType: 'binary' as const,
    };
    const out = type === kdbxweb.CryptoEngine.Argon2TypeArgon2id ? await argon2id(args) : await argon2d(args);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
  });
  argonInstalled = true;
}

const STANDARD = new Set(['Title', 'UserName', 'Password', 'URL', 'Notes']);
const TOTP_FIELDS = new Set(['otp', 'TimeOtp-Secret-Base32', 'TimeOtp-Secret', 'TimeOtp-Secret-Hex', 'TimeOtp-Algorithm', 'TimeOtp-Length', 'TimeOtp-Period', 'TOTP Seed', 'TOTP Settings']);

function text(value: kdbxweb.KdbxEntryField | undefined): string {
  if (value === undefined) return '';
  return value instanceof kdbxweb.ProtectedValue ? value.getText() : String(value);
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

function totpOf(entry: kdbxweb.KdbxEntry): string {
  const f = entry.fields;
  const otp = text(f.get('otp')).trim();
  if (otp) return otp; // KeePassXC: otpauth:// URI (or key=… form, which the editor will flag)
  const b32 = text(f.get('TimeOtp-Secret-Base32')).replace(/\s/g, '');
  if (b32) {
    const params = new URLSearchParams({ secret: b32 });
    const alg = text(f.get('TimeOtp-Algorithm')).toUpperCase();
    if (alg.includes('SHA-256')) params.set('algorithm', 'SHA256');
    if (alg.includes('SHA-512')) params.set('algorithm', 'SHA512');
    const digits = text(f.get('TimeOtp-Length'));
    if (/^\d$/.test(digits)) params.set('digits', digits);
    const period = text(f.get('TimeOtp-Period'));
    if (/^\d{1,3}$/.test(period)) params.set('period', period);
    return `otpauth://totp/${encodeURIComponent(text(f.get('Title')) || 'KeePass')}?${params.toString()}`;
  }
  return '';
}

function extraFields(entry: kdbxweb.KdbxEntry): string {
  const lines: string[] = [];
  for (const [key, value] of entry.fields) {
    if (STANDARD.has(key) || TOTP_FIELDS.has(key)) continue;
    const v = text(value);
    if (v) lines.push(`${key}: ${v}`);
  }
  return lines.join('\n');
}

export async function importKdbx(file: ArrayBuffer, password: string, keyFile?: ArrayBuffer): Promise<KdbxImportResult> {
  if (file.byteLength > KDBX_LIMITS.maxFileBytes) throw new KdbxImportError('too-large');
  installArgon2();
  const credentials = new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(password), keyFile ?? null);
  let db: kdbxweb.Kdbx;
  try {
    db = await kdbxweb.Kdbx.load(file, credentials);
  } catch (e) {
    if (e instanceof KdbxImportError) throw e;
    if (e instanceof kdbxweb.KdbxError) {
      if (e.code === kdbxweb.Consts.ErrorCodes.InvalidKey) throw new KdbxImportError('invalid-credentials');
      if (e.code === kdbxweb.Consts.ErrorCodes.Unsupported || e.code === kdbxweb.Consts.ErrorCodes.InvalidVersion) {
        throw new KdbxImportError('unsupported');
      }
    }
    throw new KdbxImportError('invalid-file');
  }

  const recycleBin = db.meta.recycleBinEnabled ? db.meta.recycleBinUuid?.id : undefined;
  const items: ImportedLogin[] = [];
  let skipped = 0;
  const visit = (group: kdbxweb.KdbxGroup) => {
    if (recycleBin && group.uuid.id === recycleBin) {
      skipped += countEntries(group);
      return;
    }
    for (const entry of group.entries) {
      if (items.length >= KDBX_LIMITS.maxEntries) {
        skipped++;
        continue;
      }
      const name = text(entry.fields.get('Title')).trim();
      const username = text(entry.fields.get('UserName'));
      const pw = text(entry.fields.get('Password'));
      const url = text(entry.fields.get('URL')).trim();
      const totp = totpOf(entry);
      const notes = [text(entry.fields.get('Notes')), extraFields(entry)].filter(Boolean).join('\n\n');
      if (!name && !username && !pw && !url && !notes && !totp) {
        skipped++;
        continue;
      }
      items.push({
        type: 'login',
        name: clip(name || url || username || 'Imported entry', KDBX_LIMITS.name),
        username: clip(username, KDBX_LIMITS.username),
        password: clip(pw, KDBX_LIMITS.password),
        urls: url ? [clip(url, KDBX_LIMITS.url)] : [],
        totp: clip(totp, KDBX_LIMITS.url),
        notes: clip(notes, KDBX_LIMITS.notes),
        favorite: false,
        createdAt: entry.times.creationTime?.getTime() ?? Date.now(),
        updatedAt: entry.times.lastModTime?.getTime() ?? Date.now(),
      });
    }
    for (const child of group.groups) visit(child);
  };
  for (const g of db.groups) visit(g);
  return { items, skipped };
}

function countEntries(group: kdbxweb.KdbxGroup): number {
  return group.entries.length + group.groups.reduce((n, g) => n + countEntries(g), 0);
}
