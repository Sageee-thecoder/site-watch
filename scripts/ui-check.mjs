import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://localhost:4100';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const shotsDir = 'shots';
await mkdir(shotsDir, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

const shot = async (name, options = {}) => {
  await page.screenshot({ path: `${shotsDir}/${name}.png`, fullPage: true, ...options });
  console.log('shot', name);
};

const email = `visual-${Date.now()}@example.com`;
await page.goto(`${BASE}/register`);
await shot('01-register');
await page.getByLabel('Your name').fill('Mert Serdar');
await page.getByLabel('Studio name').fill('Northwind Web Studio');
await page.getByLabel('Email address').fill(email);
await page.getByLabel('Password', { exact: true }).fill('SuperSecret123');
await page.getByRole('button', { name: 'Create my workspace' }).click();
await page.waitForURL(`${BASE}/`);
await page.waitForTimeout(800);
await shot('02-dashboard-empty');

await page.getByRole('button', { name: 'Add website' }).first().click();
const dialog = page.getByRole('dialog');
await dialog.getByLabel('Website name').fill('Example Site');
await dialog.getByLabel('URL').fill('https://example.com');
await dialog.getByRole('button', { name: 'Add website' }).click();
await page.waitForTimeout(5000);
await shot('03-dashboard-with-site');

await page.goto(`${BASE}/websites`);
await page.waitForTimeout(500);
await shot('04-websites');
await page.getByText('Example Site', { exact: true }).first().click();
await page.waitForTimeout(1200);
await shot('05-website-detail');

for (const [path, name] of [
  ['/incidents', '06-incidents'],
  ['/clients', '07-clients'],
  ['/status-pages', '08-status-pages'],
  ['/reports', '09-reports'],
  ['/notifications', '10-notifications'],
  ['/billing', '11-billing'],
  ['/settings', '12-settings'],
]) {
  await page.goto(`${BASE}${path}`);
  await page.waitForTimeout(700);
  await shot(name);
}

await page.goto(`${BASE}/`);
await page.getByRole('button', { name: 'Switch to dark theme' }).click();
await page.waitForTimeout(500);
await shot('13-dashboard-dark');

const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await context.storageState() });
const mobile = await mobileContext.newPage();
await mobile.goto(`${BASE}/`);
await mobile.waitForTimeout(700);
await mobile.screenshot({ path: `${shotsDir}/14-dashboard-mobile.png`, fullPage: true });
console.log('shot 14-dashboard-mobile');
await mobileContext.close();

if (consoleErrors.length) {
  console.log('CONSOLE ERRORS:');
  for (const error of consoleErrors) console.log(' -', error);
} else {
  console.log('No console errors');
}
await browser.close();
