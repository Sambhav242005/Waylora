// Screenshot World / Split / City and report the iframe's loading state.
const { chromium } = require('../vendor/Fantasy-Map-Generator/node_modules/playwright');
const url = 'http://127.0.0.1:8127/Fantasy-Map-Generator/merged/index.html';
(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push('PARENT: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('PARENT: ' + m.text().slice(0, 160)); });
  page.frames().forEach(f => {});
  page.on('frameattached', f => {
    f.on('pageerror', e => errors.push('FRAME: ' + e.message));
    f.on('console', m => { if (m.type() === 'error') errors.push('FRAME: ' + m.text().slice(0, 160)); });
  });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(18000);
  const state = await page.evaluate(() => {
    const d = document.getElementById('worldFrame').contentDocument;
    const w = document.getElementById('worldFrame').contentWindow;
    return {
      ready: d?.readyState,
      hasFMG: !!w?.FMG,
      hasViewbox: !!d?.getElementById('viewbox'),
      loading: [...(d?.querySelectorAll('*') || [])].filter(e => /loading/i.test(e.textContent || '') && e.children.length === 0).slice(0, 4).map(e => e.textContent),
      bodyTail: (d?.body?.innerText || '').slice(-200),
    };
  });
  console.log('world state:', JSON.stringify(state));
  console.log('errors:', errors.slice(0, 8).join('\n') || 'none');
  for (const [name, btn] of [['world', 'btnWorld'], ['split', 'btnSplit'], ['city', 'btnCity']]) {
    await page.click('#' + btn);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `runs/cities/screenshots/view-${name}.png` });
    console.log('screenshot', name);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
