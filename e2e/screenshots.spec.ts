import { test, type Page } from '@playwright/test';

// Writes the README screenshots. Run with `pnpm screenshots`.
const out = (name: string) => `docs/screenshots/${name}.png`;

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

async function settle(page: Page) {
  await page.locator('main h1').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
}

async function scrollTo(page: Page, selector: string, offset = 16) {
  await page
    .locator(selector)
    .first()
    .evaluate((el, o) => {
      window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - o);
    }, offset);
  await page.waitForTimeout(150);
}

test('departure board', async ({ page }) => {
  await page.goto('/');
  await settle(page);
  await page.getByRole('button', { name: 'Got it, hide this' }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: out('departures') });
});

test('change with conflicts and approvals', async ({ page }) => {
  await page.goto('/');
  await settle(page);
  await page.getByRole('link', { name: /Microsoft 365: rename front desk shared mailboxes/ }).click();
  await settle(page);
  await scrollTo(page, '.crumbs');
  await page.screenshot({ path: out('change') });
});

test('calendar with blackouts', async ({ page }) => {
  await page.goto('/calendar');
  await settle(page);
  await scrollTo(page, '.page-head', 24);
  await page.screenshot({ path: out('calendar') });
});

test('metrics and control mapping', async ({ page }) => {
  await page.goto('/metrics');
  await settle(page);
  await scrollTo(page, '.toolbar', 24);
  await page.screenshot({ path: out('metrics') });
});
