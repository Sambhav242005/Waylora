// Check FMG's burg preview/link now points at the local Watabou copy.
const { chromium } = require('../vendor/Fantasy-Map-Generator/node_modules/playwright');
const base = 'http://127.0.0.1:8127/Fantasy-Map-Generator/';
const url = base + '?maplink=' + encodeURIComponent(base + 'worlds/fmg_sample.map') + '&burg=1';
(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(7000);
  console.log('burg preview:', await page.evaluate(() => {
    const b = FMG.pack.burgs[1];
    const p = FMG.Burgs.getPreview(b);
    return JSON.stringify(p);
  }));
  console.log('errors:', errors.slice(0, 5).join(' | ') || 'none');
  await page.screenshot({ path: 'runs/cities/screenshots/fmg-burg.png' });
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
