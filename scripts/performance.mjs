/** Short SwiftShader-only performance measurement from a served candidate. */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const base = process.env.VS_BASE_URL || 'http://127.0.0.1:8133';
const outPath = process.env.VS_OUT || path.resolve('docs/evidence/remediation/performance.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const browser = await chromium.launch({ headless: true, args: [
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage',
] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`${base}/index.html`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.OBV_V20 && window.OBV_V20.active, { timeout: 90000 });
await page.evaluate(() => window.OBV_V20.telemetry.reset());
await page.waitForTimeout(5000);
const measured = await page.evaluate(() => {
  const g = window.OBV, w = window.OBV_V20;
  const gl = g.renderer?.getContext?.();
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER) || 'unavailable';
  const frame = w.telemetry.summary();
  const info = g.renderer?.info;
  return {
    renderer, browser: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency,
    avgFrameMs: frame.avgFrameMs, p95: frame.p95FrameMs, fps: frame.avgFrameMs ? 1000 / frame.avgFrameMs : 0,
    frame,
    render: { calls: info?.render?.calls, triangles: info?.render?.triangles, geometries: info?.memory?.geometries, textures: info?.memory?.textures },
    snapshot: w.snapshot(),
  };
});
measured.gpuDeviceAvailable = fs.existsSync('/dev/dri');
measured.note = 'Software rasterisation only; no hardware GPU/FPS claim is made.';
fs.writeFileSync(outPath, JSON.stringify(measured, null, 2) + '\n');
console.log(JSON.stringify({ renderer: measured.renderer, fps: +measured.fps.toFixed(3), calls: measured.render.calls, triangles: measured.render.triangles }));
await browser.close();
