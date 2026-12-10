// Records a short walkthrough of the live brief as a video (webm), then ffmpeg converts it.
import { chromium } from 'playwright-core';

const exe = process.env.CHROME_PATH;
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: 'rec', size: { width: 1280, height: 720 } },
});
const page = await ctx.newPage();
await page.goto('https://stockscout-base.netlify.app/', { waitUntil: 'networkidle' });
await page.waitForSelector('#tbl tbody tr td b', { timeout: 20000 });
await page.waitForTimeout(3500);
await page.mouse.wheel(0, 380);
await page.waitForTimeout(3200);
await page.mouse.wheel(0, 420);
await page.waitForTimeout(2600);
await page.mouse.wheel(0, 380);
await page.waitForTimeout(2600);
await page.mouse.wheel(0, 300);
await page.waitForTimeout(2200);
await ctx.close();
await browser.close();
console.log('recorded');
