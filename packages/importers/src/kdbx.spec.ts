import * as kdbxweb from 'kdbxweb';
import { describe, expect, it } from 'vitest';
import { importKdbx, KdbxImportError } from './kdbx';

async function makeDb(password: string, kdf: 'argon2d' | 'argon2id' | 'aes' = 'argon2d', version: 3 | 4 = 4) {
  // importKdbx installs the Argon2 implementation; make sure it is present for creation too.
  await importKdbx(new ArrayBuffer(8), 'x').catch(() => undefined);
  const db = kdbxweb.Kdbx.create(new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(password)), 'Test');
  if (version === 3) db.setVersion(3);
  else {
    db.setVersion(4);
    if (kdf === 'aes') db.setKdf(kdbxweb.Consts.KdfId.Aes);
    else db.setKdf(kdf === 'argon2id' ? kdbxweb.Consts.KdfId.Argon2id : kdbxweb.Consts.KdfId.Argon2d);
    // Keep tests fast.
    const params = db.header.kdfParameters!;
    if (kdf !== 'aes') {
      params.set('M', kdbxweb.VarDictionary.ValueType.UInt64, kdbxweb.Int64.from(1024 * 1024));
      params.set('I', kdbxweb.VarDictionary.ValueType.UInt64, kdbxweb.Int64.from(2));
    }
  }
  const root = db.getDefaultGroup();
  const e1 = db.createEntry(root);
  e1.fields.set('Title', 'Bank');
  e1.fields.set('UserName', 'alice');
  e1.fields.set('Password', kdbxweb.ProtectedValue.fromString('s3cret!'));
  e1.fields.set('URL', 'https://bank.example');
  e1.fields.set('Notes', 'my notes');
  e1.fields.set('PIN', kdbxweb.ProtectedValue.fromString('1234'));
  const sub = db.createGroup(root, 'Work');
  const e2 = db.createEntry(sub);
  e2.fields.set('Title', 'Mail');
  e2.fields.set('otp', 'otpauth://totp/Mail?secret=GEZDGNBVGY3TQOJQ');
  const e3 = db.createEntry(sub);
  e3.fields.set('Title', 'Legacy TOTP');
  e3.fields.set('TimeOtp-Secret-Base32', 'GEZDGNBVGY3TQOJQ');
  e3.fields.set('TimeOtp-Algorithm', 'HMAC-SHA-256');
  const binEntry = db.createEntry(root);
  binEntry.fields.set('Title', 'deleted');
  db.remove(binEntry);
  return db.save();
}

describe('KDBX import', () => {
  it.each(['argon2d', 'argon2id', 'aes'] as const)('imports a KDBX4 database (%s)', { timeout: 60_000 }, async (kdf) => {
    const file = await makeDb('pw', kdf);
    const { items, skipped } = await importKdbx(file, 'pw');
    expect(items.map((i) => i.name).sort()).toEqual(['Bank', 'Legacy TOTP', 'Mail']);
    const bank = items.find((i) => i.name === 'Bank')!;
    expect(bank).toMatchObject({ username: 'alice', password: 's3cret!', urls: ['https://bank.example'] });
    expect(bank.notes).toContain('my notes');
    expect(bank.notes).toContain('PIN: 1234');
    expect(items.find((i) => i.name === 'Mail')!.totp).toBe('otpauth://totp/Mail?secret=GEZDGNBVGY3TQOJQ');
    expect(items.find((i) => i.name === 'Legacy TOTP')!.totp).toMatch(/^otpauth:\/\/totp\/Legacy%20TOTP\?secret=GEZDGNBVGY3TQOJQ&algorithm=SHA256/);
    expect(skipped).toBe(1); // recycle bin
  });

  it('imports KDBX 3.1', { timeout: 60_000 }, async () => {
    const { items } = await importKdbx(await makeDb('pw', 'aes', 3), 'pw');
    expect(items).toHaveLength(3);
  });

  it('rejects a wrong password', { timeout: 60_000 }, async () => {
    const file = await makeDb('right');
    await expect(importKdbx(file, 'wrong')).rejects.toMatchObject({ kind: 'invalid-credentials' });
  });

  it('rejects garbage and oversized input', async () => {
    await expect(importKdbx(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer, 'x')).rejects.toBeInstanceOf(KdbxImportError);
    await expect(importKdbx(new ArrayBuffer(65 * 1024 * 1024), 'x')).rejects.toMatchObject({ kind: 'too-large' });
  });
});
