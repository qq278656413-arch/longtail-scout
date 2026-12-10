import { chromium } from 'playwright-core';
const base = 'http://127.0.0.1:8787/';
const outDir = '/home/hatch/workspace/earn/superteam-longtail/screenshots/';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

async function shot(name, action) {
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  if (action) await action();
  await page.waitForTimeout(400);
  await page.screenshot({ path: outDir + name, type: 'png' });
  console.log('wrote', name);
}

await shot('01-home.png');
await shot('02-due-diligence.png', async () => {
  await page.fill('#askInput', 'due diligence jupiter');
  await page.click('#askForm button[type=submit]');
  await page.waitForTimeout(6000);
});
await shot('03-why-moved.png', async () => {
  await page.fill('#askInput', 'why did bonk move?');
  await page.click('#askForm button[type=submit]');
  await page.waitForTimeout(6000);
});
await shot('04-pool-scout.png', async () => {
  await page.fill('#askInput', 'new pools');
  await page.click('#askForm button[type=submit]');
  await page.waitForTimeout(6000);
});
await browser.close();
