// node verify/hitch.mjs — worst frames during the moments things first appear (no screenshots, vsync on, his screen)
import { chromium } from 'playwright';
const base = process.env.URL || 'http://localhost:5199/';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2 });
await p.addInitScript(() => { window.__ft = []; let last = 0; const f = (t) => { if (last && !window.__S?.stutter) __ft.push(t - last); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
for (const n of (process.argv.slice(2).length ? process.argv.slice(2) : ['boostRamp', 'board', 'leave', 'flyIn', 'climb', 'summon', 'crater', 'dyno', 'crash', 'collapse&t=-1', 'collapse&t=14.6', 'collapse&t=27', 'collapse&t=39.5', 'guns', 'wreck', 'throatAt&d=30', 'enterAt', 'emergeAt', 'door'])) {
  await p.goto(`${base}?shot=${n}`);
  await p.waitForFunction(() => window.__fps, null, { timeout: 30000 }).catch(() => {});
  await p.evaluate(() => { __ft.length = 0; window.__hold = null; });
  await p.waitForTimeout(6000);
  const r = await p.evaluate(() => { const t = __ft.slice().sort((a, b) => b - a); return { frames: __ft.length, worst: t.slice(0, 4).map(Math.round), over20: __ft.filter(x => x > 20).length, mode: __S.mode }; });
  console.log(n.padEnd(16), JSON.stringify(r));
}
await b.close();
