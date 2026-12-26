// The instrument on the summit: a copper mast, a sail of dusted crystal, and two balls of glass held out on rods.
// Each ball holds a planet (worlds.js), upside down, and you can walk into it. It stands on a landing: a slab the shape
// of everything else here, square on its corner, flared out of the point of the structure at the angle the point has.
// It hangs in the structure's group, so it goes where that goes; in the collapse it is drawn in by the same pull, before
// the stone under it is (uHole, uPull), and while isGone() there is no instrument: nothing to stand on, nothing to enter.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, CENTER, COLLAPSE_GLSL, isGone } from './exterior.js';
import { NOISE, SKY, FOG, SHADOW, LAMP } from './glsl.js';
import { BALL_R, glassMat } from './worlds.js';

const TIP = 500, R0 = 18.5, BX = 13, BY = 3.6;                    // structure-local: the deck's height, its half diagonal; the balls
const BALLS = [new THREE.Vector3(-BX, TIP + BY, 0), new THREE.Vector3(BX, TIP + BY, 0)];
// how far out the landing reaches at a height (the same measure as structureRadius: |x| + |z|)
const slabR = (y) => (y > TIP || y < TIP - 11.7 ? 0 : y > TIP - 2.6 ? R0 : R0 - (TIP - 2.6 - y) * 0.98);
export const apexRadius = (y) => (isGone() ? 0 : slabR(y));

