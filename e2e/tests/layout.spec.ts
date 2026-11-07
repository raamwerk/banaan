import { expect, test } from '@playwright/test';
import { enter } from './helpers';

test('adapts the layout to the screen size', async ({ page }, info) => {
  await enter(page);
  const layout = await page.locator('html').getAttribute('data-layout');
  if (info.project.name === 'mobile') {
    expect(layout).toBe('compact');
    await expect(page.getByTestId('bottom-nav')).toBeVisible();
    await expect(page.getByTestId('side-nav')).toBeHidden();
  } else {
    expect(layout).not.toBe('compact');
    await expect(page.getByTestId('side-nav')).toBeVisible();
    await expect(page.getByTestId('bottom-nav')).toHaveCount(0);
  }
});
