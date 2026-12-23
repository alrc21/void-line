// The second ending. From the ship, F sends a seed of collapsed matter into the structure; where it strikes,
// a singularity opens and takes everything: the structure, the line, the opening, the floor. Then the void,
// the ship alone in it, a long silence; then the program itself fails, and nothing is left to show.
//
// Everything here is built at init and hidden: the structure's finely cut twins (swapped in at the strike),
// the debris, the disc, the seed. The look lives in shaders (exterior.js: pull(), the lens and the failure in FINAL),
// driven by uniforms from one clock. main.js calls: fire() on F, frame(dt) last in update, prompt() in the HUD,
// skip() before rendering, reset() from reset(); gone() says the structure no longer exists.
import * as THREE from 'three';
import { U, CENTER, PLATFORM, STRUCT_FRAG, LINE_FRAG, SHARD_VERT, COLLAPSE_GLSL, setGone } from './exterior.js';
import { NOISE } from './glsl.js';

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

// the clock: seconds after the strike (the seed leaves the nose IMP seconds before it)
const IMP = 1.15;
const T = { formed: 2.4, pull0: 1.6, pull1: 14, evap: 14.3, gone: 15.3, wide0: 5.2, wide1: 9.4, turn0: 16.3, turn1: 19.3,
  ctrl: 19.5, notice: 21.7, fail0: 28, black: 40, word1: 41.6, word2: 45.2, card: 50.6 };
const R0 = 14, RMAX = 96, RANGE = 1500, NEAR = 260, TILT = 0.12; // horizon radii (m), reach of the shot, how far above the disc the ship sits
export const COLLAPSE_T = { IMP, ...T };

