// Headless visual check using Playwright + local Edge (dependency lives in vendor/FMG).
const { chromium } = require('../vendor/Fantasy-Map-Generator/node_modules/playwright');
const fs = require('fs');

const url = process.argv[2] || 'http://127.0.0.1:8128/?size=25&seed=1866755376&name=Sariz';
const out = process.argv[3] || 'runs/cities/screenshot.png';
const wait = Number(process.argv[4] || 5000);

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push('PAGE: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
  page.on('requestfailed', r => errors.push('REQ: ' + r.url() + ' ' + (r.failure() || {}).errorText));
  page.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ': ' + r.url()); });
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 300)); });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(wait);
  fs.mkdirSync(require('path').dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log('URL:', url);
  console.log('TITLE:', await page.title());
  console.log('ERRORS:', errors.length ? errors.slice(0, 12).join('\n') : 'none');
  console.log('SCREENSHOT:', out);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
