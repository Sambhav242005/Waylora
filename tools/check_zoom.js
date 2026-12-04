// Real FMG zoom inside the combined page; report loading overlay and screenshot.
const { chromium } = require('../vendor/Fantasy-Map-Generator/node_modules/playwright');
const url = 'http://127.0.0.1:8127/Fantasy-Map-Generator/merged/index.html';
(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.getElementById('worldFrame').contentDocument?.getElementById('viewbox'), { timeout: 30000 });
  await page.waitForTimeout(6000);
  console.log('loading before:', await page.evaluate(() => {
    const d = document.getElementById('worldFrame').contentDocument;
    const el = d.getElementById('loading');
    return el ? getComputedStyle(el).display : 'no element';
  }));
  await page.evaluate(() => {
    const w = document.getElementById('worldFrame').contentWindow;
    const b = w.FMG.pack.burgs.find(b => b.name === 'Onenorasegul') || w.FMG.pack.burgs[1];
    w.FMG.zoomTo(b.x, b.y, 5);
  });
  await page.waitForTimeout(7000);
  console.log('loading after:', await page.evaluate(() => {
    const d = document.getElementById('worldFrame').contentDocument;
    const el = d.getElementById('loading');
    return el ? getComputedStyle(el).display : 'no element';
  }));
  console.log('mode:', await page.evaluate(() => document.body.className));
  await page.screenshot({ path: 'runs/cities/screenshots/view-zoom-real.png' });
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
