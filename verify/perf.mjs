// node verify/perf.mjs [shots...] — uncapped frame rate (no vsync) at his screen, + draw calls / triangles / shader programs
import { chromium } from 'playwright';
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['parked', 'heroRun', 'ship', 'boost', 'boostSide', 'climbHi', 'near', 'far', 'in1', 'in3'];
const base = process.env.URL || 'http://localhost:5199/';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2 });
await p.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.__cpu = []; window.requestAnimationFrame = cb => raf(t => { const s = performance.now(); cb(t); __cpu.push(performance.now() - s); if (__cpu.length > 240) __cpu.shift(); }); });
for (const n of names) {
  await p.goto(`${base}?shot=${n}`);
  await p.waitForFunction(() => window.__fps, null, { timeout: 30000 }).catch(() => {});
  if (process.env.EXP) await p.evaluate(process.env.EXP);
  await p.waitForTimeout(2500);
  const r = await p.evaluate(() => new Promise(res => {
    const t = []; let last = performance.now();
    const f = () => { const now = performance.now(); t.push(now - last); last = now; if (t.length < 240) requestAnimationFrame(f); else {
      t.sort((a, b) => a - b); const i = __r.info;
      res({ fps: (1000 / (t.reduce((a, b) => a + b) / t.length)).toFixed(0), p50: t[120].toFixed(1), p99: t[237].toFixed(1), max: t[239].toFixed(1), calls: i.render.calls, tris: i.render.triangles, progs: i.programs.length, cpu: (__cpu.reduce((a, b) => a + b) / __cpu.length).toFixed(2), cpuMax: Math.max(...__cpu).toFixed(1) }); } };
    requestAnimationFrame(f);
  }));
  console.log(n.padEnd(10), JSON.stringify(r));
}
await b.close();
