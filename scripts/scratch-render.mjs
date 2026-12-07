import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.setContent(`<!doctype html><html><body style="margin:0;background:#0b0f0d;color:white;font:32px sans-serif">
  <div style="background:#047857;padding:40px">Hello SiteWatch</div>
  <div style="padding:40px;color:#10b981">Green text on dark</div>
</body></html>`);
await page.waitForTimeout(300);
await page.screenshot({ path: 'shots/scratch-render.png' });
const info = await page.evaluate(() => {
  const body = getComputedStyle(document.body);
  return { bg: body.backgroundColor, color: body.color, text: document.body.innerText, html: document.documentElement.outerHTML.length };
});
console.log(info);
await browser.close();
