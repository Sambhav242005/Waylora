// Click a burg on the map: expect a local city tab, no editor dialog.
const { chromium } = require('../vendor/Fantasy-Map-Generator/node_modules/playwright');
const base = 'http://127.0.0.1:8127/Fantasy-Map-Generator/';
const url = base + '?maplink=' + encodeURIComponent(base + 'worlds/fmg_sample.map');
(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(6000);
  const popupPromise = page.waitForEvent('popup', { timeout: 15000 }).catch(() => null);
  console.log('burg samples:', await page.evaluate(() => {
    const all = [...document.querySelectorAll('#burgIcons *')].slice(0, 3);
    return all.map(e => e.tagName + ' id=' + e.id + ' data-id=' + (e.getAttribute('data-id') || '')).join(' | ');
  }));
  const clicked = await page.evaluate(() => {
    const el = document.querySelector('#burgIcons [data-id]') ||
      document.querySelector('#labels text[data-label-type="burg"][data-id]');
    if (!el) return false;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return true;
  });
  const popup = await popupPromise;
  console.log('clicked:', clicked);
  console.log('popup url:', popup ? popup.url().slice(0, 220) : '(none)');
  console.log('editor opened:', await page.evaluate(() => !!document.getElementById('burgEditor')));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
