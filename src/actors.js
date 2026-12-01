import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { NOISE, SKY } from './glsl.js';

const UP = new THREE.Vector3(0, 1, 0), ZAX = new THREE.Vector3(0, 0, 1), QI = new THREE.Quaternion();
const ease = (x) => x * x * (3 - 2 * x);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const sstep = (a, b, x) => ease(clamp((x - a) / (b - a), 0, 1));
const rng = ((s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(1873);

// ── The ship: a relic, not a vehicle. ──────────────────────────────────────────────────
// A raw diamond with a red light inside, held in a shell of white marble plates that do not touch:
// each plate floats a few centimetres from the next, the light leaks through the seams, and each one
// hangs on its own spring, so the stone lags, banks and settles a moment after the ship does.
// Raw octahedral crystals grow out through the seams: at the three corners and down the keel.
// Under boost the plates part into a dart: the nose reaches forward, the rear opens like petals
// around the torch, three rings slide out to hold the torch.
export const SHIP_K = 1.55; // everything below is drawn at 1 and set in a body scaled by this

// ── marble: Calacatta-white, veins that flow across plates (object space, domain-warped), honed faces
// next to chisel-cut ones, and light from the core coming through the thin edges, darker where the veins are.
const MARBLE_VERT_HEAD = (plates, np) => /* glsl */ `
varying vec3 vRest; varying vec4 vInfo; varying float vApp;
${plates ? `attribute vec4 aInfo; uniform mat4 uPM[${np}]; uniform vec4 uPA[${np}];` : 'uniform float uVeinK;'}`;
const MARBLE_FRAG_HEAD = /* glsl */ `
${NOISE}
uniform vec3 uSunDir; uniform float uSeam, uRed;
varying vec3 vRest; varying vec4 vInfo; varying float vApp;`;
const MARBLE_COLOR = /* glsl */ `
  // dissolve: the stone burns in from noise as a plate locks into place
  float dn = fbm3(vRest * 2.3 + vInfo.x * 7.1);
  float th = vApp * 1.3 - .15;
  if (dn > th) discard;
  float burn = smoothstep(.05, 0., th - dn) * step(vApp, .999);
  vec3 q = vRest * vec3(.42, .7, .36);
  vec3 wq = vec3(fbm3(q * .9 + 1.7), fbm3(q * .9 + 9.2), fbm3(q * .9 + 4.4));
  float n1 = fbm(q * .8 + wq * 1.3);
  float n2 = fbm3(q * 2.6 + wq * 2.2 + 5.);
  float w1 = max(.02, fwidth(n1) * 1.5), w2 = max(.006, fwidth(n2) * 1.5);
  float vein = (1. - smoothstep(0., w1, abs(n1 - .5))) * smoothstep(.2, .5, fbm3(q * 1.7 + 8.));   // veins come and go
  vein = max(vein, (1. - smoothstep(0., w1 * 3., abs(n1 - .5))) * .25);
  float halo = 1. - smoothstep(0., .09, abs(n1 - .5));
  float fine = (1. - smoothstep(0., w2, abs(n2 - .5))) * .3 * smoothstep(.35, .65, fbm3(q * 2.1 + 2.));
  // hairline crazing that only reads up close: what tells stone from plaster at arm's length
  float n3 = vnoise(vRest * 3.1 + wq * 3.);
  fine = max(fine, (1. - smoothstep(0., max(.01, fwidth(n3) * 1.2), abs(n3 - .5))) * .45 * smoothstep(.4, .7, wq.y));
  float cloud = fbm3(vRest * 1.9 + 3.);
  vec3 stone = mix(vec3(.72, .70, .675), vec3(.9, .885, .86), smoothstep(.28, .72, cloud));
  stone = mix(stone, vec3(.74, .63, .48), halo * .28);        // the gold that stains round a Calacatta vein
  stone = mix(stone, vec3(.36, .35, .345), max(vein * .85, fine));
  diffuseColor.rgb = stone;
  float veinAll = max(vein, fine);`;
const MARBLE_ROUGH = /* glsl */ `
  float honed = vInfo.z;
  roughnessFactor = mix(.66 + cloud * .2, .16 + vein * .12, honed);`;
const MARBLE_NORMAL = /* glsl */ `
  {
    // chisel and pitting on the raw faces; honed faces stay a mirror
    float amp = (1. - honed) * .03;
    vec3 cq = vRest * 4.; float H = (abs(vnoise(cq) - .5) * 1.4 + vnoise(vRest * 30.) * .25) * amp;  // ridged: chisel strokes, not bumps
    vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
    float dhx = dFdx(H), dhy = dFdy(H);
    vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
    float det = dot(dpx, r1);
    vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
    normal = normalize(abs(det) * normal - grad);
  }`;
const MARBLE_EMIT = /* glsl */ `
  {
    vec3 V = normalize(vViewPosition);
    vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.)).xyz);
    float side = vInfo.w, thin = vInfo.y;
    // the core's light through the stone: strong at chipped thin edges, blocked by the veins
    vec3 warm = vec3(1., .8, .62);
    float through = (thin * thin * .7 + .05) * (1. - veinAll * .85);
    totalEmissiveRadiance += warm * stone * uSeam * through * .16;
    // the sun through the stone from behind: thin edges go bright like alabaster
    float back = pow(max(dot(V, -L), 0.), 4.) * thin * thin;
    totalEmissiveRadiance += stone * vec3(1., .93, .86) * back * .3 * (1. - veinAll * .7);
    // a cool skylight from above so the white still reads as white in the void
    vec3 Nw = inverseTransformDirection(normal, viewMatrix);
    totalEmissiveRadiance += stone * vec3(.42, .45, .6) * (.3 + .7 * max(Nw.y, 0.)) * .09;
    // an edge of cold light where the stone turns away: it stands off the void
    totalEmissiveRadiance += stone * vec3(.62, .66, .85) * pow(1. - abs(dot(normal, V)), 4.) * .35;
    // the walls of each seam: lit from the core. The girdle seam is THE LINE: red.
    float girdle = exp(-abs(vRest.y + .02) * 14.);
    vec3 seamCol = mix(vec3(1., .86, .7), vec3(1., .32, .24) * 1.3, max(girdle, uRed));
    totalEmissiveRadiance += seamCol * side * uSeam * (.8 + girdle * 1.6) * (.4 + .6 * thin);
    totalEmissiveRadiance += vec3(1., .9, .78) * burn * 1.6;
  }`;

function marbleMaterial(uni, plates, np) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0, envMapIntensity: 1.2 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${MARBLE_VERT_HEAD(plates, np)}`)
      .replace('#include <beginnormal_vertex>', plates
        ? 'int pIdx = int(aInfo.x + .5); mat4 PM = uPM[pIdx]; vec3 objectNormal = mat3(PM) * normal;'
        : '#include <beginnormal_vertex>')
      .replace('#include <begin_vertex>', plates
        ? 'vec3 transformed = (PM * vec4(position, 1.)).xyz; vRest = position; vInfo = aInfo; vApp = uPA[pIdx].x;'
        : '#include <begin_vertex>\nvRest = position * vec3(1., uVeinK, 1.) + 11.; vInfo = vec4(0., .2, .35, 0.); vApp = 1.;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${MARBLE_FRAG_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${MARBLE_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${MARBLE_ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${MARBLE_NORMAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${MARBLE_EMIT}`);
  };
  m.customProgramCacheKey = () => (plates ? 'marble-plates' : 'marble-solid');
  return m;
}

