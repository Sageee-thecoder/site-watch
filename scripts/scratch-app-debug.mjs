import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const email = `debug-${Date.now()}@example.com`;
await page.goto('http://localhost:4100/register');
await page.getByLabel('Your name').fill('Debug User');
await page.getByLabel('Studio name').fill('Debug Studio');
await page.getByLabel('Email address').fill(email);
await page.getByLabel('Password', { exact: true }).fill('SuperSecret123');
await page.getByRole('button', { name: 'Create my workspace' }).click();
await page.waitForURL('http://localhost:4100/');
await page.waitForTimeout(1200);
const info = await page.evaluate(() => {
  const pick = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return { selector, bg: style.backgroundColor, color: style.color, opacity: style.opacity, display: style.display, visibility: style.visibility, rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height } };
  };
  return {
    title: document.title,
    text: document.body.innerText.slice(0, 400),
    body: pick('body'),
    main: pick('main'),
    header: pick('h1'),
    sidebar: pick('aside'),
    card: pick('.card'),
    htmlClass: document.documentElement.className,
    styleSheets: [...document.styleSheets].map((sheet) => ({ href: sheet.href, rules: (() => { try { return sheet.cssRules.length; } catch { return 'blocked'; } })() })),
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: 'shots/debug-viewport.png' });
await browser.close();
