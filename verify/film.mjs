// node verify/film.mjs <take> [outDir]  — one take of the film, on a virtual clock: every frame is exactly 1/24 s,
// 3 sub-frames inside a 180° shutter are blended into it (motion blur), canvas only (no HUD), JPEG sequence.
// The takes live in TAKES below: a ?shot preset, a warm-up, a duration, and optionally a camera (heroCam) as a function of take time.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const FPS = 24, SUB = 3;
// cam(u, S, cam, V): u = seconds into the take; V = THREE.Vector3; set cam.position and call cam.lookAt
const TAKES = {
  // the hook: the singularity opens in the structure (collapse clock runs free from t)
  hole: { shot: 'collapse', q: '&t=0.4', warm: 0.2, dur: 7 },
  holeWide: { shot: 'collapse', q: '&t=4.2', warm: 0.2, dur: 6.5 },
  // the subject at the ship, slow push
  heroShip: { shot: 'heroShip', warm: 1.5, dur: 4, cam: `(u, S, c) => { c.position.set(1.2 + u * 0.25, 1.05 + u * 0.05, 1599.5 - u * 0.35); c.lookAt(10, 3.6 - u * 0.1, 1588); }` },
  shipClose: { shot: 'shipClose', warm: 1.5, dur: 4, cam: `(u, S, c) => { const a = -0.35 + u * 0.06; c.position.set(8.5 + Math.sin(a) * 17, 2.6 + u * 0.12, 1591 + Math.cos(a) * 17); c.lookAt(8.5, 2.2, 1591); }` },
  walk: { shot: 'heroWalk', warm: 1.2, dur: 6, cam: `(u, S, c) => { c.position.set(S.pos.x + 1.2, 0.55, S.pos.z + 3.4); c.lookAt(S.pos.x - 0.6, 1.05, S.pos.z); }` },
  board: { shot: 'board', warm: 0.1, dur: 6 },
  boost: { shot: 'boostRamp', warm: 0.2, dur: 5 },
  boostRear: { shot: 'boostRear', warm: 0.5, dur: 6 },
  line: { shot: 'line', warm: 0.5, dur: 7.5 },
  wallSun: { shot: 'wallSun', warm: 0.5, dur: 4 },
  void: { shot: 'void', warm: 0.5, dur: 4 },
  gate: { shot: 'open', warm: 0, dur: 6 },
  reveal: { shot: 'in0', warm: 0, dur: 4 },
  in1: { shot: 'in1', warm: 0.5, dur: 4 },
  in4: { shot: 'in4', warm: 0.5, dur: 4 },
  hand: { shot: 'fin', warm: 0, dur: 7 },
  floodRed: { shot: 'floodRed', warm: 0, dur: 5 },
  // inside, on each mark: the camera settles into the framing the drawing was made from, then a slow push (icam runs just before the render)
  mark1: { shot: 'mark1', warm: 3.5, dur: 6, icam: `(u, c) => c.translateZ(-u * 0.16)` },
  mark3: { shot: 'mark3', warm: 3.5, dur: 4, icam: `(u, c) => c.translateZ(-u * 0.35)` },
  mark4: { shot: 'mark4', warm: 3.5, dur: 4, icam: `(u, c) => c.translateZ(-u * 0.35)` },
  alone: { shot: 'in1', warm: 0.5, dur: 4, icam: `(u, c, I, V) => { const f = I.chapters[0].focus.getWorldPosition(new V()); const a = 0.55 - u * 0.09; c.position.set(f.x + Math.sin(a) * 9, 1.3 + u * 0.08, f.z + Math.cos(a) * 9); c.lookAt(f.x, 1.6, f.z); }` },
  inkA: { shot: 'in1', warm: 0.5, dur: 6, icam: `(u, c, I, V) => { const f = I.chapters[0].focus.getWorldPosition(new V()); const a = 0.55 - u * 0.09; c.position.set(f.x + Math.sin(a) * 9, 1.3 + u * 0.08, f.z + Math.cos(a) * 9); c.lookAt(f.x, 1.6, f.z); }` },
  inkRaw: { raw: true, shot: 'in1', warm: 0.5, dur: 6, icam: `(u, c, I, V) => { const f = I.chapters[0].focus.getWorldPosition(new V()); const a = 0.55 - u * 0.09; c.position.set(f.x + Math.sin(a) * 9, 1.3 + u * 0.08, f.z + Math.cos(a) * 9); c.lookAt(f.x, 1.6, f.z); }` },
};

