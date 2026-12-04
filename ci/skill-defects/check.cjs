// Browser checks for the 05.12.2026 skill-defect fixes, run on the runner's own Google Chrome.
//   node check.cjs map    <my-agent-map.html>
//   node check.cjs editor <page-editable.html> <download-dir>
// Prints one line per check, "PASS name" or "FAIL name: why", and exits 1 on any FAIL.
const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path'), url = require('url');
const [mode, file, outDir] = process.argv.slice(2);
const href = url.pathToFileURL(path.resolve(file)).href;
let failed = 0;
const ok = (name, cond, why) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ': ' + why)); if (!cond) failed++; };

// a person's browser: not automated, and a normal Chrome user agent (headless Chrome says HeadlessChrome)
const PERSON = { viewport: { width: 900, height: 1200 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' };

async function mapChecks(b) {
  const ops = p => p.evaluate(() => ({ js: document.documentElement.classList.contains('js'),
    op: [...document.querySelectorAll('.rv')].map(e => +getComputedStyle(e).opacity) }));
  // 1) an automated browser (navigator.webdriver) taking a full-page shot right after load
  let p = await b.newPage({ viewport: { width: 900, height: 1200 } });
  await p.goto(href); await p.waitForTimeout(300);
  let r = await ops(p);
  ok('map: cards visible at once for an automated capture', r.op.length > 0 && r.op.every(o => o === 1), JSON.stringify(r));
  await p.screenshot({ path: path.join(path.dirname(file), 'capture.png'), fullPage: true }); await p.close();
  // 2) a person's browser keeps the reveal, and every card is in by 3 seconds
  p = await b.newPage(PERSON);
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  await p.goto(href); await p.waitForTimeout(300); r = await ops(p);
  ok('map: reveal kept for a person', r.js === true, JSON.stringify(r));
  await p.waitForTimeout(2800); r = await ops(p);
  ok('map: every card in after 3s', r.op.every(o => o === 1), JSON.stringify(r)); await p.close();
  // 3) ?static turns the animation off
  p = await b.newPage(PERSON);
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  await p.goto(href + '?static'); await p.waitForTimeout(300); r = await ops(p);
  ok('map: ?static shows everything', r.js === false && r.op.every(o => o === 1), JSON.stringify(r)); await p.close();
  // 4) prefers-reduced-motion
  p = await b.newPage({ ...PERSON, reducedMotion: 'reduce' });
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  await p.goto(href); await p.waitForTimeout(300); r = await ops(p);
  ok('map: reduced motion shows everything', r.js === false && r.op.every(o => o === 1), JSON.stringify(r)); await p.close();
}

async function editorChecks(b) {
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 900 } });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(href); await p.waitForTimeout(800);
  await p.getByText('ערוך דף', { exact: false }).first().click(); await p.waitForTimeout(400);
  await p.locator('h1').first().click(); await p.waitForTimeout(300);
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await p.keyboard.type('סדנת קרמיקה לזוגות'); await p.waitForTimeout(300);
  const exp = p.locator('button, a').filter({ hasText: /ייצא HTML/ }).first();
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }).catch(() => null), exp.click()]);
  ok('editor: export downloads a file', !!dl, 'no download event');
  if (!dl) return;
  const saved = path.join(outDir, 'exported-index.html'); await dl.saveAs(saved);
  const t = fs.readFileSync(saved, 'utf8');
  ok('editor: the edit is in the file', t.includes('סדנת קרמיקה לזוגות'), 'new headline missing');
  const residue = { 'data-ek': /\sdata-ek=/.test(t), 'data-edit-type': /\sdata-edit-type=/.test(t),
    'EDITOR comments': /EDITOR:(START|END)/.test(t), 'empty style block': /<style>\s*(\/\*[^*]*\*\/\s*)*<\/style>/.test(t),
    'style=""': t.includes('style=""'), 'class=""': t.includes('class=""'), 'editor bar': t.includes('editor-bar'),
    'editor script': t.includes('STORAGE_KEY'), 'reveal script on a page without .reveal': t.includes(".reveal')") };
  for (const [k, v] of Object.entries(residue)) ok('editor: no ' + k + ' in the export', !v, 'found');
  ok('editor: no page errors', errs.length === 0, errs.join(' | '));
  const p2 = await ctx.newPage(); await p2.goto(url.pathToFileURL(saved).href); await p2.waitForTimeout(300);
  ok('editor: exported page shows the new headline', (await p2.locator('h1').first().innerText()).includes('לזוגות'), 'h1 text');
  await p2.screenshot({ path: path.join(outDir, 'exported.png') });
}

(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  try { if (mode === 'map') await mapChecks(b); else await editorChecks(b); }
  catch (e) { ok(mode + ': ran', false, e.message); }
  await b.close(); process.exit(failed ? 1 : 0);
})();
