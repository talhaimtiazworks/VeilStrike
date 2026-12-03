/** Smoke-check v20, v18 classic and v19 stream launch modes from an extraction. */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const base = process.env.VS_BASE_URL || 'http://127.0.0.1:8134';
const outPath = process.env.VS_OUT || path.resolve('docs/evidence/remediation/launch-modes.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
// Polish Phase 1 (D-1): the default route now opens the menu instead of
// auto-deploying the range. The country overlay still starts on deployment, so
// it is asserted through the explicit ?deploy=range launch used by QA runs.
for (const [id, query, ready] of [
  ['default-menu', '?vsnorender=1', 'window.OBV && window.OBV.state === "menu"'],
  ['country-range', '?deploy=range&vsnorender=1', 'window.OBV_V20 && window.OBV_V20.active'],
  ['v18-classic', '?v18=classic&vsnorender=1', 'window.OBV && window.OBV.state === "menu"'],
  ['v19-stream', '?v19=stream&vsnorender=1', 'window.OBV_V19 && window.OBV_V19.active'],
]) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`${base}/index.html${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(ready, { timeout: 60000 }).catch(() => {});
  const state = await page.evaluate(() => ({
    state: window.OBV?.state || null,
    v20: !!window.OBV_V20,
    v19: !!window.OBV_V19,
    sites: window.OBV_V20?.registry?.sites?.length || 0,
  }));
  const isMenuRoute = id === 'default-menu' || id === 'v18-classic';
  const ok = isMenuRoute
    ? state.state === 'menu' && !state.v19 && errors.length === 0
    : state.state === 'playing' && errors.length === 0;
  results.push({ id, query, ...state, errors, ok });
  await page.close();
}
fs.writeFileSync(outPath, JSON.stringify(results, null, 2) + '\n');
console.log(results.map(r => `${r.id}:${r.ok ? 'PASS' : 'FAIL'}`).join(' '));
await browser.close();
