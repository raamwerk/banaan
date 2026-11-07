import { sodium } from './sodium';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function utf8(s: string): Uint8Array {
  // Re-wrap in this realm's Uint8Array: some environments (e.g. jsdom) return typed arrays from
  // another realm, which libsodium's instanceof checks reject.
  const b = encoder.encode(s);
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}

export function fromUtf8(b: Uint8Array): string {
  return decoder.decode(b);
}

/** base64url without padding — the only binary encoding used in Banaan's JSON. */
export function toB64(b: Uint8Array): string {
  const s = sodium();
  return s.to_base64(b, s.base64_variants.URLSAFE_NO_PADDING);
}

export function fromB64(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('invalid base64url');
  const s = sodium();
  return s.from_base64(text, s.base64_variants.URLSAFE_NO_PADDING);
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/**
 * Unambiguous associated-data encoding (SECURITY.md §4.1):
 *   u16be(len) ‖ "banaan/v1/<purpose>" ‖ for each part: u16be(len) ‖ utf8(part)
 */
export function associatedData(purpose: string, ...parts: string[]): Uint8Array {
  const chunks = [`banaan/v1/${purpose}`, ...parts].map((p) => {
    const bytes = utf8(p);
    if (bytes.length > 0xffff) throw new Error('associated data part too long');
    const out = new Uint8Array(2 + bytes.length);
    out[0] = bytes.length >> 8;
    out[1] = bytes.length & 0xff;
    out.set(bytes, 2);
    return out;
  });
  return concat(...chunks);
}
