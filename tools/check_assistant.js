// Verify FMG Assistant with a local Ollama model reads live map data.
const { chromium } = require('../vendor/Fantasy-Map-Generator/node_modules/playwright');
const fs = require('fs');

const base = 'http://127.0.0.1:8127/Fantasy-Map-Generator/';
const map = base + '?maplink=' + encodeURIComponent(base + 'worlds/fmg_sample.map');
const question = process.argv[2] || 'Show a bar chart of population for the 5 largest burgs.';
const out = process.argv[3] || 'runs/cities/screenshots/assistant.png';

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const logs = [];
  page.on('pageerror', e => logs.push('PAGE: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 200)); });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.evaluate(() => {
    localStorage.setItem('fmg-ai-chat-provider', 'local');
    localStorage.setItem('fmg-ai-model-local', 'lfm3-vl:latest');
    localStorage.setItem('fmg-ai-local-url', 'http://localhost:11434/v1');
    localStorage.setItem('fmg-assistant-connected', '1');
  });
  await page.goto(map, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(6000);
  await page.evaluate(() => {
    const b = document.getElementById('assistantBubble');
    if (b) b.style.display = 'flex';
  });
  await page.click('#assistantBubble');
  await page.waitForSelector('#assistantQuestion', { timeout: 20000 });
  await page.fill('#assistantQuestion', question);
  await page.click('#assistantAsk');
  await page.waitForTimeout(90000);
  await page.evaluate(() => document.querySelectorAll('#assistantTranscript details').forEach(d => (d.open = true)));
  const text = await page.locator('#assistantTranscript').innerText();
  fs.mkdirSync(require('path').dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  fs.writeFileSync('runs/assistant_transcript.txt', text);
  console.log('QUESTION:', question);
  console.log('TRANSCRIPT (tail):\n' + text.slice(-3000));
  console.log('LOGS:', logs.slice(0, 8).join('\n') || 'none');
  console.log('SCREENSHOT:', out);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
