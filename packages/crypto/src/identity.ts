/** Usernames are the OPAQUE user identifier (SECURITY.md §3). */
export const USERNAME_PATTERN = /^[a-z0-9._-]{3,64}$/;

export function normalizeUsername(input: string): string {
  return input.normalize('NFKC').trim().toLowerCase();
}

/** Normalizes and validates; returns undefined for invalid usernames. */
export function parseUsername(input: string): string | undefined {
  const u = normalizeUsername(input);
  return USERNAME_PATTERN.test(u) ? u : undefined;
}

/**
 * Passwords are NFKC-normalised before OPAQUE and local Argon2id, so the same password typed
 * on different platforms/keyboards produces the same keys. No trimming: whitespace is significant.
 */
export function normalizePassword(input: string): string {
  return input.normalize('NFKC');
}
