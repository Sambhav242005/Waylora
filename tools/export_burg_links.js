// Export every FMG burg's screen position and generator link for the combined UI.
const { chromium } = require('../vendor/Fantasy-Map-Generator/node_modules/playwright');
const fs = require('fs');
const base = 'http://127.0.0.1:8127/Fantasy-Map-Generator/';
const url = base + '?maplink=' + encodeURIComponent(base + 'worlds/fmg_sample.map');
(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.FMG && FMG.pack && FMG.pack.burgs && FMG.pack.burgs.length > 10, { timeout: 60000 });
  const burgs = await page.evaluate(() => FMG.pack.burgs.filter(b => !b.removed && b.name).map(b => ({
    i: b.i, name: b.name, x: b.x, y: b.y, population: b.population,
    link: FMG.Burgs.getPreview(b).link,
  })));
  const out = 'vendor/Fantasy-Map-Generator/public/merged/burgs.json';
  fs.mkdirSync(require('path').dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(burgs));
  console.log('exported', burgs.length, 'burgs to', out);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
