import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Every test runs against `vite preview`, which serves the same headers as vercel.json, so the app is
// exercised under the production Content Security Policy. Any console error, page error or CSP
// violation fails the test.

type Watched = Page & { __errors: string[] };

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  (page as Watched).__errors = errors;
});

test.afterEach(async ({ page }) => {
  expect((page as Watched).__errors).toEqual([]);
});

const lead = (page: Page) => page.locator('main h1').first();
const actAs = (page: Page, id: string) => page.getByLabel('Acting as').selectOption(id);

test('the departure board lists what is coming and explains itself', async ({ page }) => {
  await page.goto('/');
  await expect(lead(page)).toHaveText('Departures');
  await expect(page.getByRole('heading', { name: 'Start here' })).toBeVisible();
  const rows = page.locator('.board-row');
  await expect(rows).toHaveCount(16);
  await expect(rows.first()).toContainText('In progress');
  await expect(page.getByRole('link', { name: /ChartWell EHR quarterly update 25\.1/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /6 blocked by a conflict/ })).toBeVisible();

  await page.getByRole('button', { name: 'Got it, hide this' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
  // The choice is written to IndexedDB in the background; give the write a moment to commit.
  await page.waitForTimeout(300);
  await page.reload();
  await expect(lead(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
  await page.getByRole('button', { name: 'What is this?' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toBeVisible();
});

test('the register filters to blocked changes, explains the clash and exports CSV', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /blocked by a conflict/ }).click();
  await expect(lead(page)).toHaveText('Change register');
  await expect(page.getByText('Showing 6 of 139 changes')).toBeVisible();
  await expect(page.getByLabel('Status')).toHaveValue('blocked');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('cedarline-changes-2026-12-30.csv');

  await page.getByRole('link', { name: 'Wi-Fi: captive portal for the Knoxville guest network' }).click();
  await expect(lead(page)).toHaveText('Wi-Fi: captive portal for the Knoxville guest network');
  await expect(
    page.getByText('The window falls inside a blackout: Martin Luther King Jr. Day', { exact: false }),
  ).toBeVisible();

  await page.goto('/changes');
  await page.getByLabel('Find').fill('INC-2291');
  await expect(page.getByText('Showing 1 of 139 changes')).toBeVisible();
  await page.getByLabel('Find').fill('');
  await page.getByLabel('Type').selectOption('emergency');
  await expect(page.getByText('Showing 6 of 139 changes')).toBeVisible();
  await page.getByLabel('Type').selectOption('');
  await page.getByLabel('Status').selectOption('failed');
  await expect(page.getByText('Showing 9 of 139 changes')).toBeVisible();
});

test('approvals follow the roles, nobody approves their own work, and a full set schedules it', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: /ChartWell EHR quarterly update 25\.1/ }).click();
  await expect(lead(page)).toHaveText('ChartWell EHR quarterly update 25.1');
  const approvals = page.getByRole('region', { name: /Approvals/ });
  await expect(approvals.getByRole('heading')).toContainText('3 of 6');
  await expect(approvals.getByText('Only Leilani Brooks can sign as clinical operations.')).toBeVisible();

  await actAs(page, 'tlindqvist');
  await expect(
    approvals.getByText('Nobody can approve a change they are implementing.').first(),
  ).toBeVisible();
  await expect(approvals.getByRole('button', { name: /^Approve/ })).toHaveCount(0);

  await actAs(page, 'lbrooks');
  await approvals.getByRole('button', { name: 'Approve as clinical operations' }).click();
  await expect(approvals.getByRole('heading')).toContainText('4 of 6');

  await actAs(page, 'spark');
  await approvals.getByRole('button', { name: 'Reject' }).click();
  await expect(approvals.getByRole('alert')).toContainText('Say why the change is rejected');
  await approvals.getByRole('button', { name: 'Approve as privacy and security' }).click();

  await actAs(page, 'gwhitcombe');
  await approvals.getByRole('button', { name: 'Approve as executive sponsor' }).click();
  await expect(approvals.getByRole('heading')).toContainText('6 of 6');
  await expect(page.locator('.dh-status')).toHaveText('Scheduled, 1 warning');
  await expect(page.getByText('All approvals in and no blockers. Scheduled.')).toBeVisible();

  // Reset puts the seeded calendar back.
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('button', { name: 'Click again to reset' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Demo data reset' })).toBeVisible();
  await expect(approvals.getByRole('heading')).toContainText('3 of 6');
});

test('a new change is scored and conflict-checked as you type, then moved out of a blackout', async ({
  page,
}) => {
  await page.goto('/changes/new');
  await expect(lead(page)).toHaveText('New change request');
  const side = page.getByRole('complementary', { name: 'Live assessment' });
  await expect(side).toContainText('Pick systems to check the window.');

  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByRole('alert')).toContainText('Some fields need attention');
  await expect(page.getByText('Give the change a title of at least 8 characters.')).toBeVisible();

  await page.getByLabel('Title').fill('Firewall: tighten the guest VLAN rules');
  await page
    .getByLabel('What will change, and why')
    .fill('Block guest Wi-Fi from reaching the printer VLAN at every clinic.');
  await page.getByLabel('Firewalls and SD-WAN').check();
  await page.getByRole('button', { name: 'All clinics' }).click();
  await page.getByLabel('Window starts (Eastern time)').fill('2026-12-31T21:00');
  await expect(side).toContainText('Month-end billing close');
  await expect(side).toContainText('Blocker');
  await page.getByRole('radio', { name: /Many steps or a vendor involved/ }).check();
  // Nine clinics (6) + many steps (4) + staff notice it outside opening hours (1).
  await expect(side.locator('.big-score')).toContainText('11');
  await expect(side).toContainText('Medium');
  await page
    .getByLabel('Backout plan')
    .fill('Restore the saved rule set from the firewall manager, about five minutes.');
  await page.getByLabel('Test evidence').fill('Applied to the lab firewall and tested from a guest laptop.');
  await page.getByRole('button', { name: 'Submit' }).click();

  await expect(lead(page)).toHaveText('Firewall: tighten the guest VLAN rules');
  await expect(page.locator('.dh-status')).toContainText('Blocked:');
  await expect(page.getByRole('region', { name: /Conflicts/ })).toContainText(
    'The window falls inside a blackout: Month-end billing close',
  );

  await page.getByLabel('New start (Eastern)').fill('2027-01-07T21:00');
  await page.getByLabel('New end (Eastern)').fill('2027-01-07T22:00');
  await expect(page.getByText('At the new time:')).toBeVisible();
  await page.getByRole('button', { name: 'Move the window' }).click();
  await expect(page.locator('.dh-status')).toContainText('Awaiting CAB 0/');
});

test('recording a failed change asks for notes, then a post-implementation review', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Backup: keep Microsoft 365 mailbox backups/ }).click();
  await expect(page.locator('.dh-status')).toHaveText('In progress');
  await page.getByRole('radio', { name: /^Failed/ }).check();
  await page.getByRole('button', { name: 'Record the outcome' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page
    .getByLabel('Implementation notes')
    .fill('The appliance refused the seven-year policy; the old policy was put back.');
  await page.getByLabel('The backout plan was used (rolled back)').check();
  await page.getByRole('button', { name: 'Record the outcome' }).click();
  await expect(page.locator('.dh-status')).toHaveText('Failed, rolled back');

  const review = page.locator('#review');
  await expect(review).toContainText('Open');
  await review
    .getByLabel('What happened and why')
    .fill('The appliance caps retention at five years on the current licence tier.');
  await review
    .getByLabel('Follow-up actions')
    .fill('Ask the vendor about the licence; raise a new change once confirmed.');
  await review.getByRole('button', { name: 'Record the review' }).click();
  await expect(review).toContainText('caps retention at five years');
});

