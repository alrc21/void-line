// node verify/gait.mjs <url> <shot> [outPrefix] — how far the stance foot slides over the ground per step, and how the body rides.
// PACE=m/s env: any speed in between (S.pace). sole_cm: the same, measured where it touches: how far the lowest point of the boot travels
// while it is on the ground (the ankle, which slide_cm follows, also rolls over the heel and the toe). ease: metres to a speed and to a stop.
// Samples every frame for ~4 s of steady gait: a foot is "planted" while its sole is within 4 cm of its lowest height.
import { chromium } from 'playwright';
const [url, shot, out] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 1 });
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.goto(`${url}${url.includes('?') ? '&' : '?'}shot=${shot}`);
await p.waitForFunction(() => window.__fps && window.__dbg, null, { timeout: 40000 });
await p.evaluate(() => { __S.pos.x = -26; }); // the floor ends 37 m from the middle: a run needs all of it
if (process.env.PACE) await p.evaluate((v) => { __S.pace = v; }, +process.env.PACE);
await p.waitForTimeout(3500); // let it reach its pace
if (out) for (let i = 0; i < 8; i++) { await p.screenshot({ path: `${out}-${i}.jpg`, type: 'jpeg', quality: 80, clip: { x: 464, y: 250, width: 800, height: 620 } }); await p.waitForTimeout(70); }
const r = await p.evaluate(() => new Promise((res) => {
  const h = __dbg.hero, V = __cam.position.constructor, feet = {}; h.root.traverse((o) => { if (/^foot[LR]$/.test(o.name)) feet[o.name] = o; });
  const pel = (() => { let q; h.root.traverse((o) => { if (o.name === 'pelvis') q = o; }); return q; })();
  const SOLE = [[-0.148, 0.06], [-0.148, -0.165]];
  const S = [], v = new V(); let n = 0; const t0 = performance.now();
  const f = () => {
    h.root.updateWorldMatrix(true, true);
    const row = { t: (performance.now() - t0) / 1000, sp: Math.hypot(__S.vel.x, __S.vel.z), ph: h.phase, py: pel.getWorldPosition(v).y - __S.pos.y };
    for (const k in feet) { feet[k].getWorldPosition(v); row[k] = [v.x, v.y - __S.pos.y, v.z];
      row[k + 's'] = SOLE.map(([y, z]) => { v.set(0, y, z).applyMatrix4(feet[k].matrixWorld); return [v.x, v.y - __S.pos.y, v.z]; }); } // heel and toe of the sole
    S.push(row);
    if (++n < 260) requestAnimationFrame(f); else res(S);
  };
  requestAnimationFrame(f);
}));
const sp = r.reduce((a, x) => a + x.sp, 0) / r.length, dur = r.at(-1).t - r[0].t;
let out2 = {};
for (const k of ['footL', 'footR']) {
  const ys = r.map((x) => x[k][1]), lo = Math.min(...ys); let stance = null; const slides = [], lens = [];
  r.forEach((x) => { const down = x[k][1] < lo + 0.04; if (down && !stance) stance = { a: x, t: x.t }; if (down) stance.b = x; if (!down && stance) { slides.push(Math.hypot(stance.b[k][0] - stance.a[k][0], stance.b[k][2] - stance.a[k][2])); lens.push(stance.b.t - stance.a.t); stance = null; } });
  // the sole: step by step, the point (heel, then toe) that is within 1.2 cm of the ground, and how far it went since the frame before
  const sole = []; let run = 0, on = false;
  r.forEach((x, i) => { const a = i && r[i - 1][k + 's'], b = x[k + 's']; let m = Infinity;
    if (a) for (const j of [0, 1]) if (a[j][1] < 0.012 && b[j][1] < 0.012) m = Math.min(m, Math.hypot(b[j][0] - a[j][0], b[j][2] - a[j][2]));
    if (m < Infinity) { run += m; on = true; } else if (on) { sole.push(run); run = 0; on = false; } });
  out2[k] = { sole_cm: sole.map((s) => +(s * 100).toFixed(1)), steps: slides.length, slide_cm: slides.map((s) => +(s * 100).toFixed(1)), stance_s: lens.map((s) => +s.toFixed(2)), lift_cm: +((Math.max(...ys) - lo) * 100).toFixed(1) };
}
// cadence from phase wraps (phase runs 0..1 over two steps)
// timed from the first wrap to the last: counting them over the whole window is only good to one cycle in four
const at = []; for (let i = 1; i < r.length; i++) if (r[i].ph < r[i - 1].ph - 0.5) at.push(r[i].t);
const perS = ((at.length - 1) * 2) / (at.at(-1) - at[0]);
const pys = r.map((x) => x.py);
console.log(JSON.stringify({ shot, fps: +(r.length / dur).toFixed(0), speed_ms: +sp.toFixed(2), steps_per_min: +(perS * 60).toFixed(0), stride_m: +(sp / perS).toFixed(2), pelvis_bob_cm: +((Math.max(...pys) - Math.min(...pys)) * 100).toFixed(1), ...out2 }));
await b.close();
