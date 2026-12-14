import { expect, test } from '@playwright/test';
import { ADMIN, addLogin, enter, watchCsp } from './helpers';

// One local instance is shared by all spec files (fresh per run); every test starts in a new
// browser context (= a new device) and uses enter() to get to the vault.

test('security headers are served on the app and the API', async ({ request }) => {
  const page = await request.get('/');
  const csp = page.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).not.toMatch(/ 'unsafe-eval'/);
  expect(csp).toContain("require-trusted-types-for 'script'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(page.headers()['x-frame-options']).toBe('DENY');
  const api = await request.get('/api/instance');
  expect(api.headers()['cache-control']).toBe('no-store');
  expect(api.headers()['strict-transport-security']).toContain('max-age=');
  expect(['bootstrap', 'invite']).toContain((await api.json()).registration);
});

test('login with TOTP, reveal, lock, wrong and right unlock, reload stays locked', async ({ page }) => {
  const violations = watchCsp(page);
  await enter(page);
  await expect(page.locator('html')).not.toHaveAttribute('data-locked', '');

  await addLogin(page, 'Banana Bank', { username: 'alice@example.com', totp: 'otpauth://totp/Bank:alice?secret=GEZDGNBVGY3TQOJQ' });
  await expect(page.getByTestId('totp')).toHaveText(/^\d{3} \d{3}$/);
  await expect(page.getByTestId('password')).toHaveText('••••••••••••');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(page.getByTestId('password')).not.toHaveText('••••••••••••');

  // Lock: the vault UI disappears from the DOM and the peel closes.
  await page.getByTestId('lock').click();
  await expect(page.getByRole('heading', { name: 'Locked' })).toBeVisible();
  await expect(page.locator('bn-shell')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-locked', '');

  await page.getByLabel('Master password', { exact: true }).fill('definitely the wrong password');
  await page.getByTestId('submit').click();
  await expect(page.getByTestId('auth-error')).toContainText('didn’t work');
  // The error stays linked to the field, for whoever comes back to it after the announcement.
  await expect(page.getByLabel('Master password', { exact: true })).toHaveAttribute('aria-describedby', /\bauth-error\b/);

  await page.getByLabel('Master password', { exact: true }).fill(ADMIN.password);
  await page.getByTestId('submit').click();
  await expect(page.getByTestId('item-list').first()).toContainText('Banana Bank');

  // A reload keeps this device signed in, but locked.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Locked' })).toBeVisible();

  expect(violations).toEqual([]);
});

test('edit and delete an item', async ({ page }) => {
  await enter(page);
  await addLogin(page, 'Short lived');
  await page.getByTestId('edit').click();
  await page.getByLabel('Name', { exact: true }).fill('Short lived (edited)');
  await page.getByTestId('save').click();
  await expect(page.getByTestId('item-name')).toHaveText('Short lived (edited)');
  await page.getByText('More').click();
  await page.getByTestId('delete').click();
  await page.getByTestId('confirm-delete').click();
  await expect(page.getByText('Short lived (edited)')).toHaveCount(0);
});

test('generator page produces passwords', async ({ page }) => {
  await enter(page);
  await page.getByRole('link', { name: 'Generator' }).first().click();
  const out = page.getByTestId('generated');
  await expect(out).toHaveText(/^.{20}$/);
  const first = await out.textContent();
  await page.getByRole('button', { name: 'Generate another' }).click();
  await expect(out).not.toHaveText(first!);
});

test('admin invites a second user who gets an isolated vault', async ({ page }) => {
  await enter(page);
  await addLogin(page, 'Admin secret');
  await page.getByRole('link', { name: 'Settings' }).first().click();
  await page.getByText('Advanced').click();
  await page.getByTestId('create-invite').click();
  const code = (await page.getByTestId('invite-code').textContent())!.trim();
  expect(code).toMatch(/^bni_/);

  await page.getByRole('button', { name: 'Sign out of this device' }).click();
  await page.getByRole('button', { name: 'I have an invite' }).click();
  await page.getByLabel('Username').fill('bob');
  await page.getByLabel('Invite code').fill(code);
  await page.getByLabel('Choose a master password').fill('bob uses a long passphrase too');
  await page.getByLabel('Repeat password').fill('bob uses a long passphrase too');
  await page.getByTestId('submit').click();
  await page.getByText('I have stored my recovery key safely').click();
  await page.getByTestId('submit').click();
  await expect(page.getByText('Your vault is empty')).toBeVisible();
  await expect(page.getByText('Admin secret')).toHaveCount(0);
});
