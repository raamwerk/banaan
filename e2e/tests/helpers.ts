import { type Page, expect } from '@playwright/test';

export const BOOTSTRAP = 'e2e-bootstrap-token-0123456789abcdef-not-a-secret';
export const ADMIN = { username: 'admin', password: 'ripe yellow banana peel orchard' };

/** Collects CSP / Trusted Types violations reported by the browser. */
export function watchCsp(page: Page): string[] {
  const violations: string[] = [];
  page.on('console', (msg) => {
    const t = msg.text();
    // Library feature probes for the global object (`Function("return this")`) are blocked by
    // Trusted Types by design and fall back to globalThis; they are not violations of ours.
    if (/Function constructor|TrustedScript' assignment/.test(t)) return;
    if (/Content Security Policy|Trusted Type|violates/i.test(t)) violations.push(t);
  });
  return violations;
}

export async function setupAdmin(page: Page): Promise<string> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to Banaan' })).toBeVisible();
  await page.getByLabel('Username').fill(ADMIN.username);
  await page.getByLabel('Setup token').fill(BOOTSTRAP);
  await page.getByLabel('Choose a master password').fill(ADMIN.password);
  await page.getByLabel('Repeat password').fill(ADMIN.password);
  await page.getByTestId('submit').click();
  const kit = page.getByTestId('recovery-key');
  await expect(kit).toBeVisible();
  const text = (await kit.textContent())!.trim();
  await page.getByText('I have stored my recovery key safely').click();
  await page.getByTestId('submit').click();
  await expect(page.locator('.peel--open')).toBeAttached();
  return text;
}

/**
 * Opens the app and gets to the unlocked vault as the admin, whatever state this browser context
 * and the shared test instance are in (fresh instance → setup; new device → sign in; known → unlock).
 */
export async function enter(page: Page, user = ADMIN): Promise<void> {
  await page.goto('/');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(/Welcome to Banaan|Sign in|Locked/);
  const h = (await heading.textContent()) ?? '';
  if (h.includes('Welcome')) {
    await setupAdmin(page);
    return;
  }
  if (h.includes('Sign in')) await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('Master password', { exact: true }).fill(user.password);
  await page.getByTestId('submit').click();
  await expect(page.locator('bn-shell')).toBeAttached();
}

export async function addLogin(page: Page, name: string, opts: { username?: string; totp?: string } = {}) {
  await page.getByTestId('add').click();
  await page.getByRole('button', { name: 'Login' }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  if (opts.username) await page.getByLabel('Username or email').fill(opts.username);
  await page.getByTestId('open-generator').click();
  await page.getByTestId('use-password').click();
  if (opts.totp) {
    await page.getByText('Two-factor code (TOTP)').click();
    await page.getByLabel('Setup key or otpauth:// link').fill(opts.totp);
  }
  await page.getByTestId('save').click();
  await expect(page.getByTestId('item-name')).toHaveText(name);
}
