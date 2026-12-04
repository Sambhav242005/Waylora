// Verify the combined UI: click a burg → city panel; zoom in → nearest city.
const { chromium } = require('../vendor/Fantasy-Map-Generator/node_modules/playwright');
const url = 'http://127.0.0.1:8127/Fantasy-Map-Generator/merged/index.html';
(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(15000);
  console.log('world url:', await page.evaluate(() => document.getElementById('worldFrame').contentWindow?.location.href));
  console.log('world body:', await page.evaluate(() => (document.getElementById('worldFrame').contentDocument?.body?.innerHTML || '').slice(0, 300)));
  console.log('mode before:', await page.evaluate(() => document.body.className));
  console.log('world frame loaded:', await page.evaluate(() => !!document.getElementById('worldFrame').contentDocument?.getElementById('viewbox')));
  // Click a burg inside the world iframe.
  await page.evaluate(() => {
    const d = document.getElementById('worldFrame').contentDocument;
    const el = d.querySelector('#burgIcons [data-id]');
    if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: d.defaultView }));
  });
  await page.waitForTimeout(1500);
  console.log('mode after click:', await page.evaluate(() => document.body.className));
  console.log('city src:', (await page.getAttribute('#cityFrame', 'src') || '').slice(0, 200));
  // Force a zoom level inside the iframe and check auto-follow.
  await page.evaluate(() => {
    follow.checked = true;
    const d = document.getElementById('worldFrame').contentDocument;
    d.getElementById('viewbox').setAttribute('transform', 'translate(-6000,-3000) scale(5)');
  });
  await page.waitForTimeout(1200);
  console.log('mode after zoom:', await page.evaluate(() => document.body.className));
  console.log('zoom label:', await page.locator('#zoom').innerText());
  console.log('errors:', errors.slice(0, 5).join(' | ') || 'none');
  await page.screenshot({ path: 'runs/cities/screenshots/combined.png' });
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
