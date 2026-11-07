import { expect, test } from '@playwright/test';
import { argon2d } from 'hash-wasm';
import * as kdbxweb from 'kdbxweb';
import { enter } from './helpers';

/** Builds a KeePass KDBX4 (Argon2d) fixture on the fly; no binary fixtures in the repo. */
async function makeKdbx(password: string): Promise<Buffer> {
  kdbxweb.CryptoEngine.setArgon2Impl(async (pw, salt, memory, iterations, length, parallelism) => {
    const out = await argon2d({
      password: new Uint8Array(pw),
      salt: new Uint8Array(salt),
      memorySize: memory,
      iterations,
      parallelism,
      hashLength: length,
      outputType: 'binary',
    });
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
  });
  const db = kdbxweb.Kdbx.create(new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(password)), 'E2E');
  db.setKdf(kdbxweb.Consts.KdfId.Argon2d);
  const root = db.getDefaultGroup();
  const entries: [string, string][] = [
    ['Fruit Market', 'monkey'],
    ['Peel Mail', 'banana@example.com'],
  ];
  for (const [title, user] of entries) {
    const e = db.createEntry(root);
    e.fields.set('Title', title);
    e.fields.set('UserName', user);
    e.fields.set('Password', kdbxweb.ProtectedValue.fromString(`${title}-pw`));
  }
  return Buffer.from(await db.save());
}

test('imports a KeePass database on the device', async ({ page }) => {
  // Fresh instance per file run is not guaranteed; create the admin only if needed.
  await enter(page);
  await page.getByRole('link', { name: 'Settings' }).first().click();
  await page.getByText('Advanced').click();
  await page.getByLabel('KeePass database (.kdbx)').setInputFiles({ name: 'vault.kdbx', mimeType: 'application/octet-stream', buffer: await makeKdbx('keepass pw') });

  await page.getByLabel('Database password').fill('wrong');
  await page.getByTestId('kdbx-import').click();
  await expect(page.getByRole('status').filter({ hasText: 'Could not open' })).toBeVisible();

  await page.getByLabel('Database password').fill('keepass pw');
  await page.getByTestId('kdbx-import').click();
  await expect(page.getByText(/Imported 2 items/)).toBeVisible();
  await page.getByRole('link', { name: 'Vault' }).first().click();
  await expect(page.getByTestId('item-list')).toContainText('Fruit Market');
  await expect(page.getByTestId('item-list')).toContainText('Peel Mail');
});
