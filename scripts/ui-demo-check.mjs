import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL ?? 'http://localhost:4100';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  const text = message.text();
  if (message.type() === 'error' && !text.includes('401')) errors.push(`console: ${text}`);
});

const visible = async (locator, label) => {
  try {
    await locator.first().waitFor({ state: 'visible', timeout: 10_000 });
  } catch {
    throw new Error(`${label} not found`);
  }
  console.log(`ok - ${label}`);
};

await page.goto(`${BASE}/login`);
await page.getByLabel('Email address').fill('demo@sitewatch.dev');
await page.getByLabel('Password', { exact: true }).fill('DemoPassword123');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL(`${BASE}/`);
await page.waitForTimeout(1200);
await visible(page.getByRole('heading', { name: 'Overview' }), 'dashboard heading');
await visible(page.getByText('Acme Checkout').first(), 'monitored website on dashboard');
await visible(page.getByText('Response time').first(), 'response time card');

await page.goto(`${BASE}/websites`);
await visible(page.getByText('Example Site').first(), 'website list');
await page.getByText('Example Site', { exact: true }).first().click();
await page.waitForTimeout(800);
await visible(page.getByRole('heading', { name: 'Example Site' }), 'website detail heading');
await visible(page.getByText('SSL certificate'), 'SSL card');
await visible(page.getByText('Domain expiry'), 'domain card');
await visible(page.getByText('Recent checks'), 'checks card');

await page.goto(`${BASE}/clients`);
await visible(page.getByText('Acme Corporation').first(), 'client row');
await page.getByText('Acme Corporation').first().click();
await page.waitForTimeout(800);
await visible(page.getByRole('heading', { name: 'Acme Corporation' }), 'client detail heading');
await visible(page.getByText('Maintenance reports'), 'client reports card');
await visible(page.getByText('Websites').first(), 'client websites');

await page.goto(`${BASE}/status-pages`);
await visible(page.getByText('Northwind Status'), 'status page card');

await page.goto(`${BASE}/reports`);
await visible(page.getByRole('heading', { name: 'Reports' }), 'reports heading');
const reportRows = page.locator('a[href^="/api/reports/"]');
await reportRows.first().waitFor({ state: 'visible', timeout: 10_000 });
assert.ok((await reportRows.count()) > 0, 'no ready report download link');
console.log('ok - ready report with download link');

const reportsResponse = await page.request.get(`${BASE}/api/reports`);
const reportsJson = await reportsResponse.json();
const ready = reportsJson.reports.find((report) => report.status === 'ready');
assert.ok(ready, 'no ready report via API');
const pdfResponse = await page.request.get(`${BASE}/api/reports/${ready.id}/download`);
assert.equal(pdfResponse.status(), 200);
const pdfBuffer = await pdfResponse.body();
assert.equal(pdfBuffer.subarray(0, 4).toString(), '%PDF');
console.log('ok - PDF download is a real PDF');

await page.goto(`${BASE}/notifications`);
await visible(page.getByText('Down: Acme Checkout').first(), 'incident notification');
await visible(page.getByText('Email preferences'), 'notification preferences');
await visible(page.getByText('Extra alert recipients'), 'agency alert recipients');

await page.goto(`${BASE}/billing`);
await visible(page.getByRole('heading', { name: 'Billing' }), 'billing heading');
await visible(page.getByText('Current plan').first(), 'current plan card');
await visible(page.getByText('Agency').first(), 'agency plan');
await visible(page.getByText('Professional').first(), 'plan catalogue');

await page.goto(`${BASE}/settings`);
await visible(page.getByText('demo@sitewatch.dev'), 'settings email');
await visible(page.getByText('Active sessions'), 'sessions card');

// Public status page, logged out.
const publicContext = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const publicPage = await publicContext.newPage();
await publicPage.goto(`${BASE}/status/northwind-status`);
await publicPage.waitForTimeout(1000);
assert.ok(await publicPage.getByText('Northwind Status').first().isVisible(), 'public status title');
assert.ok(await publicPage.getByText('All systems operational').first().isVisible(), 'public status overall');
assert.ok((await publicPage.getByText('Example Site').count()) > 0, 'public status service');
console.log('ok - public status page renders without auth');

// Mobile layout: no horizontal overflow anywhere important.
const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await context.storageState() });
const mobile = await mobileContext.newPage();
for (const path of ['/', '/websites', '/incidents', '/clients', '/status-pages', '/reports', '/notifications', '/billing', '/settings']) {
  await mobile.goto(`${BASE}${path}`);
  await mobile.waitForTimeout(500);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `${path} overflows horizontally by ${overflow}px on mobile`);
  console.log(`ok - mobile layout ${path}`);
}
await mobileContext.close();
await publicContext.close();

assert.deepEqual(errors, [], `browser errors: ${errors.join(' | ')}`);
console.log('\nAll UI checks passed');
await browser.close();
