// [SHIP=nave1] node verify/ship.mjs — flies the ship through everything it can do and checks that nothing is compiled or created on the way, that the feet find the ground, that it mends, and what it costs
import { chromium } from 'playwright';
import assert from 'node:assert';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2 }), errs = [];
p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto((process.env.URL || 'http://localhost:5199/') + '?shot=ship' + (process.env.SHIP ? '&ship=' + process.env.SHIP : '')); await p.waitForFunction(() => window.__dbg, null, { timeout: 40000 }); await p.waitForTimeout(1500);
const r = await p.evaluate(async () => {
  const { ship, ext, composer } = window.__dbg, T = window.__T3, R = window.__r, S = window.__S, out = {}; S.paused = true; ship.root.position.set(-180, 300, 1150);
  const v = () => new T.Vector3(), snap = () => [R.info.programs.length, R.info.memory.geometries, R.info.memory.textures].join('/'), draw = () => { composer.render(); return snap(); };
  const V = R.getContext(), step = (n, land, o, ground = () => null) => { for (let i = 0; i < n; i++) ship.animate(1 / 60, S.t += 1 / 60, land, ground, o); };
  step(120, 0, {}); out.start = draw(); const seen = new Set([out.start]); const go = (k, f) => { f(); const s = draw(); seen.add(s); out[k] = s; };
  go('boost', () => step(90, 0, { boost: 1, thrust: 1 })); go('pilot, merge', () => { ship.pilot(1); ship.merge(1); step(30, 0, {}); ship.merge(0); }); go('recoil, impact', () => { ship.recoil(0); ship.recoil(1); ship.impact(v().set(0, 0, -1), 1); step(3, 0, {}); });
  go('damage', () => { ship.damage(1); step(30, 0, {}); }); out.wounds = ship.wounds([]); go('wreck', () => { ship.wreck({ vel: v().set(0, 0, -20), n: v().set(0, 1, 0), k: 1 }); step(60, 0, {}); }); out.wreckT = ship.wreckT;
  let hits = 0; ship.wreckHit = null; go('mend', () => { ship.mend(); ship.materialize(0); step(5, 1, {}); ship.materialize(0.5); step(5, 1, {}); ship.materialize(1); step(5, 1, {}); });
  // a bounce: every piece meets a floor two metres down, none may go through it for good
  ship.wreckHit = (q, w, rad) => { if (q.y < 298 && w.y < 0) { hits++; return new T.Vector3(0, 1, 0); } }; ship.wreck({ vel: v().set(0, -30, 0), k: 0.5 }); step(120, 0, {}); out.hits = hits; ship.wreckHit = null; ship.mend(); ship.materialize(1);
  // on uneven ground
  const g = 300 - 4.805, land = []; for (const slope of [0, 0.06]) { step(200, 0, {}); step(260, 1, {}, (q) => g + q.x * 0 + (q.z - 1150) * slope); land.push(ship.animate(1 / 60, S.t, 1, (q) => g + (q.z - 1150) * slope, {})); } out.land = land;
  out.lamp = ship.lamps({ pos: v(), dir: v() }).dir.toArray().map((x) => +x.toFixed(2)); out.muzzle = ship.muzzle(0, v()).sub(ship.root.position).toArray().map((x) => +x.toFixed(2)); out.shape = ship.shape(260).length; out.seen = [...seen];
  // what it costs: the scene with it and without
  R.info.autoReset = false; const count = () => { R.info.reset(); R.shadowMap.needsUpdate = true; composer.render(); return [R.info.render.calls, R.info.render.triangles]; }; const px = new Uint8Array(4), gpu = () => { const a = performance.now(); for (let i = 0; i < 30; i++) composer.render(); V.readPixels(0, 0, 1, 1, V.RGBA, V.UNSIGNED_BYTE, px); return (performance.now() - a) / 30; };
  { const a = performance.now(); for (let i = 0; i < 2000; i++) ship.animate(1 / 60, S.t += 1 / 60, 0, () => null, { boost: 1, thrust: 1 }); out.animateMs = +((performance.now() - a) / 2000).toFixed(4); ship.wreck({}); const b = performance.now(); for (let i = 0; i < 2000; i++) ship.animate(1 / 60, S.t += 1 / 60, 0, () => null, {}); out.wreckMs = +((performance.now() - b) / 2000).toFixed(4); ship.mend(); ship.materialize(1); }
  out.uniforms = [(() => { let m = 0; ship.root.traverse((o) => { const a = o.geometry?.attributes._part; if (a) for (let i = 0; i < a.count; i++) m = Math.max(m, a.getX(i)); }); return m + 1; })() * 6, V.getParameter(V.MAX_VERTEX_UNIFORM_VECTORS)]; step(60, 0, { boost: 1, thrust: 1 }); const A = count(); gpu(); const ga = gpu(); ship.root.visible = false; const B = count(), gb = gpu(); ship.root.visible = true; R.info.autoReset = true;
  out.calls = A[0] - B[0]; out.tris = A[1] - B[1]; out.frameMs = [+ga.toFixed(2), +gb.toFixed(2)];
  return out;
});
console.log(JSON.stringify(r, null, 1)); await b.close();
assert.deepEqual(errs, []); assert.equal(r.seen.length, 1, 'something was compiled or created in play'); assert.ok(r.land.every((x) => x > 0.97), 'the gear did not find the ground'); assert.equal(r.wounds, 4); assert.ok(r.hits > 5); assert.ok(r.calls <= 60 && r.animateMs < 0.6 && r.wreckMs < 0.6);
console.log('SHIP ok');