const VERT = (extra, body) => /* glsl */ `
${COLLAPSE_GLSL}
${extra} varying vec3 vW; varying vec3 vN; varying vec3 vL;
void main(){
  vL = position; ${body}
  vec3 W = (modelMatrix * vec4(position, 1.)).xyz, N = normalize(mat3(modelMatrix) * normal);
  if (uHole.w > 0.) { float heat; pull(W, N, W, vec3(2.3, .5, .5), heat); }   // lighter than the stone: it goes first
  vW = W; vN = N; gl_Position = projectionMatrix * viewMatrix * vec4(W, 1.);
}`;
const METAL = /* glsl */ `
${NOISE}${SKY}${FOG}${SHADOW}${LAMP}
varying vec3 vW; varying vec3 vN; varying vec3 vL; varying float vK;
void main(){
  vec3 V = uCamPos - vW; float dist = length(V); V /= dist; vec3 N = normalize(vN); vec3 p = vL; float fw = length(fwidth(p));
  float cu = step(.5, vK), top = (1. - cu) * step(.9, N.y), r1 = abs(p.x) + abs(p.z), near = 1. - smoothstep(.06, .35, fw);
  float n = vnoise(p * vec3(.5, 1.6, .5)) * .6 + vnoise(p * 2.7) * .4, fine = vnoise(p * vec3(9., 30., 9.));
  // the deck: plates laid square to its edges, a ring let into it round each ball, a line of copper along the edge
  vec2 q = vec2(p.x + p.z, p.x - p.z) * .70711; float w = .014 + fw * .7;
  vec2 j = abs(fract(q / 7.05 + .5) - .5) * 7.05; float seam = (1. - smoothstep(w, w * 2., min(j.x, j.y))) * top;
  float b1 = length(p.xz - vec2(-${BX}., 0.)), b2 = length(p.xz - vec2(${BX}., 0.)), m = length(p.xz);
  float inlay = 0.; for (int i = 0; i < 3; i++) inlay = max(inlay, 1. - smoothstep(w, w * 1.8, min(abs(min(b1, b2) - 3.15 - float(i) * .45), abs(m - 1.5 - float(i) * .35))));
  inlay = max(inlay, 1. - smoothstep(.10 + fw, .12 + fw * 2., abs(r1 - ${(R0 - 0.7).toFixed(2)}))) * top;
  float k = max(cu, inlay);
  N = normalize(N + (vnoiseD(p * 1.7).xyz * .05 + vec3(fine - .5, 0., .5 - fine) * .05) * near);
  float pl = hash13(vec3(floor(q / 7.05 + .5), 3.));
  vec3 F0 = mix(vec3(.105, .072, .055) * (.35 + .9 * n) * (.75 + .5 * pl), vec3(1., .52, .29) * (.7 + .5 * n), k), al = mix(vec3(.014, .011, .0095) * (.6 + .8 * n), vec3(.03, .013, .007), k);
  float sh = sunShadow(vW, N), nl = max(dot(N, uSunDir), 0.) * sh; vec3 H = normalize(uSunDir + V), R = reflect(-V, N), sunC = vec3(1., .905, .79) * 5.2;
  float fr = pow(1. - max(dot(N, V), 0.), 5.), gl = mix(26., 90., k);
  vec3 F = F0 + (1. - F0) * fr * .5;
  vec3 col = al * (sunC * nl + hazeBase(normalize(N + uSunDir * .25)) * 3.4 + vec3(.03));
  col += F * (hazeBase(R) * 1.5 + vec3(.47, .305, .185) * pow(max(dot(R, vec3(-.560, .600, -.571)), 0.), 6.) * .7 * uHaze + vec3(.006));
  col += sunC * F * sh * smoothstep(-.02, .1, dot(N, uSunDir)) * pow(max(dot(N, H), 0.), gl) * .30;
  col *= 1. - seam * .8;
  col += F0 * cu * sunC * pow(max(1. - abs(dot(N, V)), 0.), 3.) * .10 * uHaze;                        // drawn wire: a line of light down each side
  // the light that comes out of the glass
  vec3 A = vec3(-${BX}., ${(TIP + BY).toFixed(1)}, 0.) - p, B = vec3(${BX}., ${(TIP + BY).toFixed(1)}, 0.) - p; float da = dot(A, A), db = dot(B, B); A /= sqrt(da); B /= sqrt(db);
  vec3 ca = vec3(1., .30, .07) * 5.0 / (4. + da), cb = vec3(.80, .070, .018) * 3.0 / (4. + db);
  col += ca * (al * 5. * max(dot(N, A) + .1, 0.) + F0 * .55 * pow(max(dot(R, A), 0.), 7.)) + cb * (al * 5. * max(dot(N, B) + .1, 0.) + F0 * .55 * pow(max(dot(R, B), 0.), 7.));
  col += (al * 3. + F0 * .2) * lampLight(vW, N, V, .8, 30.);
  gl_FragColor = vec4(applyFog(col, vW), 1.);
}`;
const SAIL = /* glsl */ `
${NOISE}${SKY}
uniform vec3 uCamPos; uniform float uTime; varying vec3 vW; varying vec3 vN; varying vec3 vL; varying vec3 vB;
// grains: one to a cell, a cell always a few pixels wide, each with a facet of its own
vec3 grains(vec2 uv, float px, float dens, vec3 V, float k){
  float lv = max(log2(px * 4. / .07), 0.), l0 = floor(lv); vec3 a = vec3(0.);
  for (int i = 0; i < 2; i++){ float l = l0 + float(i), s = .07 * exp2(l); vec2 g = uv / s, id = floor(g); float h = hash13(vec3(id, l + k)), h2 = hash13(vec3(id, l + k + 9.));
    float r = length((fract(g) - .3 - .4 * vec2(h2, fract(h * 57.))) * s) / px, f = pow(.5 + .5 * sin(h2 * 40. + dot(V, vec3(31., 23., 27.)) + uTime * .3), 6.);
    a += mix(vec3(1., .60, .34), vec3(.72, .86, 1.), step(.68, fract(h2 * 7.))) * step(1. - dens, h) * smoothstep(1.5, .3, r) * (.25 + 2.6 * f) * (i == 0 ? 1. - fract(lv) : fract(lv)); }
  return a;
}
void main(){
  vec3 V = normalize(uCamPos - vW), N = normalize(vN); if (dot(N, V) < 0.) N = -N;
  float px = max(length(fwidth(vL)) * .6, 1e-3), e = min(vB.x, min(vB.y, vB.z)), w = fwidth(e) + 1e-5;
  // clear crystal, cut in a few long planes, faintly smoky: what is behind it is seen through it, bent, a little differently in each plane
  float pl = floor(vB.y * 3.2 + vB.x * 1.7 + .35 * sin(vB.z * 5.)), f1 = fract(vB.y * 3.2 + vB.x * 1.7 + .35 * sin(vB.z * 5.)), h = hash13(vec3(pl, 3., 1.));
  float nz = vnoise(vL * .55 + 4.), nz2 = vnoise(vL * vec3(1.9, .7, 1.));
  vec3 M = normalize(N + vec3(h - .5, hash13(vec3(pl, 7., 2.)) - .5, 0.) * .34 + vec3(nz - .5, nz2 - .5, 0.) * .16);
  vec3 d = refract(-V, M, 1. / 1.35), dr = refract(-V, M, 1. / 1.32), db = refract(-V, M, 1. / 1.39);
  vec3 col = vec3(voidSky(dr).r, voidSky(d).g, voidSky(db).b) * mix(vec3(.66, .70, .74), vec3(.90, .90, .88), nz);
  float back = pow(max(dot(-V, uSunDir), 0.), 3.), fr = pow(1. - max(dot(N, V), 0.), 3.), crust = exp(-e * 46.), edge = smoothstep(max(.004, w * 1.4), 0., e);
  col = mix(col, hazeBase(reflect(-V, M)) * 1.3, .05 + .7 * fr);
  col += vec3(.05, .06, .075) * smoothstep(.035, .0, min(f1, 1. - f1)) * (.3 + back);                          // where two planes meet
  col *= 1. - .30 * smoothstep(.12, .0, e);                                                                 // thick at the rim: it takes light, and the crust sits on it
  vec3 g = grains(vL.xy, px, .012 + .72 * crust + .05 * smoothstep(.80, 1., vB.y) , V, 1.);
  col += g * (.12 + 1.15 * crust + .3 * back) + vec3(1.1, .62, .36) * edge * (.8 + .5 * back);
  float base = exp(-vB.x * 40.);                                                    // its lower edge burns blue-white, as the light goes along it
  col += vec3(.75, .92, 1.25) * base * smoothstep(.15, 1., vB.z) * 1.5;
  gl_FragColor = vec4(col * mix(1., uHaze, .5), .93);
}`;
// points of light with a lens on them: never smaller than a pixel or two, so from the ground the thing is a jewel
const FLARE_V = /* glsl */ `
${COLLAPSE_GLSL}
uniform float uPxW, uTime; uniform vec3 uCamPos; attribute vec4 aP; attribute vec4 aC; attribute vec4 aS; varying vec2 vQ; varying vec3 vC; varying vec2 vS;
void main(){
  vec3 W = (modelMatrix * vec4(aP.xyz, 1.)).xyz, N = vec3(0., 1., 0.); if (uHole.w > 0.) { float heat; pull(W, N, W, vec3(2.3, .5, .5), heat); }
  vec3 V = uCamPos - W; float d = length(V); W += V / d * aS.z; d = max(d - aS.z, .1);
  float size = max(aP.w, d * uPxW * aC.w), tw = .72 + .28 * sin(uTime * (1.1 + fract(aS.w * 7.) * 2.) + aS.w * 40. + dot(V / d, vec3(60., 44., 52.)));
  if (aS.w > 1.) { tw = pow(max(sin(aS.w * 40. + dot(V / d, vec3(95., 70., 83.))), 0.), 14.) * 2.4; size *= .4 + tw * .4; }   // a facet: it catches the light from one place only
  if (aS.z > 2.) tw *= smoothstep(1., 4.5, d);          // the glint on a ball is not there for an eye inside it
  if (aS.z > 3.) tw *= smoothstep(120., 420., d);
  vQ = position.xy; vC = aC.rgb * tw; vS = aS.xy;
  vec4 mv = viewMatrix * vec4(W, 1.); mv.xy += position.xy * size * vec2(1. + aS.x * 5., 1. + aS.y * 5.); gl_Position = projectionMatrix * mv;
}`;
const FLARE_F = /* glsl */ `
uniform float uHaze; varying vec2 vQ; varying vec3 vC; varying vec2 vS;
void main(){ vec2 k = 1. + vS * 5., q = vQ * k; float r = length(q), c = exp(-r * r * 14.) * 2.2 + exp(-r * 3.6) * .22;
  float h = step(.01, vS.x) * exp(-abs(q.y) * 22.) * pow(1. - abs(vQ.x), 3.) * .8 + step(.01, vS.y) * exp(-abs(q.x) * 26.) * pow(1. - abs(vQ.y), 4.) * .45;
  gl_FragColor = vec4((vC * c + mix(vC, vC.zyx * vec3(.8, .9, 1.4), .35) * h) * smoothstep(1., .8, max(abs(vQ.x), abs(vQ.y))) * uHaze, 1.); }`;

