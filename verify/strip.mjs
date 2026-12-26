// node verify/strip.mjs <shot> <out.jpg> <pre s> <every s> [frames 8] — a contact sheet with exact times (the game stepped by hand, 1/60 s).
// KEYS="0:+KeyW,+ShiftLeft;2.5:-KeyW" presses keys at those seconds · FREE=1 the game's own camera · INIT=js run in the page first · CLIP=x,y,w,h · CSV=file the trace of the body · HZ=30 the frame rate it is stepped at
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { execFileSync } from 'child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
const [shot, out, pre = 3, every = 0.09, n = 8] = process.argv.slice(2), E = process.env, HZ = +(E.HZ || 60);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 1 });
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.goto(`${E.URL || 'http://localhost:5245/'}?shot=${shot}&at=0`);
await p.waitForFunction(() => window.__fps && window.__dbg, null, { timeout: 60000 });
await p.waitForTimeout(2600); // the page's own words fade first
if (E.FREE) await p.evaluate(() => { __S.heroCam = null; });
if (E.INIT) await p.evaluate(E.INIT); // any state set by hand
if (E.PACE) await p.evaluate((v) => { __S.pace = v; }, +E.PACE);
const keys = (E.KEYS || '').split(';').filter(Boolean).map((x) => { const [t, k] = x.split(':'); return [+t, k.split(',')]; });
if (keys.length) await p.evaluate(() => __keys.clear());
await p.evaluate(() => { window.__rows = []; const h = __dbg.hero, V = __cam.position.constructor, f = {}; h.root.traverse((o) => { if (/^(foot[LR]|pelvis|head|leg_(upper|lower)[LR]|arm_lower[LR]|hand[LR])$/.test(o.name)) f[o.name] = o; });
  window.__go = (sec, hz) => { for (let i = 0; i < Math.round(sec * hz); i++) { __step(1 / hz, hz); h.root.updateWorldMatrix(true, true); const g = (o) => f[o].getWorldPosition(new V()).toArray(); const S = __S;
    __rows.push([__rows.length / hz, h.phase, Math.hypot(S.vel.x, S.vel.z), ...S.pos.toArray(), ...g('footL'), ...g('footR'), ...g('pelvis'), ...g('head'), ...__cam.position.toArray(), S.facing, h.falls.n, ...g('leg_upperL'), ...g('leg_lowerL'), ...g('leg_upperR'), ...g('leg_lowerR'), ...(() => { const o = []; for (const k of ['footL', 'footR']) for (const z of [0.06, -0.165]) o.push(...new V(0, -0.148, z).applyMatrix4(f[k].matrixWorld).toArray()); return o; })()]); } }; });
let t = 0; const go = async (to) => { while (t < to - 1e-6) { const nx = keys.find(([k]) => k > t + 1e-6 && k < to); for (const [k, l] of keys) if (Math.abs(k - t) < 1e-6) await p.evaluate((l) => l.forEach((c) => (c[0] === '+' ? __keys.add(c.slice(1)) : c === '!jump' ? (__S.jumpQ = true) : __keys.delete(c.slice(1)))), l); const d = (nx ? nx[0] : to) - t; await p.evaluate(([d, hz]) => __go(d, hz), [d, HZ]); t += d; } };
const dir = mkdtempSync(`${tmpdir()}/strip-`), [x, y, w, h] = (E.CLIP || '414,100,900,700').split(',').map(Number);
for (let i = 0; i < +n; i++) { await go(+pre + i * +every); await p.waitForTimeout(90); if (out !== '-') await p.screenshot({ path: `${dir}/${i}.jpg`, type: 'jpeg', quality: 86, clip: { x, y, width: w, height: h } }); }
if (E.CSV) writeFileSync(E.CSV, (await p.evaluate(() => __rows.map((r) => r.map((v) => +v.toFixed(4)).join(',')).join('\n'))));
await b.close();
if (out !== '-') execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/%d.jpg`, '-vf', `scale=480:-1,tile=4x${Math.ceil(n / 4)}`, '-frames:v', '1', '-q:v', '4', out]);
rmSync(dir, { recursive: true });
