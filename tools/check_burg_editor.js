// Open FMG's burg editor and confirm the embedded city preview uses local Watabou.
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
  await page.evaluate(() => window.FMG.Controllers.BurgEditor.open(1));
  await page.waitForTimeout(6000);
  console.log('editor open:', await page.evaluate(() => !!document.getElementById('burgEditor')));
  console.log('preview iframe:', await page.evaluate(() => document.querySelector('#burgPreviewObject iframe')?.src || '(none)'));
  await page.screenshot({ path: 'runs/cities/screenshots/burg-editor-preview.png' });
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
