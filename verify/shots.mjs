// node verify/shots.mjs [names...] — screenshots every scene at 1728×1000 @2 (his screen), reports fps + errors
import { chromium } from 'playwright';
const all = ['boot', 'far', 'near', 'under', 'parked', 'ship', 'line', 'open', 'in0', 'in1', 'in2', 'in3', 'in4', 'fin', 'endcard'];
const names = process.argv.slice(2).length ? process.argv.slice(2) : all;
const base = process.env.URL || 'http://localhost:5199/';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2 });
const seen = new Set();
p.on('console', m => { const t = m.type() + ': ' + m.text().slice(0, 400); if ((m.type() === 'error' || m.type() === 'warning') && !seen.has(t)) { seen.add(t); console.log('  console', t); } });
p.on('pageerror', e => console.log('  page error:', e.message));
for (const n of names) {
  await p.goto(`${base}?shot=${n}`);
  await p.waitForFunction(() => window.__fps, null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(n === 'boot' ? 4200 : 2600);
  const fps = await p.evaluate(() => window.__fps?.().toFixed(1));
  await p.screenshot({ path: `verify/${n}.png` });
  console.log(n.padEnd(8), 'fps', fps);
}
const gl = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); const e = c.getExtension('WEBGL_debug_renderer_info'); return c.getParameter(e.UNMASKED_RENDERER_WEBGL); });
console.log('renderer:', gl);
await b.close();