test('calendar shows blackouts and moves between months', async ({ page }) => {
  await page.goto('/calendar');
  await expect(lead(page)).toHaveText('Change calendar');
  await expect(page.getByRole('img', { name: 'Fourteen-day timetable by system' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: 'Fri 25 Dec 2026' })).toContainText('Christmas Day');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { name: 'January 2027' })).toBeVisible();
  await expect(page).toHaveURL(/month=2027-01/);
  await expect(page.getByRole('gridcell', { name: 'Mon 18 Jan 2027' })).toContainText(
    'Martin Luther King Jr. Day',
  );
  await page
    .getByRole('gridcell', { name: 'Sat 9 Jan 2027' })
    .getByRole('link', { name: /Wi-Fi controller/ })
    .click();
  await expect(lead(page)).toHaveText(/Wi-Fi controller upgrade/);
});

test('metrics show the rates, the control mapping, and export evidence', async ({ page }) => {
  await page.goto('/metrics');
  await expect(lead(page)).toHaveText('Change metrics');
  await expect(page.locator('.kpis')).toContainText('Failed change rate7.5%');
  await expect(page.getByRole('img', { name: 'Changes implemented each month, by outcome' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'CC8.1 Change management' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'A.8.32 Change management' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '164.308(a)(8) Evaluation' })).toBeVisible();

  await page.getByLabel('Period').selectOption('q4');
  await expect(page).toHaveURL(/period=q4/);
  await expect(page.getByRole('row', { name: /^October 2026/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^April 2026/ })).toHaveCount(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Evidence JSON' }).click();
  expect((await download).suggestedFilename()).toBe('cedarline-change-evidence-q4-2026-12-30.json');
});

test('policy page writes out the rules', async ({ page }) => {
  await page.goto('/policy');
  await expect(lead(page)).toHaveText('Change policy');
  for (const name of [
    'Change types',
    'Risk scoring',
    'Approvals and separation of duties',
    'Standard change catalogue',
    'Blackouts',
    'Dependencies',
  ])
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'System dependency map' })).toBeVisible();
});