const name = process.argv[2], T = TAKES[name];
if (!T) { console.log('takes:', Object.keys(TAKES).join(' ')); process.exit(1); }
const out = process.argv[3] || `${process.env.HOME}/Movies/e motion/void-line-film/clips/${name}`;
mkdirSync(out, { recursive: true });

// the virtual clock: real until __virt(), then time only moves when __step(ms) is called
const CLOCK = () => {
  const rRAF = requestAnimationFrame.bind(window), rST = setTimeout.bind(window), rCT = clearTimeout.bind(window);
  const rPN = performance.now.bind(performance), rDN = Date.now;
  let virt = false, now = 0, off = 0, rid = 1, tid = 1e7;
  const rafs = new Map(), tms = new Map();
  performance.now = () => (virt ? now : rPN());
  Date.now = () => (virt ? off + now : rDN());
  window.requestAnimationFrame = (cb) => { if (!virt) return rRAF(cb); const id = rid++; rafs.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => rafs.delete(id);
  window.setTimeout = (fn, ms = 0, ...a) => { if (!virt) return rST(fn, ms, ...a); const id = tid++; tms.set(id, { t: now + ms, fn, a }); return id; };
  window.clearTimeout = (id) => { tms.delete(id); rCT(id); };
  window.__virt = () => { now = rPN(); off = rDN() - now; virt = true; };
  window.__step = (ms) => {
    now += ms;
    for (const [id, x] of [...tms].sort((p, q) => p[1].t - q[1].t)) if (x.t <= now) { tms.delete(id); if (typeof x.fn === 'function') x.fn(...x.a); }
    const cbs = [...rafs.values()]; rafs.clear(); cbs.forEach((cb) => cb(now));
  };
};

const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 }); // buffer 1920×1080 (DPR is capped at 1.5)
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.addInitScript(CLOCK);
await p.goto(`${process.env.URL || 'http://localhost:5199/'}?shot=${T.shot}${T.q || ''}`);
await p.waitForFunction(() => window.__fps && window.__S, null, { timeout: 60000 });
await p.waitForTimeout(1200); // shaders compiled, first real frames drawn
await p.evaluate(() => window.__virt());
await p.evaluate(() => { for (let i = 0; i < 3; i++) window.__step(1000 / 60); }); // hand the loop to the virtual clock
const dims = await p.evaluate(() => [document.getElementById('c').width, document.getElementById('c').height]);
console.log(name, 'buffer', dims.join('×'));
if (T.cam) await p.evaluate((src) => { const f = eval(src), S = window.__S, t0 = performance.now(); S.heroCam = () => f((performance.now() - t0) / 1000, S, window.__cam, window.__T3.Vector3); }, T.cam);

if (T.raw) await p.evaluate(() => { const I = window.__inside; I.render = I.raw; });
if (T.icam) await p.evaluate((src) => { const f = eval(src), I = window.__inside, r = I.render.bind(I), t0 = performance.now(); I.render = () => { f((performance.now() - t0) / 1000, I.camera, I, window.__T3.Vector3); I.camera.updateMatrixWorld(); r(); }; }, T.icam);
const step = 1000 / FPS / 2 / SUB; // sub-frames fill half the frame (180° shutter)
await p.evaluate(([w, s]) => { for (let t = 0; t < w * 1000; t += s * 2) window.__step(s * 2); }, [T.warm, step]);
const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS * SUB), '-i', '-',
  '-vf', `tmix=frames=${SUB},select='eq(mod(n\\,${SUB})\\,${SUB - 1})'`, '-fps_mode', 'passthrough', '-q:v', '2', '-start_number', '0', `${out}/f%05d.jpg`], { stdio: ['pipe', 'inherit', 'inherit'] });
const n = Math.round(T.dur * FPS), t0 = Date.now();
for (let f = 0; f < n; f++) {
  for (let s = 0; s < SUB; s++) {
    const url = await p.evaluate((ms) => { window.__step(ms); return document.getElementById('c').toDataURL('image/jpeg', 0.95); }, step);
    if (!ff.stdin.write(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
  }
  await p.evaluate((ms) => window.__step(ms), step * SUB); // the closed half of the shutter
}
ff.stdin.end(); await new Promise((r) => ff.on('close', r)); await b.close();
console.log(name, n, 'frames', ((Date.now() - t0) / 1000).toFixed(0), 's →', out);