// ── the twins: every face cut until no edge is longer than maxEdge, then gathered into crooked pieces ──
function shatter(src, maxEdge, cell, tear = 1) {
  const g = src.index ? src.toNonIndexed() : src;
  const P = g.attributes.position.array, Nr = g.attributes.normal.array;
  const pos = [], nor = [], L2 = maxEdge * maxEdge;
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const nm = (a, b) => { const m = mid(a, b), l = Math.hypot(...m) || 1; return [m[0] / l, m[1] / l, m[2] / l]; };
  const cut = (a, b, c, na, nb, nc) => { // longest edge first; the winding is kept
    const ab = d2(a, b), bc = d2(b, c), ca = d2(c, a), m = Math.max(ab, bc, ca);
    if (m <= L2) { pos.push(...a, ...b, ...c); nor.push(...na, ...nb, ...nc); return; }
    if (m === ab) { const p = mid(a, b), n = nm(na, nb); cut(a, p, c, na, n, nc); cut(p, b, c, n, nb, nc); }
    else if (m === bc) { const p = mid(b, c), n = nm(nb, nc); cut(a, b, p, na, nb, n); cut(a, p, c, na, n, nc); }
    else { const p = mid(c, a), n = nm(nc, na); cut(a, b, p, na, nb, n); cut(p, b, c, n, nb, nc); }
  };
  for (let i = 0; i < P.length; i += 9) {
    const v = (k) => [P[i + k], P[i + k + 1], P[i + k + 2]], n = (k) => [Nr[i + k], Nr[i + k + 1], Nr[i + k + 2]];
    cut(v(0), v(3), v(6), n(0), n(3), n(6));
  }
  const nT = pos.length / 9, keys = new Array(nT), acc = new Map();
  for (let t = 0; t < nT; t++) {
    const o = t * 9, cx = (pos[o] + pos[o + 3] + pos[o + 6]) / 3, cy = (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, cz = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3;
    const w = cell * 0.45;
    const k = `${Math.floor((cx + w * Math.sin(cy * 0.021 + cz * 0.013)) / cell)},${Math.floor((cy + w * Math.sin(cz * 0.019 + cx * 0.017 + 1)) / cell)},${Math.floor((cz + w * Math.sin(cx * 0.023 + cy * 0.011 + 2)) / cell)}`;
    keys[t] = k;
    let e = acc.get(k);
    if (!e) acc.set(k, (e = [0, 0, 0, 0, acc.size]));
    e[0] += cx; e[1] += cy; e[2] += cz; e[3]++;
  }
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const R = [];
  for (let i = 0; i < acc.size; i++) R.push([0.5 + (rnd() - 0.5) * tear, rnd(), rnd()]);
  const chunk = new Float32Array(pos.length), rand = new Float32Array(pos.length);
  for (let t = 0; t < nT; t++) {
    const e = acc.get(keys[t]), r = R[e[4]];
    for (let j = 0; j < 3; j++) { const o = t * 9 + j * 3; chunk.set([e[0] / e[3], e[1] / e[3], e[2] / e[3]], o); rand.set(r, o); }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('aChunk', new THREE.BufferAttribute(chunk, 3));
  out.setAttribute('aRand', new THREE.BufferAttribute(rand, 3));
  return out;
}

// ── debris: grains torn off the surface, drawn in on the same pull, hotter as they near the dark ──
const DEBRIS_VERT = /* glsl */ `
${COLLAPSE_GLSL}
uniform float uPx; uniform float uDeb; attribute vec3 aR; varying float vA; varying float vH;
void main(){
  vec3 W = position, N = vec3(0., 1., 0.); float heat;
  float k = pull(W, N, position, aR, heat);
  vec4 mv = viewMatrix * vec4(W, 1.);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPx * (1.5 + 4. * aR.y) * 700. / -mv.z, 1., 6. * uPx);
  vA = smoothstep(.18, .42, k) * step(uHole.w * 1.05, distance(W, uHole.xyz)) * uDeb * (.4 + .6 * aR.z);
  vH = heat;
}`;
const DEBRIS_FRAG = /* glsl */ `
varying float vA; varying float vH;
void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, .1, d) * vA;
  vec3 c = mix(vec3(.5, .46, .6) * .7, mix(vec3(2.4, .6, .18), vec3(3.2, 2.7, 2.3), smoothstep(.55, 1., vH)), smoothstep(0., .4, vH));
  gl_FragColor = vec4(c * a, 1.); }`;

// ── the disc: matter in orbit, hot at the inner edge, brighter on the side that turns toward you ──
const DISC_VERT = /* glsl */ `
varying vec2 vP; varying vec3 vW; varying vec3 vT;
void main(){ vP = position.xy; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
  vT = normalize(mat3(modelMatrix) * vec3(-position.y, position.x, 0.)); gl_Position = projectionMatrix * viewMatrix * w; }`;
const DISC_FRAG = /* glsl */ `
${NOISE}
uniform float uTime, uK; uniform vec3 uCamPos; varying vec2 vP; varying vec3 vW; varying vec3 vT;
void main(){
  float r = length(vP), a = atan(vP.y, vP.x);
  float x = (r - 1.4) / (7. - 1.4);
  float sw = a - uTime * 1.6 * pow(1.4 / r, 1.5);                 // inner rings turn faster
  vec3 q = vec3(cos(sw) * 1.3, sin(sw) * 1.3, r * 7.);
  float n = vnoise(q) * .65 + vnoise(q * vec3(2.6, 2.6, 3.1) + 4.) * .35;
  float lanes = .8 + .2 * sin(r * 9. + n * 7.);
  float temp = pow(1.4 / r, 1.7);
  vec3 col = mix(vec3(1.1, .26, .07), vec3(1.25, 1.08, .98), smoothstep(.2, .85, temp)) * temp * 4.;
  float beta = dot(vT, normalize(uCamPos - vW)) * .62 * sqrt(1.4 / r);
  col *= pow(max(1. + beta, .08), 3.);
  float mask = smoothstep(0., .05, x) * (1. - smoothstep(.2, .85, x));
  gl_FragColor = vec4(col * mask * (.2 + 1.3 * n * n * lanes) * uK, 1.);
}`;

// ── light without a body: the seed, the strike, the last point (camera-facing) and the seed's wake ──
const GLOW_VERT = /* glsl */ `
uniform float uSize; varying vec2 vQ;
void main(){ vQ = position.xy; vec4 mv = modelViewMatrix * vec4(0., 0., 0., 1.); mv.xy += position.xy * uSize; gl_Position = projectionMatrix * mv; }`;
const GLOW_FRAG = /* glsl */ `
uniform vec3 uCol; uniform float uK, uStreak; varying vec2 vQ;
void main(){ float r = length(vQ); float a = (exp(-r * r * 30.) * 3. + exp(-r * 5.) * .35) * (1. - smoothstep(.85, 1., r));
  a += uStreak * exp(-abs(vQ.y) * 160.) * (1. - abs(vQ.x)) * 1.6;   // the lens's own flare: one hard horizontal line
  gl_FragColor = vec4(uCol * a * uK, 1.); }`;
const WAKE_VERT = /* glsl */ `
varying float vY; void main(){ vY = position.y + .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const WAKE_FRAG = /* glsl */ `
uniform vec3 uCol; uniform float uK; varying float vY;
void main(){ gl_FragColor = vec4(uCol * pow(vY, 3.) * uK, 1.); }`;

const POOL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:/·—';
const corrupt = (s, p, drop) => [...s].map((ch) => (ch === ' ' ? ch : Math.random() < drop ? '' : Math.random() < p ? POOL[(Math.random() * POOL.length) | 0] : ch)).join('');
const corruptHtml = (html, p, drop) => html.replace(/>([^<]*)</g, (_, t) => `>${corrupt(t, p, drop)}<`).replace(/^([^<]*)/, (t) => corrupt(t, p, drop));

// deps: renderer, camera, ext, final, ship, S, keys, sfx, shipPhysics, shipCam, hush(), tx(text, hold)
export function makeCollapse(d) {
  const { renderer, camera, ext, final, ship, S, keys, sfx } = d;
  const FU = final.uniforms;

  // ── build: the twins (hidden until the strike) ─────────────────────────
  const shards = new THREE.Group();
  shards.visible = false;
  ext.structure.add(shards);
  const twin = {};
  for (const [name, part] of Object.entries(ext.parts)) {
    const isLine = name === 'Line', crystal = name.startsWith('Diamond');
    const geo = shatter(part.geometry, isLine ? 7 : 11, isLine ? 16 : crystal ? 26 : 34, isLine ? 0.25 : 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: isLine ? { ...U } : { ...U, uCrystal: { value: crystal ? 1 : 0 }, uGate: ext.uGate },
      defines: isLine ? { COLLAPSE: '' } : { COLLAPSE: '', CULL: '' }, vertexShader: SHARD_VERT, fragmentShader: isLine ? LINE_FRAG : STRUCT_FRAG, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.name = name;
    shards.add(m);
    twin[name] = m;
  }
  const tris = Object.values(twin).reduce((n, m) => n + m.geometry.attributes.position.count / 3, 0);

  // debris: grains scattered over the surface
  const ND = 42000, dPos = new Float32Array(ND * 3), dR = new Float32Array(ND * 3);
  {
    const sp = twin.Structure.geometry.attributes.position.array, sn = twin.Structure.geometry.attributes.normal.array, nT = sp.length / 9;
    let seed = 5;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < ND; i++) {
      const t = Math.floor(rnd() * nT) * 9;
      let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      for (let j = 0; j < 3; j++) dPos[i * 3 + j] = sp[t + j] + (sp[t + 3 + j] - sp[t + j]) * u + (sp[t + 6 + j] - sp[t + j]) * v + sn[t + j] * (0.5 + rnd() * 3) + CENTER.getComponent(j);
      dR[i * 3] = rnd(); dR[i * 3 + 1] = rnd() ** 3; dR[i * 3 + 2] = rnd();
    }
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dg.setAttribute('aR', new THREE.BufferAttribute(dR, 3));
  const debris = new THREE.Points(dg, new THREE.ShaderMaterial({
    uniforms: { ...U, uPx: { value: renderer.getPixelRatio() }, uDeb: { value: 0 } }, vertexShader: DEBRIS_VERT, fragmentShader: DEBRIS_FRAG,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  const disc = new THREE.Mesh(new THREE.RingGeometry(1.4, 7, 192, 6), new THREE.ShaderMaterial({
    uniforms: { ...U, uK: { value: 0 } }, vertexShader: DISC_VERT, fragmentShader: DISC_FRAG,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  }));
  const glow = (r, g, b) => new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(r, g, b) }, uK: { value: 0 }, uSize: { value: 1 }, uStreak: { value: 0 } }, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
  }));
  const seed = glow(0.85, 0.8, 1.2), flash = glow(1.1, 0.95, 1.25);
  const wake = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(0.7, 0.62, 1.1) }, uK: { value: 0 } }, vertexShader: WAKE_VERT, fragmentShader: WAKE_FRAG,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  const fx = [debris, disc, seed, flash, wake];
  for (const o of fx) { o.frustumCulled = false; o.visible = false; ext.scene.add(o); }
  flash.renderOrder = seed.renderOrder = 5;

  // their buffers go up to the GPU now, behind the boot card, not on the frame of the strike
  {
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    shards.visible = true; fx.forEach((o) => { o.visible = true; });
    renderer.setRenderTarget(rt); renderer.render(ext.scene, camera); renderer.setRenderTarget(null);
    shards.visible = false; fx.forEach((o) => { o.visible = false; });
    rt.dispose();
  }

  // ── state ──────────────────────────────────────────────────────────────
  const hud = {
    root: document.querySelector('#hud'), wm: document.querySelector('#hud .wm'), tx: document.querySelector('#tx span'),
    dt: [...document.querySelectorAll('.readouts dt')], dd: [...document.querySelectorAll('.readouts dd')], prompt: document.querySelector('#prompt'),
  };
  const endEl = document.querySelector('#end');
  const END = ['.e1', '.e2', '.label'].map((s) => endEl.querySelector(s));
  const orig = { wm: hud.wm.innerHTML, dt: hud.dt.map((e) => e.textContent), end: END.map((e) => e.textContent), gateLight: ext.gateLight.intensity, fog: U.uFogDensity.value, mirror: ext.floor.material.uniforms.uMirror?.value.w ?? 0 };
  let run = null, aimT = -1, aimOk = null;
  const ray = new THREE.Raycaster(), hits = [], center = new THREE.Vector2();
  const targets = [...Object.values(ext.parts), ext.gate];
  const v3 = () => new THREE.Vector3();
  const tA = v3(), tB = v3(), tC = v3(), camQ = new THREE.Quaternion(), rigQ = new THREE.Quaternion(), m4 = new THREE.Matrix4();

  function aim() { // where the centre of the view meets the structure, within range
    if (run) return null;
    camera.updateMatrixWorld();
    ray.setFromCamera(center, camera);
    ray.far = RANGE;
    hits.length = 0;
    ray.intersectObjects(targets, false, hits);
    // not from too close: the ship has to be clear of it to see it go (and to survive it)
    return hits.length && hits[0].distance > NEAR ? hits[0].point.clone() : null;
  }
  const lookPose = (pos, at, outQ) => { m4.lookAt(pos, at, camera.up); return outQ.setFromRotationMatrix(m4); };

  function fire(at) {
    if (run || !((S.mode === 'ship' && S.sh.land < 0.5) || at)) return false;
    const H = at ?? aim();
    if (!H) return false;
    const sh = S.sh;
    const nose = sh.pos.clone().addScaledVector(tA.set(-Math.sin(sh.yaw), 0, -Math.cos(sh.yaw)), 5);
    const vel0 = sh.vel.clone();
    const Pimp = sh.pos.clone().addScaledVector(vel0, (1 - Math.exp(-2 * IMP)) / 2);
    const vfull = Pimp.clone().sub(H);
    const d0 = vfull.length();
    const v = vfull.normalize();
    const up = Math.abs(v.y) > 0.97 ? v3().set(1, 0, 0) : v3().set(0, 1, 0);
    const perp = up.clone().addScaledVector(v, -up.dot(v)).normalize();
    const A = perp.multiplyScalar(Math.cos(TILT)).addScaledVector(v, Math.sin(TILT)).normalize();
    const side = v3().crossVectors(A, v).normalize();
    // the farthest thing it will have to take
    let Dmax = 0;
    for (const p of [[0, 499, 0], [0, -499, 0], [507, 0, 0], [-507, 0, 0], [0, 0, 507], [0, 0, -507]]) Dmax = Math.max(Dmax, tA.fromArray(p).add(CENTER).distanceTo(H));
    const floorTaken = ext.floor.visible && S.crumbleT < 26;
    if (floorTaken) Dmax = Math.max(Dmax, PLATFORM.center.distanceTo(H) + PLATFORM.R);
    run = {
      sunSide: Math.sign(side.dot(U.uSunDir.value)) || 1,
      t: 0, hold: null, H, nose, P0: sh.pos.clone(), vel0, v, A, side, d0, dh: clamp(d0, 900, 1350), Dmax,
      yaw0: sh.yaw, yawAway: Math.atan2(-v.x, -v.z), camP: camera.position.clone(), camQ: camera.quaternion.clone(), fov0: camera.fov,
      done: new Set(), freeze: 0, burst: 0, burstK: 0, hudT: 0, floorTaken,
    };
    S.cl = run;
    S.mode = 'collapse';
    // nothing of the old search may speak again
    d.hush();
    for (const k of ['near', 'gate', 'stand', 'open', 'fell', 'climb']) S.told.add(k);
    S.told.delete('board'); S.hint = false;
    document.body.classList.add('is-cine');
    sfx.ship(false, 0, 0);
    sfx.unmake();
    if (floorTaken && S.crumbleT < 0) { S.crumbleT = 0.01; ext.floor.material.uniforms.uOrigin.value.copy(sh.pos).sub(PLATFORM.center); }
    disc.quaternion.setFromUnitVectors(tA.set(0, 0, 1), A);
    disc.position.copy(H);
    flash.position.copy(H);
    U.uAxis.value.copy(A);
    return true;
  }

  // ── the picture: everything is a function of the clock (so a shot can stand at any moment) ──
  const holeR = (tau) => {
    if (tau < 0) return 0;
    const form = R0 * (1 - Math.pow(1 - clamp(tau / T.formed, 0, 1), 3));
    const grow = (RMAX - R0) * Math.pow(sm(T.pull0, T.pull1, tau), 0.8);
    const evap = 1 - Math.pow(clamp((tau - T.evap) / (T.gone - T.evap), 0, 1), 2.2);
    return (form + grow) * evap;
  };
  const prog = (tau) => Math.pow(clamp((tau - T.pull0) / (T.pull1 - T.pull0), 0, 1), 1.7);

  function shipAt(t, out) {
    const r = run, tau = t - IMP;
    if (tau < 0) return out.copy(r.P0).addScaledVector(r.vel0, (1 - Math.exp(-2 * t)) / 2);
    // it turns and burns away to hold its distance; at the worst it is dragged in, then holds
    const D = lerp(r.d0, r.dh, sm(0.6, 5.5, tau)) - 55 * sm(6, 12, tau) * (1 - sm(12.6, 15, tau)) + (tau - T.gone > 0 ? (tau - T.gone) * 1.2 : 0);
    return out.copy(r.H).addScaledVector(r.v, D);
  }
  function yawAt(tau) {
    const r = run;
    if (tau < T.turn0) return lerpAngle(r.yaw0, r.yawAway, sm(0.7, 3.8, tau));
    return lerpAngle(r.yawAway, r.yawAway + Math.PI - 1e-3, sm(T.turn0, T.turn1, tau)); // it turns back to look at where it was
  }
  const shakeAt = (tau) => 0.5 * sm(0, 0.15, tau) * (1 - sm(0.2, 1.6, tau)) + 0.5 * sm(3, 12.5, tau) * (1 - sm(13.2, 13.6, tau)) + 1.4 * Math.exp(-Math.pow((tau - T.gone) * 4, 2));

  const camPos = v3(), camAt = v3(), shipP = v3(), prevP = v3(), shake = v3();
  function rig(t, tau, dt) { // the camera while the player holds nothing
    const r = run;
    shipAt(t, shipP);
    let fov = 48;
    if (tau >= T.wide0 && tau < T.wide1) { // a cut: far off to the side, the whole thing going down
      const k = (tau - T.wide0) / (T.wide1 - T.wide0);
      camPos.copy(r.H).addScaledVector(r.side, r.sunSide * (1750 - k * 200)).addScaledVector(r.A, 260 + k * 60).addScaledVector(r.v, 200);
      camAt.copy(r.H).addScaledVector(r.v, -160).addScaledVector(r.A, -90);
      fov = 34;
    } else {
      // over the ship's shoulder on a long lens: the ship small in the corner, the hole and what it eats filling the frame
      const k = sm(1, 14, tau);
      camPos.copy(shipP).addScaledVector(r.v, lerp(84, 62, k)).addScaledVector(r.side, lerp(30, 24, k)).addScaledVector(r.A, lerp(13, 10, k));
      camAt.copy(r.H).addScaledVector(r.side, -r.H.distanceTo(shipP) * 0.02).addScaledVector(r.A, -r.H.distanceTo(shipP) * 0.03);
      fov = lerp(34, 29, k);
    }
    const s = shakeAt(tau);
    if (s > 0.002) camPos.add(shake.set(Math.sin(S.t * 31) + Math.sin(S.t * 17.3), Math.sin(S.t * 23) + Math.sin(S.t * 13.7), Math.sin(S.t * 27.1)).multiplyScalar(s * 0.35));
    lookPose(camPos, camAt, rigQ);
    // from the player's own view into the rig, slowly
    const w = sm(0.25, 3.6, tau);
    camera.position.lerpVectors(r.camP, camPos, w);
    camera.quaternion.slerpQuaternions(r.camQ, rigQ, w);
    camera.fov = lerp(r.fov0, fov, w);
    // and from the rig into the ship's own camera, as control comes back
    const back = sm(T.turn0, T.turn1, tau);
    if (back > 0) {
      tA.copy(camera.position); camQ.copy(camera.quaternion); const f = camera.fov;
      S.camInit = false;
      d.shipCam(21, dt);
      camera.position.lerpVectors(tA, camera.position, back);
      camera.quaternion.slerpQuaternions(camQ, camera.quaternion, back);
      camera.fov = lerp(f, 50, back);
    }
    camera.updateProjectionMatrix();
  }

  function moveShip(t, tau, dt) {
    const sh = S.sh;
    prevP.copy(sh.pos);
    shipAt(t, sh.pos);
    if (dt > 0) sh.vel.subVectors(sh.pos, prevP).divideScalar(dt);
    if (sh.vel.length() * dt > 40) sh.vel.set(0, 0, 0); // a jump of the clock (seek), not motion
    sh.yaw = S.yaw = S.yawT = yawAt(tau);
    if (tau > T.turn0) S.pitch = S.pitchT = 0.04;
    sh.want = 0;
    sh.boost = sm(0.9, 1.9, tau) * (1 - sm(T.gone, T.gone + 1.6, tau));
    d.shipPhysics(dt);
  }

  // the hole on the screen, its disc, the strain wave
  function lens(H, R, k) {
    tA.copy(H).applyMatrix4(camera.matrixWorldInverse);
    if (tA.z > -1 || R <= 0) { FU.uLens.value.w = 0; return; }
    const th = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    tB.copy(H).project(camera);
    FU.uLens.value.set(tB.x * 0.5 + 0.5, tB.y * 0.5 + 0.5, (0.5 * R) / (-tA.z * th), k);
    tC.copy(U.uAxis.value).transformDirection(camera.matrixWorldInverse);
    const l = Math.hypot(tC.x, tC.y) || 1, sgn = tC.z >= 0 ? -1 : 1;
    FU.uDisc.value.set((sgn * tC.x) / l, (sgn * tC.y) / l, Math.abs(tC.z), FU.uLens.value.z * 7 / 1.0);
  }

  function world(t, tau) {
    const r = run;
    const R = holeR(tau), p = prog(tau);
    const reach = R * 2.6 * sm(0, T.formed, tau) + r.Dmax * 1.3 * p;
    const struck = tau >= 0, over = tau >= T.gone + 0.15;
    // the seed in flight
    const fl = clamp(t / IMP, 0, 1), e = Math.pow(fl, 1.35);
    seed.visible = wake.visible = !struck;
    if (!struck) {
      seed.position.lerpVectors(r.nose, r.H, e);
      const dc = camera.position.distanceTo(seed.position);
      seed.material.uniforms.uSize.value = Math.max(1.2, dc * 0.02);
      seed.material.uniforms.uK.value = sm(0, 0.08, t) * 1.4;
      seed.material.uniforms.uStreak.value = 0.4;
      tA.subVectors(r.H, r.nose).normalize();
      const len = Math.min(70, r.nose.distanceTo(seed.position));
      wake.position.copy(seed.position).addScaledVector(tA, -len / 2);
      wake.quaternion.setFromUnitVectors(tB.set(0, 1, 0), tA);
      wake.scale.set(Math.max(0.12, dc * 0.0016), len, Math.max(0.12, dc * 0.0016));
      wake.material.uniforms.uK.value = sm(0, 0.1, t) * 0.9;
    }
    // the strike: a flash, the swap to the twins, nothing is solid any more
    flash.visible = struck && tau < 1.2 || (tau > T.gone - 0.1 && tau < T.gone + 0.6);
    if (flash.visible) {
      const a = tau < 1.2 ? Math.exp(-tau * 5) : Math.exp(-Math.abs(tau - T.gone) * 9);
      flash.material.uniforms.uK.value = a * (tau < 1.2 ? 3 : 4);
      flash.material.uniforms.uSize.value = tau < 1.2 ? 60 + tau * 220 : 30 + Math.max(0, tau - T.gone) * 900;
      flash.material.uniforms.uStreak.value = tau < 1.2 ? 1 : 2.5;
    }
    shards.visible = struck && !over;
    for (const name of ['DiamondTop', 'DiamondBottom']) twin[name].rotation.copy(ext.parts[name].rotation);
    for (const m of Object.values(ext.parts)) m.visible = !struck;
    ext.gate.visible = !over;
    setGone(struck);
    debris.visible = disc.visible = struck && !over;
    U.uHole.value.set(r.H.x, r.H.y, r.H.z, struck && !over ? Math.max(R, 0.01) : 0);
    U.uPull.value.set(reach, 0.8 + 5.2 * Math.sqrt(p) + tau * 0.12, 0.55, 0);
    debris.material.uniforms.uDeb.value = sm(1.4, 3.5, tau);
    const discK = sm(0.8, 4.2, tau) * (0.55 + 0.9 * Math.sqrt(p)) * (1 - sm(T.evap, T.gone, tau));
    disc.material.uniforms.uK.value = discK;
    U.uPull.value.w = discK + (flash.visible ? flash.material.uniforms.uK.value * 0.6 : 0);
    disc.scale.setScalar(Math.max(R, 0.01));
    // what dies: the opening's light flickers out, the line stutters, then is drawn out and goes out
    const flick = (a, b) => (tau < a ? 1 : tau > b ? 0 : (Math.sin(tau * 53) * Math.sin(tau * 31.7) > -0.2 ? 1 : 0.15) * (1 - sm(a, b, tau)));
    const gateK = flick(0.25, 3.2);
    ext.gate.material.uniforms.uDie.value = gateK;
    ext.uGate.value *= gateK;
    ext.gateLight.intensity = orig.gateLight * gateK;
    U.uLine.value *= (tau < 0 ? 1 : 0.55 + 0.45 * flick(0.4, 99) + 0.6 * sm(3, 9, tau)) * (1 - sm(T.evap, T.gone, tau));
    // the hole lights the ship from behind: the old line light, moved
    ext.lineGlow.position.copy(r.H);
    ext.lineGlow.intensity = struck && !over ? discK * 3.2e4 : 0;
    // and everything that was only there because it was: what drifts, the shapes far off, the lit dust, the star
    ext.slabs.pull = struck ? { at: r.H, reach: reach * 2.4, gone: over, k: sm(0.6, 5, tau) } : null;
    U.uFar.value = 1 - sm(3, 11, tau);
    U.uHaze.value = 1 - sm(T.gone - 0.3, T.gone + 2.6, tau);
    if (ext.floor.material.uniforms.uMirror) ext.floor.material.uniforms.uMirror.value.w = struck ? 0 : orig.mirror;
    U.uFogDensity.value = orig.fog * (1 - 0.6 * sm(0, 3, tau));   // the air clears: you see all of it go
    ext.sky.material.uniforms.uStars.value = 1 - sm(T.gone + 1, T.fail0 - 1, tau) * 0.92;
    // the lens follows the seed in flight, then is the hole
    if (!struck) lens(seed.position, Math.max(0.6, camera.position.distanceTo(seed.position) * 0.004), 0.85);
    else if (!over) lens(r.H, R, R > 0.05 ? (tau < T.evap ? 1 : 1 + 2.2 * sm(T.evap, T.gone, tau)) : 0);
    else FU.uLens.value.w = 0;
    FU.uRipple.value = tau > T.gone && tau < T.gone + 3 ? (tau - T.gone) * 0.75 : 0;
    if (tau > T.gone && FU.uLens.value.w === 0) { tB.copy(r.H).project(camera); FU.uLens.value.x = tB.x * 0.5 + 0.5; FU.uLens.value.y = tB.y * 0.5 + 0.5; }
    // the floor goes too, if it was still there
    if (r.floorTaken && over) S.crumbleT = Math.max(S.crumbleT, 30);
  }

  function fail(f, dt) { // the program comes apart
    const r = run;
    if (Math.random() < dt * (0.6 + f * 5)) { r.burst = 0.08 + Math.random() * 0.35; r.burstK = 0.25 + Math.random() * 0.75; }
    r.burst -= dt;
    FU.uGlitch.value = clamp(Math.pow(f, 1.6) * 0.75 + (r.burst > 0 ? r.burstK * (0.3 + f) : 0), 0, 1);
    // frames hang and jump: we just do not draw them (a flag, so the hitch probe can tell)
    if (r.freeze > 0) r.freeze--;
    else if (Math.random() < dt * f * 4) r.freeze = 2 + ((Math.random() * (4 + f * 14)) | 0);
    S.stutter = r.freeze > 0;
    // the controls stop answering
    if (Math.random() < f * 1.6) keys.clear();
    S.yawT = lerp(S.yawT, S.yaw, clamp(f * 1.8, 0, 1));
    S.pitchT = lerp(S.pitchT, S.pitch, clamp(f * 1.8, 0, 1));
    // the ship flickers out
    const on = f < 0.3 || (f < 0.85 && Math.random() > (f - 0.3) * 1.3);
    ship.hull.scale.setScalar(on ? 1 : 1e-4);
    ship.legsGroup.visible = on;
  }

  // main's HUD writes at 10 Hz; these are written every frame after it, so only the void's own values ever show
  const shown = { dd: [], dt: [], prompt: null, wm: null, tx: null };
  const put = (el, v, html) => { if (v !== null && (html ? el.innerHTML : el.textContent) !== v) { if (html) el.innerHTML = v; else el.textContent = v; } };
  function readouts(tau, dt) {
    const r = run;
    hud.dd.forEach((e, i) => put(e, shown.dd[i] ?? null));
    hud.dt.forEach((e, i) => put(e, shown.dt[i] ?? null));
    put(hud.prompt, shown.prompt, true);
    put(hud.wm, shown.wm, true);
    put(hud.tx, shown.tx);
    r.hudT -= dt;
    if (r.hudT > 0) return;
    r.hudT = tau < T.fail0 ? 0.1 : 1 / 12;
    const f = clamp((tau - T.fail0) / (T.black - T.fail0), 0, 1);
    const sig = `${(0.0041 * (1 - sm(T.ctrl, T.fail0, tau)) + Math.random() * 0.0001 * (1 - f)).toFixed(4)} Hz`;
    const vals = ['—', '—', sig], labels = ['Dist', ...orig.dt.slice(1)];
    const p = f * 1.3, drop = Math.max(0, f - 0.35) * 1.6;
    shown.dd = vals.map((v) => (f > 0 ? corrupt(v, p * 1.4, drop) : v));
    shown.dt = labels.map((v) => (f > 0.15 ? corrupt(v, p, drop) : v));
    if (f > 0) {
      shown.prompt = corruptHtml(hud.prompt.dataset.h ?? '', p, drop);
      shown.wm = f > 0.92 ? '' : corruptHtml(orig.wm, f > 0.45 ? p * 0.6 : 0, Math.max(0, f - 0.55) * 1.8);
      if (r.done.has('index')) shown.tx = corrupt('Location index: null entry', p * 0.8, drop);
    }
    readouts(tau, 0); // and show them now
  }

  const once = (k, fn) => { if (!run.done.has(k)) { run.done.add(k); fn(); } };
  function frame(dt) {
    if (!run) return;
    if (run.hold === null) run.t += dt;
    else run.t = run.hold;
    const t = run.t, tau = t - IMP;
    if (tau >= 0) once('strike', () => sfx.implode(T.gone - Math.max(tau, 0)));
    if (S.mode === 'collapse') {
      moveShip(t, tau, dt);
      rig(t, tau, dt);
      if (tau >= T.ctrl) { // the void: it is yours again, and there is nowhere to go
        S.mode = 'ship';
        S.camInit = true;
        document.body.classList.remove('is-cine');
      }
    }
    world(t, tau);
    if (tau >= T.ctrl) readouts(tau, dt);
    if (tau >= T.notice) once('notice', () => d.tx('No structure on record', 5));
    if (tau >= T.fail0 + 1.5) once('index', () => d.tx('Location index: null entry', Infinity));
    if (tau >= T.fail0 && tau < T.black) {
      once('fail', () => sfx.fail(T.black - T.fail0));
      fail((tau - T.fail0) / (T.black - T.fail0), dt);
    }
    if (tau >= T.black) {
      once('black', () => {
        FU.uGlitch.value = 0; S.stutter = false; run.freeze = 0;
        S.mode = 'null';
        hud.root.style.opacity = '0';
        END[0].textContent = 'Nothing exists.'; END[1].textContent = 'Perhaps nothing ever did.'; END[2].textContent = 'Null entry';
        document.body.classList.add('is-free'); // the cursor back, for the last button
        if (document.pointerLockElement) document.exitPointerLock();
      });
      FU.uFade.value = 1;
      endEl.classList.toggle('on', tau >= T.word1);
      endEl.classList.toggle('s1', tau >= T.word1 && tau < T.card - 1);
      endEl.classList.toggle('s2', tau >= T.word2 && tau < T.card - 0.6);
      endEl.classList.toggle('s3', tau >= T.card);
      if (tau >= T.word2) once('last', () => sfx.last());
    } else if (tau >= T.fail0) FU.uFade.value = Math.max(FU.uFade.value, sm(T.black - 0.6, T.black, tau));
  }

  function reset() {
    ext.slabs.pull = null; U.uFar.value = U.uHaze.value = 1;
    if (ext.floor.material.uniforms.uMirror) ext.floor.material.uniforms.uMirror.value.w = orig.mirror;
    run = null; S.cl = null; S.stutter = false;
    setGone(false);
    shards.visible = false;
    fx.forEach((o) => { o.visible = false; });
    for (const m of Object.values(ext.parts)) m.visible = true;
    ext.gate.visible = true;
    ext.gate.material.uniforms.uDie.value = 1;
    ext.gateLight.intensity = orig.gateLight;
    ext.lineGlow.position.copy(CENTER);
    ext.sky.material.uniforms.uStars.value = 1;
    U.uHole.value.set(0, 0, 0, 0); U.uPull.value.set(0, 0, 0, 0); U.uFogDensity.value = orig.fog;
    FU.uLens.value.set(0, 0, 0, 0); FU.uDisc.value.set(0, 0, 0, 0); FU.uRipple.value = 0; FU.uGlitch.value = 0;
    ship.hull.scale.setScalar(1); ship.legsGroup.visible = true;
    hud.root.style.opacity = '';
    Object.assign(shown, { dd: [], dt: [], prompt: null, wm: null, tx: null });
    if (S.mode !== 'boot') d.hush(); // the last transmission and the broken prompt go too
    delete hud.prompt.dataset.h;
    hud.wm.innerHTML = orig.wm;
    hud.dt.forEach((e, i) => { e.textContent = orig.dt[i]; });
    END.forEach((e, i) => { e.textContent = orig.end[i]; });
    aimT = -1; aimOk = null;
  }

  return {
    tris,
    fire,
    frame,
    reset,
    gone: () => !!run && run.t >= IMP,
    active: () => !!run,
    // Esc: the collapse's sound is scheduled on the audio clock, so it stops with the picture
    pause(on) { if (run) sfx.hold(on); },
    // the HUD asks (10 times a second) whether F would do anything here
    prompt() {
      if (S.mode !== 'ship' || run || S.sh.land > 0.5) return '';
      aimOk = aim();
      return aimOk ? '<span><b>F</b>Unmake</span>' : '';
    },
    skip: () => !!run && (run.freeze > 0 || (S.mode === 'null' && run.t - IMP > T.black + 0.5)),
    // verification: stand the clock at tau seconds after the strike (hold keeps it there); stage() names the moments
    seek(tau, hold = true) { if (!run) return; run.t = tau + IMP; run.hold = hold ? run.t : null; },
    stage: (name, x = 0) => ({ fire: -0.5, hole: 2.2, implode: T.pull0 + (T.pull1 - T.pull0) * x, void: T.notice + 1, fail: T.fail0 + (T.black - T.fail0) * 0.5, card: T.card + 1.5, t: x })[name],
  };
}