test('the change record prints without controls', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /ChartWell EHR quarterly update 25\.1/ }).click();
  await expect(lead(page)).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Print change record' })).toBeHidden();
  await expect(page.getByRole('heading', { name: /^Risk/ })).toBeVisible();
});

test('unknown routes and changes show a friendly page', async ({ page }) => {
  await page.goto('/no-such-place');
  await expect(lead(page)).toHaveText('This platform does not exist');
  await page.getByRole('link', { name: 'Back to departures' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/changes/CHG-9999');
  await expect(lead(page)).toHaveText('No change with the ID CHG-9999');
});

test('keyboard users can skip to the content and see where focus is', async ({ page }) => {
  await page.goto('/');
  await expect(lead(page)).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement as Element).boxShadow);
  expect(ring).not.toBe('none');
});

test.describe('phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  for (const path of [
    '/',
    '/changes',
    '/changes/CHG-1131',
    '/changes/new',
    '/calendar',
    '/metrics',
    '/policy',
    '/nope',
  ]) {
    test(`no sideways page scroll on ${path}`, async ({ page }) => {
      await page.goto(path);
      await lead(page).waitFor();
      await page.waitForTimeout(300);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(375);
    });
  }
});

test('the preview server sends the production CSP and the app runs under it', async ({ page }) => {
  const res = await page.goto('/');
  const headers = res?.headers() ?? {};
  const csp = headers['content-security-policy'] ?? '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  await expect(lead(page)).toBeVisible();
  for (const path of ['/changes', '/changes/CHG-1131', '/changes/new', '/calendar', '/metrics', '/policy']) {
    await page.goto(path);
    await expect(lead(page)).toBeVisible();
  }
});

test('built HTML has no inline scripts or styles, so the strict CSP holds', () => {
  const html = readFileSync('dist/index.html', 'utf8');
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)];
  expect(inline).toEqual([]);
  expect(html).not.toMatch(/\sstyle="/);
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  const csp = vercel.headers[0]?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).not.toContain('unsafe-eval');
  expect(csp).toContain("frame-ancestors 'none'");
});