export function makeApex(ext) {
  const group = new THREE.Group(); group.name = 'apex';
  const V = (x, y, z) => new THREE.Vector3(x, y, z), parts = [], beads = [];
  const put = (g, k) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); g.setAttribute('aK', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(k), 1)); parts.push(g); };
  const flat = (g) => { g = g.toNonIndexed(); g.computeVertexNormals(); return g; };
  const rod = (a, b, r, n = 7) => { const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), n, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); put(g, 1); };
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // light: position + size, colour + least size in pixels, streaks (across, up), toward the eye, phase
  const light = (p, size, c, px, h = 0, v = 0, pushTo = 0) => beads.push([p.x, p.y, p.z, size, ...c, px, h, v, pushTo, rnd()]);
  const EMB = [1.0, 0.34, 0.12], COP = [0.75, 0.42, 0.22], ICE = [0.9, 1.05, 1.35];

  // the landing
  put(flat(new THREE.CylinderGeometry(R0, R0, 2.6, 4, 1)).translate(0, TIP - 1.3, 0), 0);
  put(flat(new THREE.CylinderGeometry(R0, slabR(TIP - 11.69), 9.1, 4, 1, true)).translate(0, TIP - 2.6 - 4.55, 0), 0);
  // the mast: two thin rods, ticked like a scale, beads of light down it
  const M = TIP + 24;
  for (const x of [-0.34, 0.34]) rod(V(x, TIP - 1, 0), V(x * 0.6, M, 0), 0.055, 9);
  for (let y = 1.5; y < 23; y += 1.45 + rnd() * 0.8) { const l = rnd() < 0.25 ? 2.1 : 0.75; rod(V(-l, TIP + y, 0), V(rnd() < 0.3 ? l : 0.4, TIP + y, 0), 0.018, 5); light(V(-l, TIP + y, 0), 0.10, COP, 0.55); }
  for (let y = 0.4; y < 24; y += 0.55) light(V(rnd() < 0.6 ? -0.3 : 0.3, TIP + y, 0.12), 0.06 + rnd() * 0.07, rnd() < 0.8 ? COP : ICE, 0.5);
  for (const [y, s] of [[8.2, 0.34], [11.4, 0.42], [14.6, 0.7], [17.2, 0.42], [20, 0.36]]) light(V(0, TIP + y, 0), s, [1.7, 0.36, 0.12], 0.9, s > 0.6 ? 2 : 0, 0, 0.3);
  rod(V(0, TIP - 0.5, 0), V(0, TIP + 0.16, 0), 0.95, 48); rod(V(0, TIP, 0), V(0, TIP + 0.55, 0), 0.52, 48); rod(V(0, M - 0.4, 0), V(0, M + 0.5, 0), 0.5, 8);
  // the arms: three rods a side, through the glass and out, knobs at the ends
  for (const s of [-1, 1]) for (const h of [-0.55, 0, 0.55]) {
    const y = TIP + BY + 2.1 + h; // over the head of whoever walks in
    rod(V(s * 0.3, y, 0), V(s * 19.4, y, 0), 0.026, 6);
    put(new THREE.SphereGeometry(0.11, 12, 10).translate(s * 19.4, y, 0), 1); light(V(s * 19.4, y, 0), 0.32, h ? COP : ICE, 0.7, h ? 0 : 1, 0, 0.25);
    for (let x = 0.9; x < 19; x += 0.62) if (Math.abs(x - BX) > 2.5) light(V(s * x, y, 0), 0.05 + rnd() * 0.05, COP, 0.45);
  }
  for (const s of [-1, 1]) for (const x of [0.62, 18.8]) rod(V(s * x, TIP + BY + 1.5, 0), V(s * x, TIP + BY + 2.7, 0), 0.03, 6);
  // the glass: a glint on each, always on the side you see, and what is inside it glowing through
  BALLS.forEach((b, i) => { light(V(b.x - 1.5, b.y + 1.75, 0), 0.34, ICE, 0.9, 2, 1, 2.6); light(V(b.x, b.y + 2.7, 0), 4.4, i ? [1.5, 0.10, 0.03] : [1.9, 0.62, 0.13], 5.5, 0, 0, 3.6); });
  // the sail
  const A = V(-0.4, TIP + 46, 0), B = V(0.8, TIP + 24.6, 0), D = V(-16.5, TIP + 23, 0);
  light(D, 1.5, [1.9, 2.3, 3.0], 2.6, 7, 1.6); light(D.clone().lerp(B, 0.22), 0.8, [1.0, 1.4, 2.1], 1.2, 5); light(A, 0.5, ICE, 1.1, 1, 0); light(B, 0.35, COP, 0.8);
  // facets in the crust that flash and go as you move
  for (let i = 0; i < 26; i++) { const [a, b] = i % 3 ? [A, D] : [A, B]; light(a.clone().lerp(b, rnd()), 0.7, rnd() < 0.6 ? ICE : [1.5, 0.95, 0.55], 1.3, 2, 1.2); beads[beads.length - 1][11] += 1; }

  const metal = mergeGeometries(parts), mm = (vs, fs, o) => new THREE.ShaderMaterial({ uniforms: { ...U, uPxW: ext.portal.u.uPxW, ...(o?.u ?? {}) }, vertexShader: vs, fragmentShader: fs, ...(o?.m ?? {}) });
  const body = new THREE.Mesh(metal, mm(VERT('attribute float aK; varying float vK;', 'vK = aK;'), METAL)); body.castShadow = true; group.add(body);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute([...A.toArray(), ...D.toArray(), ...B.toArray()], 3));
  sg.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); sg.setAttribute('aB', new THREE.Float32BufferAttribute([1, 0, 0, 0, 0, 1, 0, 1, 0], 3));
  const sail = new THREE.Mesh(sg, mm(VERT('attribute vec3 aB; varying vec3 vB;', 'vB = aB;'), SAIL, { m: { side: THREE.DoubleSide, transparent: true, depthWrite: false, premultipliedAlpha: true } })); sail.renderOrder = 4; group.add(sail);
  const ballG = new THREE.SphereGeometry(BALL_R, 64, 40), yaws = [];
  BALLS.forEach((b, i) => {
    const u = { ...U, uKind: { value: i + 1 }, uHost: { value: 0 }, uYaw: { value: 0 }, uWalk: { value: new THREE.Vector4(1, 0, 0, 0) }, uSun: U.uSunDir, uSunC: { value: new THREE.Vector3(5.2, 4.7, 4.1) } };
    const m = new THREE.Mesh(ballG, glassMat(VERT('', ''), u)); m.position.copy(b); m.frustumCulled = false; group.add(m); yaws.push(u.uYaw);
  });
  const fg = new THREE.InstancedBufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); fg.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [n, o] of [['aP', 0], ['aC', 4], ['aS', 8]]) fg.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(beads.flatMap((b) => b.slice(o, o + 4))), 4));
  fg.instanceCount = beads.length;
  const flares = new THREE.Mesh(fg, mm(FLARE_V, FLARE_F, { m: { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } })); flares.renderOrder = 5; group.add(flares);
  for (const o of group.children) o.frustumCulled = false;
  ext.structure.add(group);

  const p = new THREE.Vector3(), c = new THREE.Vector3().copy(CENTER);
  const api = {
    group, deck: CENTER.y + TIP, beads: beads.length,
    here: () => !isGone(),
    // world height of the landing under p, or null
    ground: (q) => (!isGone() && Math.abs(q.x - c.x) + Math.abs(q.z - c.z) < R0 && q.y > api.deck - 3 ? api.deck : null),
    ball: (n, out) => out.copy(BALLS[n - 1]).add(c),
    // which ball is within r of a body standing on the landing: 1, 2, or 0
    near(q, r) { if (isGone() || Math.abs(q.y - api.deck) > 1.5) return 0; for (let i = 0; i < 2; i++) if (Math.hypot(q.x - c.x - BALLS[i].x, q.z - c.z) < r) return i + 1; return 0; },
    exit: (n, out) => out.set(c.x + BALLS[n - 1].x * 0.5, api.deck, c.z - 5.6),   // out of the glass, on the side of the star
    yawU: (n) => yaws[n - 1],
    inGlass(q) { if (isGone()) return false; for (const b of BALLS) if (Math.hypot(q.x - c.x - b.x, q.y - c.y - b.y, q.z - c.z - b.z) < BALL_R + 0.35) return true; return false; }, // for the camera
    keepOut(q) { if (isGone() || q.y < api.deck - 0.5 || q.y > api.deck + 24) return; const x = q.x - c.x, z = q.z - c.z, d = Math.hypot(x, z); if (d < 1.35 && d > 1e-3) { q.x = c.x + x * 1.35 / d; q.z = c.z + z * 1.35 / d; } },
    // the hull against it (structure space, like pushOutOfStructure): moves L out, true if it had to
    push(L, m) {
      if (isGone() || L.y < TIP - 16 || L.y > TIP + 50) return false;
      const l1 = Math.abs(L.x) + Math.abs(L.z), R = L.y < TIP ? slabR(Math.min(L.y + m, TIP)) : 0;
      if (R && l1 < R + m) { const s = (R + m) / Math.max(l1, 1e-3); L.x *= s; L.z *= s; return true; }
      const r = Math.hypot(L.x, L.z); if (L.y >= TIP && r < m) { const s = m / Math.max(r, 1e-3); L.x *= s; L.z *= s; return true; }
      for (const b of BALLS) { p.subVectors(L, b); const d = p.length(); if (d < BALL_R + m * 0.8) { p.setY(Math.max(p.y, 0)).setLength(BALL_R + m * 0.8); L.copy(b).add(p); return true; } }
      return false;
    },
    clear: (q, r) => { p.subVectors(q, c); return isGone() || Math.abs(p.y - TIP) > 12 || (Math.hypot(p.x, p.z) > r && BALLS.every((b) => Math.hypot(p.x - b.x, p.z - b.z) > r + BALL_R)); },
    update(camera, entering) {
      // in the collapse: there until the pull has all of it
      const H = U.uHole.value; group.visible = !isGone() || (H.w > 0 && U.uPull.value.x * 1.99 < p.set(c.x, api.deck, c.z).distanceTo(H) * 1.25);
      if (!entering) for (let i = 0; i < 2; i++) yaws[i].value = Math.atan2(-(c.x + BALLS[i].x - camera.position.x), -(c.z - camera.position.z)); // whichever side you come from, it is looking at you
    },
  };
  return api;
}
