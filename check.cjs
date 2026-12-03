// Drives the page in Chromium at phone size: it opens on Monzo, the first tap on another card brings it forward,
// the second opens its link, bank cards turn over to copy buttons (and Monzo's pay link).
// Run: NODE_PATH=~/projects/personal/buildwithbos.com/node_modules node check.cjs
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const CHROME = process.env.CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome');

(async () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'));
  const server = http.createServer((_, res) => res.end(html)).listen(0);
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: CHROME });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  await page.route(url => !url.href.startsWith('http://localhost'), r => r.fulfill({ body: 'left the page' }));

  await page.goto(url);
  await page.waitForTimeout(1500);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wallet.png`, fullPage: true });
  const card = page.locator('.card.revolut');
  const href = await card.getAttribute('href');
  await card.click({ position: { x: 120, y: 20 } });
  await page.waitForTimeout(800);
  assert.equal(page.url(), url, 'first tap should bring the card forward, not open it');
  await Promise.all([page.waitForURL(href, { timeout: 3000 }), card.click()]);
  console.log('ok  first tap brings a card forward, second opens', href);

  for (const cls of ['monzo', 'santander']) {
    await page.goto(url);
    await page.waitForTimeout(1500);
    const bank = page.locator(`.bank.${cls}`);
    if (cls === 'santander') await bank.locator('.front').click({ position: { x: 120, y: 20 } });
    await page.waitForTimeout(1200);
    const vals = await bank.locator('.value').allTextContents();
    const copied = async sel => { await sel.click(); return page.evaluate(() => navigator.clipboard.readText()); };
    assert.equal(await copied(bank.locator('.row button').nth(1)), vals[1].replaceAll('-', ''), 'sort code copy should be 6 bare digits');
    assert.equal(await copied(bank.locator('.row button').nth(2)), vals[2]);
    assert.equal(await copied(bank.locator('.all')), `Name: ${vals[0]}\nSort code: ${vals[1]}\nAccount number: ${vals[2]}`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${cls}.png`, fullPage: true });
    if (cls === 'monzo') {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(1200);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/closed.png`, fullPage: true });
      await bank.locator('.front').click();
      await page.waitForTimeout(1200);
      await Promise.all([page.waitForURL('https://monzo.me/kelvinnyakundi', { timeout: 3000 }), bank.locator('.pay').click()]);
    }
    console.log('ok ', cls, 'copies its own details');
  }

  await page.goto(url + '?amount=12.5');
  const hrefs = await page.$$eval('a.card, a.pay', as => as.map(a => a.href));
  assert.deepEqual(hrefs.map(h => h.match(/12\.50GBP$|\/12\.50$|amount=1250&currency=GBP$|amount=12\.50$/)?.[0]), ['12.50GBP', 'amount=1250&currency=GBP', 'amount=12.50', '/12.50']);
  console.log('ok  ?amount= pre-fills every link');

  await browser.close();
  server.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
