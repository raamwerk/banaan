import { sodium } from './sodium';

/**
 * Password generator. Uses libsodium's `randombytes_uniform`, which is unbiased
 * (rejection sampling), for every choice (SECURITY.md §2).
 */
export interface PasswordOptions {
  length: number;
  lowercase: boolean;
  uppercase: boolean;
  digits: boolean;
  symbols: boolean;
  /** Drop look-alike characters (0O1lI|). */
  avoidAmbiguous: boolean;
}

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  length: 20,
  lowercase: true,
  uppercase: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: false,
};

export const PASSWORD_LENGTH = { min: 8, max: 128 } as const;

const SETS = {
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>?/~',
} as const;
const AMBIGUOUS = new Set('0O1lI|');

function pick(chars: string): string {
  return chars[sodium().randombytes_uniform(chars.length)]!;
}

export function generatePassword(options: PasswordOptions): string {
  const length = Math.trunc(options.length);
  if (!(length >= PASSWORD_LENGTH.min && length <= PASSWORD_LENGTH.max)) throw new Error('invalid length');
  const filter = (set: string) =>
    options.avoidAmbiguous ? [...set].filter((c) => !AMBIGUOUS.has(c)).join('') : set;
  const sets = (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => options[k])
    .map((k) => filter(SETS[k]));
  if (sets.length === 0) throw new Error('select at least one character set');
  const all = sets.join('');

  // One character from each selected set, the rest from the union, then an unbiased shuffle.
  const chars = sets.map(pick);
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = sodium().randombytes_uniform(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

/**
 * Upper-bound entropy estimate in bits (uniform choice over the union). The "one of each set"
 * rule makes the real value marginally lower; shown to users only as a rough guide.
 */
export function passwordEntropyBits(options: PasswordOptions): number {
  const filter = (set: string) =>
    options.avoidAmbiguous ? [...set].filter((c) => !AMBIGUOUS.has(c)).length : set.length;
  const size = (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => options[k])
    .reduce((n, k) => n + filter(SETS[k]), 0);
  return size === 0 ? 0 : Math.floor(Math.trunc(options.length) * Math.log2(size));
}

/** Minimum passphrase entropy accepted by the generator. */
export const MIN_PASSPHRASE_BITS = 64;

export interface PassphraseOptions {
  words: number;
  separator: string;
  capitalize: boolean;
  includeNumber: boolean;
}

export const DEFAULT_PASSPHRASE_OPTIONS: PassphraseOptions = {
  words: 6,
  separator: '-',
  capitalize: false,
  includeNumber: false,
};

export function generatePassphrase(wordlist: readonly string[], options: PassphraseOptions): string {
  const unique = [...new Set(wordlist)];
  if (unique.length < 1024) throw new Error('wordlist too small');
  if (!(Number.isInteger(options.words) && options.words >= 4 && options.words <= 20)) {
    throw new Error('invalid word count');
  }
  if (options.words * Math.log2(unique.length) < MIN_PASSPHRASE_BITS) throw new Error('passphrase too weak');
  // An empty separator makes word boundaries ambiguous (and lowers real entropy).
  if (options.separator.length < 1 || options.separator.length > 3) throw new Error('invalid separator');
  const words = Array.from({ length: options.words }, () => {
    const w = unique[sodium().randombytes_uniform(unique.length)]!;
    return options.capitalize ? w.charAt(0).toUpperCase() + w.slice(1) : w;
  });
  if (options.includeNumber) {
    const i = sodium().randombytes_uniform(words.length);
    words[i] = `${words[i]}${sodium().randombytes_uniform(10)}`;
  }
  return words.join(options.separator);
}