// ── raw diamond: octahedra with dispersion (each channel bends its own way through the void sky),
// the sun caught on single facets, dust inside, and the red of the core in the crystals nearest it.
// They grow out of the core: uGrow 0..1, each crystal after its own delay.
const DIAMOND_VERT = /* glsl */ `
attribute vec3 aBary; attribute vec4 aC; attribute float aG; uniform float uGrow; uniform vec3 uCore, uOff1, uOff2;
varying vec3 vBary; varying vec3 vW; varying vec3 vN; varying vec3 vL;
void main(){
  float s = clamp((uGrow - aC.w) / max(1. - aC.w, .05), 0., 1.); s = s * s * (3. - 2. * s);
  vec3 p = mix(uCore, aC.xyz, s) + (position - aC.xyz) * s;
  p += aG > 1.5 ? uOff2 : aG > .5 ? uOff1 : vec3(0.);   // the core and the crown move as one under boost
  vBary = aBary; vL = position; vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const DIAMOND_FRAG = /* glsl */ `
${NOISE}${SKY}
uniform vec3 uCamPos, uCore; uniform float uTime, uGlow, uInner, uBoost, uSeam, uFlare;
varying vec3 vBary; varying vec3 vW; varying vec3 vN; varying vec3 vL;
vec3 film(float t){ return .5 + .5 * cos(6.2831 * (t + vec3(0., .33, .67))); }
void main(){
  vec3 N = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
  vec3 V = normalize(uCamPos - vW);
  float cosT = abs(dot(N, V));
  float F = .17 + .83 * pow(1. - cosT, 5.);
  vec3 R = reflect(-V, N);
  // fire: diamond's dispersion is wide
  vec3 tr = vec3(voidSky(refract(-V, N, 1. / 2.3)).r, voidSky(refract(-V, N, 1. / 2.42)).g, voidSky(refract(-V, N, 1. / 2.6)).b);
  float through = pow(max(dot(refract(-V, N, 1. / 2.42), uSunDir), 0.), 14.);
  vec3 fire = mix(vec3(1.), film(dot(vL, vec3(.71, .37, .53)) * 1.3 + (1. - cosT) * 1.7), .45) * through * 1.6;
  float glint = pow(max(dot(R, uSunDir), 0.), 260.) * 26.;
  vec3 q = vL * 11. + refract(-V, N, .5) * 1.3;
  float dust = step(.982, hash13(floor(q))) * smoothstep(.45, .1, length(fract(q) - .5));
  float dc = length(vL - uCore);
  float red = exp(-dc * 1.1) * (uInner * .7 + uBoost * .9 + uFlare * 2.);
  vec3 col = tr * (1. - F) * 2.2 + voidSky(R) * F * 3. + fire + vec3(1., .97, .94) * glint;
  col += vec3(1., .28, .2) * red * (.35 + (1. - cosT) * .9);
  col += vec3(1., .85, .7) * uSeam * .25 * (1. - cosT);
  // brilliance: light bounced inside, a different facet lighting up as the view turns
  vec3 fq = floor(N * 3.5 + V * 2.5);
  col += vec3(.92, .94, 1.) * pow(hash13(fq + 7.), 7.) * (.5 + uGlow * .5);
  col += vec3(.95, .92, 1.) * dust * (.4 + through * 2.);
  float e = min(min(vBary.x, vBary.y), vBary.z);
  float edge = 1. - smoothstep(0., fwidth(e) * 1.2, e);
  col += vec3(.92, .94, 1.) * edge * (.22 + uGlow * .3 + uFlare);
  float a = clamp(.24 + F * .5 + edge * .4 + glint + dust + red * .3, 0., 1.);
  gl_FragColor = vec4(col, a);
}`;

// the torch: additive, brightest where the surface faces you, with shock diamonds along its length
const PLUME_VERT = /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec3 vW;
void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const PLUME_FRAG = /* glsl */ `
uniform vec3 uCamPos; uniform float uTime, uK, uCore; uniform vec3 uCol;
varying vec3 vP; varying vec3 vN; varying vec3 vW;
void main(){
  float z = clamp(vP.z, 0., 1.);
  vec3 V = normalize(uCamPos - vW);
  float face = pow(abs(dot(normalize(vN), V)), 1.4);
  float fall = pow(1. - z, 1.5) * smoothstep(0., .04, z);
  float dia = .55 + .45 * pow(.5 + .5 * cos(z * 44.), 5.) * (1. - z * .7);
  float flick = .82 + .18 * sin(uTime * 61. + z * 23.) * sin(uTime * 37. - z * 9.);
  vec3 c = mix(uCol, vec3(1., .96, .92) * 2.6, uCore * pow(1. - z, 3.));
  gl_FragColor = vec4(c * face * fall * dia * flick * uK, 1.);
}`;
// the light inside: a glowing jewel just under the plates, seen only through the seams
const SHELL_FRAG = /* glsl */ `
uniform vec3 uCamPos; uniform float uK, uRed;
varying vec3 vP; varying vec3 vN; varying vec3 vW;
void main(){
  vec3 V = normalize(uCamPos - vW);
  float f = abs(dot(normalize(vN), V));
  float girdle = exp(-abs(vP.y + .144) * 5.);
  vec3 c = mix(vec3(1., .82, .66), vec3(1., .3, .22), max(girdle * .8, uRed));
  gl_FragColor = vec4(c * uK * (.55 + .45 * f), 1.);
}`;
// the halo: a hairline ring, broken like an astrolabe's scale
const HALO_FRAG = /* glsl */ `
uniform float uK, uDash, uTime; uniform vec3 uCol;
varying vec3 vP; varying vec3 vN; varying vec3 vW;
void main(){
  float a = atan(vP.y, vP.x) / 6.2831 + .5;
  float seg = fract(a * uDash);
  float on = step(.06, seg) * (1. - step(.94, seg));
  float tick = step(.985, fract(a * 72.));
  gl_FragColor = vec4(uCol * uK * (on * .8 + tick * .9 + .08), 1.);
}`;
// sparks from the seams when something hits
const SPARK_VERT = /* glsl */ `
attribute vec3 aDir; attribute float aR; uniform float uT, uPx; uniform vec3 uKick; varying float vA;
void main(){
  float t = uT * (.6 + aR * .8);
  vec3 p = position + (aDir * (1.4 + aR * 2.) + uKick * 1.5) * t - vec3(0., 1.2, 0.) * t * t;
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vA = pow(max(1. - t / .75, 0.), 2.) * step(.001, uT);
  gl_PointSize = uPx * (3. + aR * 4.) * clamp(18. / -mv.z, .6, 8.);
  gl_Position = projectionMatrix * mv;
}`;
const SPARK_FRAG = /* glsl */ `
varying float vA;
void main(){ vec2 d = gl_PointCoord - .5; float r = smoothstep(.5, .0, length(d)); gl_FragColor = vec4(vec3(1., .82, .66) * 4. * r * vA, 1.); }`;

export function makeShip(U) {
  const K = SHIP_K;
  const root = new THREE.Group();   // position + yaw
  const hull = new THREE.Group();   // pitch / roll / bob (main)
  const body = new THREE.Group();   // scale, stretch, the landing spring (here)
  root.add(hull);
  hull.add(body);
  body.scale.setScalar(K);
  const legsGroup = new THREE.Group(); // legs live in world space (IK)

  // ── the form: a triangular brilliant. Girdle = the triangle with its corners cut; a raised table;
  // the pavilion falls in two tiers to the keel. Nose toward -Z, stretched a little.
  const R = 3.1, depth = 3.4, cut = 0.13, NOSE = 1.16;
  const top = [0, 1, 2].map((i) => { const a = -Math.PI / 2 + i * (2 * Math.PI / 3); return new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R * NOSE); });
  const ring = (s, y, zOff = 0) => {
    const g = [];
    for (let i = 0; i < 3; i++) {
      const c = top[i], p = top[(i + 2) % 3], n = top[(i + 1) % 3];
      g.push(c.clone().lerp(p, cut), c.clone().lerp(n, cut));
    }
    return g.map((v) => new THREE.Vector3(v.x * s, y, v.z * s + zOff));
  };
  const G = ring(1, 0), T = ring(0.6, 0.42, -0.1), P = ring(0.56, -1.55, -0.12);
  const apex = new THREE.Vector3(0, -depth, -0.4);
  const centre = new THREE.Vector3(0, -0.9, 0);
  const CORE = new THREE.Vector3(0, -1.0, -0.15);
  const tc = T.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(6);
  const KEELCUT = 0.7;
  // [polygon, honed] — the table in three pieces (a Y of light on top), the crown, the pavilion,
  // and the lower pavilion cut short so the keel crystal can come through
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), tv = new THREE.Vector3();
  const faces = [];
  for (let i = 0; i < 3; i++) {
    const a = T[2 * i], b = T[2 * i + 1], pm = T[(2 * i + 5) % 6].clone().lerp(a, 0.5), nm = b.clone().lerp(T[(2 * i + 2) % 6], 0.5);
    faces.push([[tc.clone(), pm, a, b, nm], 1]);
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    faces.push([[G[i], G[j], T[j], T[i]], 1]);
    faces.push([[G[i], P[i], P[j], G[j]], i % 2]);
    faces.push([[P[i], P[i].clone().lerp(apex, KEELCUT), P[j].clone().lerp(apex, KEELCUT), P[j]], 0]);
  }
  // break every facet into slabs: cut across its long axis, again and again, until no piece is too big
  const area = (poly) => { let a = 0; for (let i = 1; i < poly.length - 1; i++) a += e1.subVectors(poly[i], poly[0]).cross(e2.subVectors(poly[i + 1], poly[0])).length() / 2; return a; };
  const split = (poly, depth) => {
    const A = area(poly);
    if (depth > 3 || A < 0.9 + rng() * 0.6) return [poly];
    // the longest chord sets the axis; the cut goes across it, a little off centre and off square
    let best = 0, ia = 0, ib = 1;
    for (let i = 0; i < poly.length; i++) for (let j = i + 1; j < poly.length; j++) { const d = poly[i].distanceToSquared(poly[j]); if (d > best) { best = d; ia = i; ib = j; } }
    const o = poly[ia].clone().lerp(poly[ib], 0.38 + rng() * 0.24);
    const fn = e1.subVectors(poly[1], poly[0]).cross(e2.subVectors(poly[2], poly[0])).normalize().clone();
    const ax = poly[ib].clone().sub(poly[ia]).normalize();
    const m = ax.applyAxisAngle(fn, (rng() - 0.5) * 0.7);
    const sd = poly.map((v) => tv.subVectors(v, o).dot(m));
    const L = [], Rr = [];
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length, a = poly[i], b = poly[j];
      (sd[i] <= 0 ? L : Rr).push(a);
      if ((sd[i] < 0) !== (sd[j] < 0)) { const x = a.clone().lerp(b, sd[i] / (sd[i] - sd[j])); L.push(x); Rr.push(x.clone()); }
    }
    if (L.length < 3 || Rr.length < 3) return [poly];
    return [...split(L, depth + 1), ...split(Rr, depth + 1)];
  };
  const pieces = [];
  for (const [poly, honed] of faces) for (const pc of split(poly, 0)) pieces.push([pc, honed]);
  const NP = pieces.length;

  // ── plates: each facet becomes a slab, its outer face on the facet plane, inset from its neighbours,
  // corners and edges chipped, raw ones chisel-cut. A convex hull of scattered points does the cutting.
  const GAP = 0.024, THICK = 0.17;
  const pos = [], nrm = [], info = [];
  const plates = [];
  const segDist = (p, a, b) => { e1.subVectors(b, a); const t = clamp(e2.subVectors(p, a).dot(e1) / e1.lengthSq(), 0, 1); return tv.copy(a).addScaledVector(e1, t).distanceTo(p); };
  const seams = []; // points on plate edges, for sparks and the summon
  pieces.forEach(([poly, honed], idx) => {
    const c = poly.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(poly.length);
    const n = new THREE.Vector3().crossVectors(e1.subVectors(poly[1], poly[0]), e2.subVectors(poly[2], poly[0])).normalize();
    if (n.dot(tv.subVectors(c, centre)) < 0) { n.negate(); poly = poly.slice().reverse(); }
    const m = poly.length;
    const outer = poly.map((v) => v.clone().addScaledVector(e1.subVectors(c, v).normalize(), GAP / 0.7));
    const pts = [];
    for (let i = 0; i < m; i++) {
      const a = outer[i], b = outer[(i + 1) % m], pr = outer[(i + m - 1) % m];
      const la = a.distanceTo(b), lp = a.distanceTo(pr);
      const chip = 0.02 + rng() * rng() * 0.2;
      pts.push(a.clone().lerp(b, Math.min(chip / la, 0.3)), a.clone().lerp(pr, Math.min(chip / lp, 0.3)));
      pts.push(a.clone().addScaledVector(n, -chip * (0.5 + rng())).lerp(c, 0.004)); // the corner survives a little lower
      const k = 2 + Math.floor(la / 0.22);
      for (let j = 1; j < k; j++) {
        const f = (j + (rng() - 0.5) * 0.7) / k;
        const p = a.clone().lerp(b, f);
        const toC = e1.subVectors(c, p).normalize();
        // the face's edge wanders inward; the side below it stays on the line: a chamfer of uneven width
        pts.push(p.clone().addScaledVector(toC, rng() * rng() * 0.09));
        pts.push(p.clone().addScaledVector(n, -0.015 - rng() * 0.07));
        if (j % 2 === 0) seams.push([idx, p.clone(), n.clone()]);
      }
      // the back of the plate: bevelled in, thinner toward the edges
      pts.push(a.clone().addScaledVector(n, -THICK * 0.55));
      pts.push(a.clone().addScaledVector(n, -THICK).lerp(c, THICK * 0.6 / a.distanceTo(c)));
    }
    if (!honed) {
      // chisel-cut: the face rises in a few broad facets
      for (let r = 0; r < 5; r++) {
        const i = Math.floor(rng() * m);
        const p = outer[i].clone().lerp(outer[(i + 1) % m], rng()).lerp(c, 0.25 + rng() * 0.7);
        pts.push(p.addScaledVector(n, 0.02 + rng() * 0.045));
      }
    }
    const lift = honed ? [0, 0.025, 0.05][Math.floor(rng() * 3)] : 0.01 + rng() * 0.045;
    for (const q of pts) q.addScaledVector(n, lift);
    for (const o of outer) o.addScaledVector(n, lift);
    const g = new ConvexGeometry(pts);
    const gp = g.attributes.position, gn = g.attributes.normal;
    for (let v = 0; v < gp.count; v++) {
      tv.fromBufferAttribute(gp, v);
      const p = tv.clone();
      let d = 1e9;
      for (let i = 0; i < m; i++) d = Math.min(d, segDist(p, outer[i], outer[(i + 1) % m]));
      e2.fromBufferAttribute(gn, v);
      const fd = e2.dot(n);
      pos.push(p.x, p.y, p.z);
      nrm.push(e2.x, e2.y, e2.z);
      info.push(idx, 1 - clamp(d / 0.32, 0, 1), fd > 0.985 ? honed : 0, fd < 0.3 ? 1 - clamp(fd, 0, 0.3) / 0.3 : 0); // only the true walls of a seam, not the chamfers
    }
    g.dispose();
    // its motion: rest, the dart pose, the scattered pose it is summoned from, and a spring of its own
    // the dart: the body draws out along its length and narrows; the table's three pieces part like
    // petals and lean out, so the core shows from above (where the chase camera sits)
    const bD = new THREE.Vector3(-c.x * 0.2, -c.y * 0.1, (c.z + 0.4) * 0.34);
    let bQ;
    if (c.y > 0.3) {
      const out = new THREE.Vector3(c.x - tc.x, 0, c.z - tc.z).normalize();
      bD.addScaledVector(out, 0.42).add(new THREE.Vector3(0, 0.12, 0.25));
      bQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3().crossVectors(UP, out).normalize(), 0.34);
    } else {
      const axis = new THREE.Vector3().crossVectors(n, ZAX);
      if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
      bQ = new THREE.Quaternion().setFromAxisAngle(axis.normalize(), clamp((c.z - 0.2) * 0.08, -0.06, 0.12));
    }
    const sD = n.clone().multiplyScalar(5 + rng() * 7).add(new THREE.Vector3(rng() - 0.5, rng() * 0.8, rng() - 0.5).multiplyScalar(8));
    const sQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(), 1 + rng() * 2);
    plates.push({
      c, n, honed, bD, bQ, sD, sQ, delay: clamp(0.03 + rng() * 0.36 - c.y * 0.03, 0, 0.45),
      stiff: 70 + rng() * 70, seed: rng(),
      off: new THREE.Vector3(), vel: new THREE.Vector3(), acc: new THREE.Vector3(),
      prevW: new THREE.Vector3(), prevV: new THREE.Vector3(), has: false, locked: true,
      d: new THREE.Vector3(), q: new THREE.Quaternion(),
    });
  });
  const plateGeo = new THREE.BufferGeometry();
  plateGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  plateGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  plateGeo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  const uPM = { value: plates.map(() => new THREE.Matrix4()) };
  const uPA = { value: plates.map(() => new THREE.Vector4(1, 0, 0, 0)) };
  const uSeam = { value: 0.3 }, uRed = { value: 0 }, uFlare = { value: 0 }, uGrow = { value: 1 };
  const marbleU = { uSunDir: U.uSunDir, uSeam, uRed, uPM, uPA };
  const plateMesh = new THREE.Mesh(plateGeo, marbleMaterial(marbleU, true, NP));
  plateMesh.frustumCulled = false; // the plates move in the vertex shader and fly in from far
  body.add(plateMesh);

  // ── the light inside, under the plates
  const shellPos = [];
  const shellPolys = [T.slice()];
  for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; shellPolys.push([G[i], G[j], T[j], T[i]], [G[i], P[i], P[j], G[j]], [P[i], apex, P[j]]); }
  for (const poly of shellPolys) for (let i = 1; i < poly.length - 1; i++) for (const v of [poly[0], poly[i], poly[i + 1]]) { tv.copy(v).sub(centre).multiplyScalar(0.84).add(centre); shellPos.push(tv.x, tv.y, tv.z); }
  const shellGeo = new THREE.BufferGeometry();
  shellGeo.setAttribute('position', new THREE.Float32BufferAttribute(shellPos, 3));
  shellGeo.computeVertexNormals();
  const shellU = { uCamPos: U.uCamPos, uK: { value: 0.3 }, uRed };
  const shell = new THREE.Mesh(shellGeo, new THREE.ShaderMaterial({ uniforms: shellU, vertexShader: PLUME_VERT, fragmentShader: SHELL_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  shell.renderOrder = 3;
  body.add(shell);

  // ── the diamonds: the core, the keel, a cluster at each corner, a seed at the top of the Y
  const dPos = [], dBary = [], dC = [], dG = [];
  const crystal = (c, axis, L, W, delay, tail = 0.55, grp = 0) => {
    axis = axis.clone().normalize();
    const u = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? ZAX : UP).normalize();
    const v = new THREE.Vector3().crossVectors(axis, u);
    const rot = rng() * Math.PI;
    const eq = [0, 1, 2, 3].map((i) => {
      const a = rot + i * Math.PI / 2 + (rng() - 0.5) * 0.3;
      return c.clone().addScaledVector(u, Math.cos(a) * W * (0.85 + rng() * 0.3)).addScaledVector(v, Math.sin(a) * W * (0.85 + rng() * 0.3)).addScaledVector(axis, (rng() - 0.5) * W * 0.25);
    });
    const tipA = c.clone().addScaledVector(axis, L), tipB = c.clone().addScaledVector(axis, -L * tail);
    for (let i = 0; i < 4; i++) {
      const a = eq[i], b = eq[(i + 1) % 4];
      for (const tri of [[tipA, a, b], [tipB, b, a]]) {
        for (const p of tri) dPos.push(p.x, p.y, p.z);
        dBary.push(1, 0, 0, 0, 1, 0, 0, 0, 1);
        for (let k = 0; k < 3; k++) { dC.push(c.x, c.y, c.z, delay); dG.push(grp); }
      }
    }
  };
  crystal(CORE, new THREE.Vector3(0.05, 1, -0.2), 1.05, 0.62, 0, 0.85, 1);
  crystal(CORE.clone().add(new THREE.Vector3(0, -0.25, 0.75)), new THREE.Vector3(0, -0.3, 1), 0.7, 0.32, 0.1, 0.6, 1);
  const keelDir = tv.subVectors(apex, P.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(6)).normalize().clone();
  const keelC = P.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(6).lerp(apex, 0.72);
  crystal(keelC, keelDir, 0.6, 0.36, 0.25, 1.9); // the tip sits where the old keel point was
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rng();
    const dir = keelDir.clone().add(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.55 + rng() * 0.4));
    crystal(keelC.clone().addScaledVector(keelDir, -0.25 - rng() * 0.2).addScaledVector(dir, 0.12), dir, 0.3 + rng() * 0.3, 0.1 + rng() * 0.07, 0.35 + rng() * 0.2);
  }
  for (let i = 0; i < 3; i++) {
    const at = G[2 * i].clone().lerp(G[2 * i + 1], 0.5).multiplyScalar(0.95).setY(-0.04);
    const out = at.clone().setY(0).normalize();
    for (let k = 0; k < 5; k++) {
      const dir = out.clone().add(new THREE.Vector3(rng() - 0.5, (rng() - 0.3) * 1.2, rng() - 0.5).multiplyScalar(k ? 1 : 0.35));
      crystal(at.clone().addScaledVector(dir, 0.05), dir, k ? 0.22 + rng() * 0.35 : 0.85, k ? 0.06 + rng() * 0.06 : 0.17, 0.45 + rng() * 0.3, 0.7);
    }
  }
  // the crown: one tall raw crystal comes up through the Y of the table, a few smaller round it
  crystal(tc.clone().setY(tc.y + 0.3), new THREE.Vector3(0.06, 1, 0.16), 1.35, 0.3, 0.2, 1.1, 2);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + rng() * 0.6;
    const dir = UP.clone().add(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.5 + rng() * 0.5));
    crystal(tc.clone().setY(tc.y + 0.1).addScaledVector(dir, 0.18), dir, 0.3 + rng() * 0.5, 0.08 + rng() * 0.08, 0.3 + rng() * 0.3, 0.9, 2);
  }
  const dGeo = new THREE.BufferGeometry();
  dGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
  dGeo.setAttribute('aBary', new THREE.Float32BufferAttribute(dBary, 3));
  dGeo.setAttribute('aC', new THREE.Float32BufferAttribute(dC, 4));
  dGeo.setAttribute('aG', new THREE.Float32BufferAttribute(dG, 1));
  dGeo.computeVertexNormals();
  const crystalU = { uCamPos: U.uCamPos, uSunDir: U.uSunDir, uTime: U.uTime, uGlow: { value: 0 }, uInner: { value: 1 }, uBoost: { value: 0 }, uSeam, uFlare, uGrow, uCore: { value: CORE }, uOff1: { value: new THREE.Vector3() }, uOff2: { value: new THREE.Vector3() } };
  const diamondMat = (u, side) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: DIAMOND_VERT, fragmentShader: DIAMOND_FRAG, transparent: true, depthWrite: false, side });
  const dBack = new THREE.Mesh(dGeo, diamondMat(crystalU, THREE.BackSide)), dFront = new THREE.Mesh(dGeo, diamondMat(crystalU, THREE.FrontSide));
  dBack.renderOrder = 1; dFront.renderOrder = 2;
  dBack.frustumCulled = dFront.frustumCulled = false;
  body.add(dBack, dFront);

  // ── the heart: a red light inside the core diamond. Main owns heart.scale; we flare through its holder.
  const heartHold = new THREE.Group();
  heartHold.position.copy(CORE);
  body.add(heartHold);
  const heartMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.55, 0.42) });
  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), heartMat);
  heart.scale.setScalar(1);
  heartHold.add(heart);

  // ── three containment rings: they come out of the core under boost and hold the torch
  const rearZ = top[1].z + 0.05;
  const DRIVE = new THREE.Vector3(0, -0.75, rearZ - 0.2);
  const haloMats = [0, 1, 2].map((i) => new THREE.ShaderMaterial({ uniforms: { uK: { value: 0 }, uDash: { value: [3, 6, 9][i] }, uTime: U.uTime, uCol: { value: new THREE.Color(1.15, 1.0, 0.9) } }, vertexShader: PLUME_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const halos = [0, 1, 2].map((i) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.016, 4, 96), haloMats[i]);
    m.renderOrder = 4;
    body.add(m);
    return m;
  });

  // ── the drive, at the rear: the throat, the torch, the ignition ring, its light
  const drive = new THREE.Group();
  drive.position.copy(DRIVE);
  body.add(drive);
  const throatMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0) });
  const throat = new THREE.Mesh(new THREE.CircleGeometry(0.36, 6), throatMat);
  throat.rotation.y = Math.PI;
  drive.add(throat);
  const plumeU = (col, core) => ({ uCamPos: U.uCamPos, uTime: U.uTime, uK: { value: 0 }, uCore: { value: core }, uCol: { value: new THREE.Color(...col) } });
  const plumeMat = (u) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: PLUME_VERT, fragmentShader: PLUME_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const cone = (r0, r1) => { const g = new THREE.CylinderGeometry(r1, r0, 1, 24, 1, true); g.translate(0, 0.5, 0); g.rotateX(Math.PI / 2); return g; };
  const coreU = plumeU([1.6, 0.9, 0.8], 1), sheathU = plumeU([2.2, 0.42, 0.3], 0.15);
  const plumeCore = new THREE.Mesh(cone(0.36, 0.05), plumeMat(coreU));
  const plumeSheath = new THREE.Mesh(cone(0.55, 1.0), plumeMat(sheathU));
  plumeCore.position.z = plumeSheath.position.z = 0.1;
  plumeCore.renderOrder = plumeSheath.renderOrder = 5;
  drive.add(plumeCore, plumeSheath);
  const flashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.4, 1.1), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const flash = new THREE.Mesh(new THREE.TorusGeometry(1, 0.04, 6, 64), flashMat);
  flash.position.z = 0.4;
  drive.add(flash);
  // the light never leaves the scene (a light count change recompiles every lit material): intensity 0 instead
  const torchLight = new THREE.PointLight(0xff7458, 0, 70, 1.6);
  torchLight.position.set(0, 0, 18);
  drive.add(torchLight);

  // ── sparks at the seams
  const NS = 140;
  const sPos = new Float32Array(NS * 3), sDir = new Float32Array(NS * 3), sR = new Float32Array(NS);
  for (let i = 0; i < NS; i++) {
    const [, p, n] = seams[Math.floor(rng() * seams.length)];
    sPos.set([p.x, p.y, p.z], i * 3);
    sDir.set([n.x + (rng() - 0.5) * 0.8, n.y + (rng() - 0.5) * 0.8, n.z + (rng() - 0.5) * 0.8], i * 3);
    sR[i] = rng();
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sGeo.setAttribute('aDir', new THREE.BufferAttribute(sDir, 3));
  sGeo.setAttribute('aR', new THREE.BufferAttribute(sR, 1));
  const sparkU = { uT: { value: 0 }, uPx: { value: Math.min(window.devicePixelRatio || 1, 1.5) }, uKick: { value: new THREE.Vector3() } };
  const sparks = new THREE.Points(sGeo, new THREE.ShaderMaterial({ uniforms: sparkU, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false;
  sparks.visible = false;
  sparks.renderOrder = 6;
  body.add(sparks);

  // ── the summon targets: points on the plates' outer faces, area-weighted (rest pose, body space)
  const NSH = 2048, shapeRest = [];
  {
    const areas = [];
    let tot = 0;
    for (let i = 0; i < pos.length / 9; i++) {
      if (info[i * 12 + 3] > 0.5) { areas.push(0); continue; } // seam walls do not count
      const a = new THREE.Vector3(pos[i * 9], pos[i * 9 + 1], pos[i * 9 + 2]), b = new THREE.Vector3(pos[i * 9 + 3], pos[i * 9 + 4], pos[i * 9 + 5]), c = new THREE.Vector3(pos[i * 9 + 6], pos[i * 9 + 7], pos[i * 9 + 8]);
      const ar = e1.subVectors(b, a).cross(e2.subVectors(c, a)).length();
      areas.push(ar); tot += ar;
    }
    for (let s = 0; s < NSH; s++) {
      let r = rng() * tot, i = 0;
      while (i < areas.length - 1 && r > areas[i]) { r -= areas[i]; i++; }
      let u = rng(), v = rng();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const p = new THREE.Vector3(pos[i * 9], pos[i * 9 + 1], pos[i * 9 + 2]);
      p.addScaledVector(e1.set(pos[i * 9 + 3], pos[i * 9 + 4], pos[i * 9 + 5]).sub(tv.set(pos[i * 9], pos[i * 9 + 1], pos[i * 9 + 2])), u);
      p.addScaledVector(e1.set(pos[i * 9 + 6], pos[i * 9 + 7], pos[i * 9 + 8]).sub(tv), v);
      shapeRest.push(p);
    }
  }
  const shapePool = shapeRest.map(() => new THREE.Vector3());
  let shapeOut = shapePool;

  // ── legs: two per long side, a marble blade that arcs high, an obsidian needle, a diamond knee
  const obsidian = new THREE.MeshPhysicalMaterial({ color: 0x0b0a0e, roughness: 0.14, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.6 });
  const legMarbleU = { uSunDir: U.uSunDir, uSeam, uRed, uVeinK: { value: 0.25 } };
  const legMarble = marbleMaterial(legMarbleU, false, 0);
  const kneeU = { ...crystalU, uCore: { value: new THREE.Vector3() }, uOff1: { value: new THREE.Vector3() }, uOff2: { value: new THREE.Vector3() }, uGrow: { value: 1 }, uInner: { value: 0 }, uBoost: { value: 0 }, uFlare: { value: 0 } }; // the knees carry no red
  const kneeMat = diamondMat(kneeU, THREE.FrontSide);
  const tipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.6, 3) });
  const blade = (r0, r1, sides = 4) => { const g = new THREE.CylinderGeometry(r1, r0, 1, sides, 1); g.translate(0, 0.5, 0); g.scale(0.42, 1, 1); return g; };
  const femurGeo = blade(0.11, 0.035, 3), tibiaGeo = blade(0.06, 0.004), hipGeo = new THREE.OctahedronGeometry(0.17, 0), tipGeo = new THREE.SphereGeometry(0.035, 8, 6);
  const kneeGeo = new THREE.OctahedronGeometry(0.09, 0);
  {
    const n = kneeGeo.attributes.position.count, b = [], cc = new Float32Array(n * 4);
    for (let i = 0; i < n / 3; i++) b.push(1, 0, 0, 0, 1, 0, 0, 0, 1);
    kneeGeo.setAttribute('aBary', new THREE.Float32BufferAttribute(b, 3));
    kneeGeo.setAttribute('aC', new THREE.BufferAttribute(cc, 4));
    kneeGeo.setAttribute('aG', new THREE.BufferAttribute(new Float32Array(n), 1));
  }
  const F1 = 3.0 * K, F2 = 4.1 * K;
  const legs = [];
  for (let e = 0; e < 3; e++) for (const u of [0.3, 0.7]) {
    const anchor = top[e].clone().lerp(top[(e + 1) % 3], u).multiplyScalar(0.8).setY(-0.35);
    const out = anchor.clone().setY(0).normalize();
    const L = { anchor, out, k: 1, planted: null, foot: new THREE.Vector3() };
    for (const [key, g, m] of [['femur', femurGeo, legMarble], ['tibia', tibiaGeo, obsidian], ['knee', kneeGeo, kneeMat], ['hip', hipGeo, legMarble], ['tip', tipGeo, tipMat]]) {
      L[key] = new THREE.Mesh(g, m);
      L[key].scale.setScalar(K);
      if (key === 'knee') L[key].renderOrder = 2;
      legsGroup.add(L[key]);
    }
    legs.push(L);
  }
  legs.sort((p, q) => Math.atan2(p.out.z, p.out.x) - Math.atan2(q.out.z, q.out.x)); // the fold travels round the body
  legs.forEach((l, i) => { l.delay = i * 0.11; });
  const legMeshes = [];
  legsGroup.traverse((o) => { if (o.isMesh) legMeshes.push(o); });
  const bodyMeshes = [plateMesh, shell, dBack, dFront, heart, ...halos, throat, plumeCore, plumeSheath, flash];

  const tmp = new THREE.Vector3(), hipW = new THREE.Vector3(), kneeW = new THREE.Vector3(), tuck = new THREE.Vector3(), rest = new THREE.Vector3(), outW = new THREE.Vector3(), dirW = new THREE.Vector3(), keel = new THREE.Vector3();
  const qBody = new THREE.Quaternion(), qInv = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), ax = new THREE.Vector3(), w = new THREE.Vector3(), tq = new THREE.Vector3();
  const keelTip = keelC.clone().addScaledVector(keelDir, 0.6);
  const placeLeg = (m, a, b, s) => {
    tmp.subVectors(b, a);
    const len = tmp.length();
    m.position.copy(a);
    m.quaternion.setFromUnitVectors(UP, tmp.divideScalar(Math.max(len, 1e-4)));
    m.scale.set(K * s, Math.max(len, 1e-4), K * s);
  };
  let target = 1, since = 0, planted = true, springY = 0, springV = 0, lastBoost = 0, flashT = 9;
  let matK = 1, mergeK = 0, hitT = 9, hitK = 0;
  const st = { boost: 0, thrust: 0, kneel: 0 };
  const setVisible = (on) => {
    for (const m of bodyMeshes) m.visible = on;
    for (const m of legMeshes) m.visible = on;
  };

  return {
    root, hull, legsGroup, heart, crystalU, depth: depth * K, K,
    // land: 0 fly / 1 land. groundAt(worldVec3) → world y or null. o: { boost, thrust, kneel } all 0..1.
    // Returns how planted the legs are (0..1). onTouch fires once when all six feet take the weight.
    onTouch: null, onIgnite: null,
    animate(dt, t, land, groundAt, o = {}) {
      st.boost = o.boost ?? 0; st.thrust = o.thrust ?? 0; st.kneel = o.kneel ?? 0;
      const b = ease(clamp(st.boost, 0, 1));
      if (land !== target) { target = land; since = 0; }
      since += dt;
      const shown = matK > 0.001;
      setVisible(shown);
      // the body: a heavy spring when it lands, kneels to let you on; under boost a little longer
      springV += (-springY * 60 - springV * 9) * dt;
      springY += springV * dt;
      body.position.y = springY - st.kneel * 1.1;
      body.scale.set(K * (1 - 0.04 * b), K * (1 - 0.06 * b), K * (1 + 0.1 * b));
      root.updateMatrixWorld(true);
      body.getWorldQuaternion(qBody);
      qInv.copy(qBody).invert();

      // ── the plates: each follows its pose a moment late, on its own spring
      const glow = crystalU.uGlow.value;
      hitT += dt;
      const hit = hitK * Math.max(0, 1 - hitT / 0.5);
      const flick = hitT < 0.6 ? 0.5 + 0.5 * Math.sin(hitT * 90) * Math.sin(hitT * 37) : 1;
      const mid = Math.sin(Math.PI * clamp(matK, 0, 1));
      const sdt = Math.min(dt, 1 / 30);
      for (let i = 0; i < NP; i++) {
        const p = plates[i];
        const e = clamp((matK - p.delay) / 0.5, 0, 1);
        const ee = 1 - Math.pow(1 - e, 3);
        if (e >= 1 && !p.locked) { p.locked = true; p.vel.addScaledVector(p.n, -1.4); } // it locks in with a knock
        if (e < 1) p.locked = false;
        // the pose it wants: rest → dart; breathing; open while the body merges in
        p.d.copy(p.bD).multiplyScalar(b);
        p.d.addScaledVector(p.n, Math.sin(t * 0.8 + p.seed * 6.3) * 0.006 + mergeK * (0.07 + p.seed * 0.05) + hit * 0.04);
        // its inertia: where its anchor went in the world, and how fast that changed
        w.copy(p.c).add(p.d);
        body.localToWorld(w);
        if (!p.has || w.distanceToSquared(p.prevW) > 900 || dt <= 0) { p.prevW.copy(w); p.prevV.set(0, 0, 0); p.acc.set(0, 0, 0); p.has = true; }
        else {
          tq.subVectors(w, p.prevW).divideScalar(dt);
          tv.subVectors(tq, p.prevV).divideScalar(dt);
          if (tv.length() > 400) tv.setLength(400);
          p.prevV.copy(tq); p.prevW.copy(w);
          tv.applyQuaternion(qInv).divideScalar(K);
          p.acc.lerp(tv, 1 - Math.exp(-dt * 25));
        }
        p.vel.addScaledVector(p.off, -p.stiff * sdt).addScaledVector(p.vel, -7 * sdt).addScaledVector(p.acc, -0.12 * sdt);
        p.off.addScaledVector(p.vel, sdt);
        const ol = p.off.length();
        if (ol > 0.12) p.off.setLength(0.2 * Math.tanh(ol / 0.2)); // a soft stop, never a wall
        // scattered → home
        p.d.add(p.off).addScaledVector(p.sD, 1 - ee);
        // the lag tilts it: a plate dragged sideways rocks on its own centre
        ax.crossVectors(p.n, p.off);
        const tilt = ax.length() * 1.4;
        if (tilt > 1e-5) qa.setFromAxisAngle(ax.normalize(), tilt); else qa.identity();
        qb.slerpQuaternions(QI, p.bQ, b);
        p.q.copy(qa).multiply(qb);
        if (ee < 1) p.q.multiply(qa.slerpQuaternions(p.sQ, QI, ee));
        // M = T(c + d) · R · T(−c)
        const M = uPM.value[i];
        M.makeRotationFromQuaternion(p.q);
        tv.copy(p.c).applyQuaternion(p.q);
        M.setPosition(p.c.x + p.d.x - tv.x, p.c.y + p.d.y - tv.y, p.c.z + p.d.z - tv.z);
        uPA.value[i].x = clamp(e * 1.6, 0, 1);
      }
      // the light: seams wake with the ship, flood when it takes you, flicker when it is hit
      uSeam.value = (0.4 + glow * 0.45 + b * 0.15 + mergeK * 2.6 + mid * 0.9 + hit * 2) * flick * (shown ? 1 : 0);
      uRed.value = clamp(b * 0.3 + mergeK * 0.3, 0, 1);
      shellU.uK.value = (0.12 + glow * 0.3 + mergeK * 1.6) * flick * (1 - b * 0.55) * sstep(0.55, 0.95, matK);
      uGrow.value = sstep(0.0, 0.5, matK);
      uFlare.value = mergeK * 0.8 + hit * 0.6;
      heartHold.scale.setScalar(Math.max(sstep(0.0, 0.2, matK), 1e-3) * (1 + mergeK * 0.9 + hit * 0.5 + mid * 0.8));
      heart.rotation.y += dt * (0.6 + b * 6); heart.rotation.x += dt * (0.23 + b * 2);
      const hf = (1 + mergeK * 2.5 + b * 1.5 + mid * 2.5) * flick;
      heartMat.color.setRGB(2.4 * hf + b * 3, 0.55 * hf + b * 0.8, 0.42 * hf + b * 0.6);
      crystalU.uBoost.value = b;
      crystalU.uOff1.value.set(0, b * 1.15 + mergeK * 0.35, -b * 0.2);
      crystalU.uOff2.value.set(0, b * 0.75 + mergeK * 0.2, b * 0.35);
      heartHold.position.copy(CORE).add(crystalU.uOff1.value);

      // ── the containment rings: out of the core, back round the torch
      for (let i = 0; i < 3; i++) {
        const h = halos[i];
        h.position.set(0, DRIVE.y, DRIVE.z + 0.3 + i * lerp(0.1, 0.65, b) + 0.9 * b);
        h.rotation.set(0, 0, -t * (0.4 + i * 0.3));
        h.scale.setScalar(Math.max(b, 0.001) * (0.7 - i * 0.08));
        const pp = b * (0.55 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(t * 16 - i * 1.4), 3));
        haloMats[i].uniforms.uK.value = pp * 3;
        h.visible = shown && b > 0.01;
      }
      // ── the drive
      const th = Math.max(st.thrust * 0.22 * (1 - land), b) * (shown ? 1 : 0);
      coreU.uK.value = th * (0.85 + 0.15 * Math.sin(t * 9)); sheathU.uK.value = th * 0.42;
      plumeCore.scale.set(1, 1, lerp(1.2, 13, b) * (1 + 0.05 * Math.sin(t * 47)));
      plumeSheath.scale.set(lerp(0.6, 1, b), lerp(0.6, 1, b), lerp(1.4, 9, b) * (1 + 0.06 * Math.sin(t * 31)));
      plumeCore.visible = plumeSheath.visible = th > 0.01;
      throatMat.color.setRGB(th * 4, th * 1.5, th * 1.1);
      throat.scale.setScalar(Math.max(th, 0.001));
      torchLight.intensity = th * 220;
      if (st.boost > 0.5 && lastBoost <= 0.5) { flashT = 0; this.onIgnite?.(); }
      lastBoost = st.boost;
      flashT += dt;
      const f = clamp(flashT / 0.7, 0, 1);
      flash.scale.setScalar(0.7 + f * 4);
      flashMat.opacity = (1 - f) * (1 - f) * 0.7;
      flash.visible = shown && f < 1;
      // sparks
      sparkU.uT.value = hitT;
      sparks.visible = shown && hitT < 0.9;

      // ── legs
      const legK = sstep(0.45, 0.95, matK);
      let minK = 1;
      for (const L of legs) {
        if (since > L.delay) L.k = clamp(L.k + Math.sign(target - L.k) * dt * 1.05, 0, 1);
        minK = Math.min(minK, L.k);
        hipW.copy(L.anchor);
        body.localToWorld(hipW);
        // tucked: the foot folds in under the keel; under boost they stream out behind, six needles trailing the dart
        tuck.copy(L.out).multiplyScalar(lerp(0.55, 1.9, b)).setY(lerp(-depth - 0.2, -0.9, b) + Math.sin(t * 1.3 + L.delay * 20) * 0.04);
        tuck.z += b * 6.2;
        body.localToWorld(tuck);
        // planted: out along its own bearing, down onto whatever is there
        rest.copy(L.anchor).addScaledVector(L.out, 4.6).setY(0).multiplyScalar(K);
        root.localToWorld(rest);
        const g = groundAt(rest);
        rest.y = g !== null && g > hipW.y - 7 * K ? g : hipW.y - 4.5 * K;
        if (!L.planted) L.planted = rest.clone();
        if (L.k < 0.98) L.planted.lerp(rest, 1 - Math.exp(-dt * 10));
        const k = ease(L.k);
        L.foot.lerpVectors(tuck, L.planted, k);
        L.foot.y += Math.sin(Math.PI * k) * 1.6; // an arc, not a slide
        // two-bone IK, knee up and out
        tmp.subVectors(L.foot, hipW);
        const d = clamp(tmp.length(), Math.abs(F1 - F2) + 1e-3, F1 + F2 - 1e-3);
        dirW.copy(tmp).normalize();
        const a = (F1 * F1 - F2 * F2 + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(F1 * F1 - a * a, 0));
        outW.copy(L.out).transformDirection(root.matrixWorld);
        const bend = outW.multiplyScalar(lerp(1.4, 0.5, k)).addScaledVector(UP, lerp(0.2, 1, k)).projectOnPlane(dirW).normalize();
        kneeW.copy(hipW).addScaledVector(dirW, a).addScaledVector(bend, h);
        L.foot.copy(hipW).addScaledVector(dirW, d);
        if (legK < 1) { kneeW.sub(hipW).multiplyScalar(legK).add(hipW); L.foot.sub(hipW).multiplyScalar(legK).add(hipW); }
        placeLeg(L.femur, hipW, kneeW, Math.max(legK, 1e-3));
        placeLeg(L.tibia, kneeW, L.foot, Math.max(legK, 1e-3));
        L.knee.position.copy(kneeW); L.knee.scale.setScalar(K * Math.max(legK, 1e-3));
        L.hip.position.copy(hipW); L.hip.scale.setScalar(K * Math.max(sstep(0.3, 0.7, matK), 1e-3));
        L.tip.position.copy(L.foot); L.tip.scale.setScalar(K * Math.max(legK, 1e-3));
      }
      // the weight arrives: the body sinks into its legs and comes back up
      const now = minK > 0.97;
      if (now && !planted) { springV -= 3.2; this.onTouch?.(); }
      planted = now;
      return minK;
    },
    // 0 = not there, 1 = solid. Plates fly in and lock, the diamond grows from the core, the seams light.
    materialize(k) { matK = clamp(k, 0, 1); },
    // 0..1 while a body dissolves into the ship: core flares, plates open to receive, light floods the seams
    merge(k) { mergeK = clamp(k, 0, 1); },
    // a crash: dirLocal in the ship's frame (toward where the hit came from), strength 0..1
    impact(dirLocal, strength = 1) {
      hitT = 0; hitK = clamp(strength, 0, 1);
      sparkU.uKick.value.copy(dirLocal).multiplyScalar(-hitK);
      for (const p of plates) {
        p.vel.addScaledVector(dirLocal, -hitK * (1.6 + p.seed * 1.6));
        p.vel.addScaledVector(p.n, hitK * (p.seed - 0.3) * 1.4);
      }
    },
    core(out) { return body.localToWorld(out.copy(CORE)); },
    // n points on the assembled hull, world space; the array and its vectors are reused between calls
    shape(n) {
      root.updateMatrixWorld(true);
      while (shapePool.length < n) shapePool.push(new THREE.Vector3()); // grows once, the first time a bigger n is asked
      if (shapeOut.length !== n) shapeOut = shapePool.slice(0, n);       // allocates only when n changes
      // the samples are in random order: the first n of them are an even spread; past NSH they repeat
      for (let i = 0; i < n; i++) body.localToWorld(shapeOut[i].copy(shapeRest[i % NSH]));
      return shapeOut;
    },
    beam() {}, // the lift beam is gone; kept so an older caller does not break
    keel(out) { return body.localToWorld(out.copy(keelTip)); },
  };
}
