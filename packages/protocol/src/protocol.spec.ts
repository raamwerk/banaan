import { describe, expect, it } from 'vitest';
import { b64, BatchCreateRequest, MAX_BATCH, PutItemRequest, RegisterFinishRequest, Tokens, Username } from './index';

describe('protocol schemas', () => {
  it('validates usernames', () => {
    expect(Username.safeParse('alice.b-c_1').success).toBe(true);
    expect(Username.safeParse('Alice').success).toBe(false);
    expect(Username.safeParse('ab').success).toBe(false);
    expect(Username.safeParse('a'.repeat(65)).success).toBe(false);
    expect(Username.safeParse('al ice').success).toBe(false);
  });

  it('only accepts base64url within limits', () => {
    expect(b64(4).safeParse('AbC_').success).toBe(true);
    expect(b64(4).safeParse('AbC+').success).toBe(false);
    expect(b64(4).safeParse('AbCde').success).toBe(false);
    expect(b64(4).safeParse('').success).toBe(false);
  });

  it('enforces token formats', () => {
    const ok = {
      sessionId: crypto.randomUUID(),
      accessToken: 'bna_' + 'A'.repeat(43),
      accessExpiresAt: 1,
      refreshToken: 'bnr_' + 'B'.repeat(43),
      refreshExpiresAt: 2,
    };
    expect(Tokens.safeParse(ok).success).toBe(true);
    expect(Tokens.safeParse({ ...ok, accessToken: 'bnr_' + 'A'.repeat(43) }).success).toBe(false);
  });

  it('limits record size and batch length', () => {
    expect(PutItemRequest.safeParse({ ciphertext: 'A'.repeat(90_000), baseRevision: 0 }).success).toBe(false);
    const items = Array.from({ length: MAX_BATCH + 1 }, () => ({ id: crypto.randomUUID(), ciphertext: 'AA' }));
    expect(BatchCreateRequest.safeParse({ items }).success).toBe(false);
  });

  it('rejects unknown registration credential kinds', () => {
    const r = RegisterFinishRequest.shape.credential.safeParse({ kind: 'admin', token: 'x'.repeat(20) });
    expect(r.success).toBe(false);
  });
});
