import * as THREE from 'three';
import { NOISE } from './glsl.js';

// ── The ship: found, not bought. ───────────────────────────────────────────────────────
// Rigid parts modelled in metres (blender/ship.py, nave1.py …), drawn as four meshes: shell, mech0, mech1, glass (the last
// two may be missing). A vertex carries the number of its part and the vertex shader moves it with that part's matrix, so
// one array of matrices is the whole ship: at rest, opening for the boost, coming together out of the air, losing a plate, or in pieces.
// Body space: nose −Z, up +Y, y = 0 is HOVER above the ground (the ground is y = −4.805).
//
// This file knows no hull by name. What one hull knows about itself travels in its glb (scene extras → userData):
//   Q, parts [{ n name, p pivot, c centre, h half size }], seat, keel, lamp { o, n }, muzzle [two points; the same one twice for one barrel],
//   pist [{ a, b, pa, A, pb, B }] (hydraulics: barrel, rod, who holds each eye; optional)
//   spec {
//     mid    [x,y,z]                    its middle: what it bursts away from, where its motion is felt
//     main   part                       the piece everything else hangs on
//     heavy  { part: mass }             default: from its size. 5 and over is frame: it hardly rattles
//     hold   { part: part }             who goes with whom when it comes apart
//     home   { part: 0 … .72 }          when each arrives as it assembles: bones, machinery, skin, glass
//     lose   [[damage, part] …]         at this much damage this plate is gone (up to 4)
//     dart   { part: { d, r, g, w } }   the boost pose. d slide (m), r turn (rad) about g (default: its pivot), w when it moves (0 first … 1 last)
//     drives [{ at, on, R, L, sick, c }] a torch each: where, the part it rides on, radius, length; sick: it stutters when the hull is hurt; c: tint of the gas
//     torch  [x,y,z]                    the one light the drives share
//     spin   { part: ['x'|'z', k] }     what turns about its pivot, and how much faster under boost
//     guns   [part, part]               what recoils for barrel 0 and 1 (may be the same part)
//     hinge  { parts, a, k }            what stands open to board: turns about its own pivot by about a (rad); k { part: share of a } fans them (default 1)
//     inner  { c, rest, boost }         one light inside the hull that shows at the seams: colour; how bright at rest (it breathes) and what the boost adds.
//                                       Mech glow slot 2 is the light itself. What it throws on the hull is baked: ORM blue on the shell (which then has no metal), 1 - _srf.w on the mech
//     pilot  part                       shown only while somebody is in it
//     cab    { at, z: [none, all], c }  the light inside: where, between which z it fades in, its colour
//     glass  { at, hit, body, glow, crack, a: [facing, grazing], back: [facing, grazing], through, env, rough }   centre; where it cracks from; colours; how much it hides.
//                                       through [r,g,b]: clear tinted glass: the far wall multiplies what is behind it by this
//                                       env (1.7), rough (.055): how much of the sky it gives back and how sharply; less env is cleaner glass
//     scorch [[x,y,z,r] × 5]            where soot gathers
//     thin   [parts]                    fewer summon points on these
//     legs   [{ arm, foot, delay }]     landing gear. Without it the hull floats: it settles 0.6 to 0.9 m above the ground, bobs, and sinks to be boarded
//   }
// Everything optional may simply be left out. A glb without a spec is the v5 hull (V5_SPEC, below).
export const SHIP_K = 1.55; // the scale main.js builds HOVER from; the model itself is in metres

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const ease = (x) => x * x * (3 - 2 * x);
const sstep = (a, b, x) => ease(clamp((x - a) / (b - a), 0, 1));
const rng = ((s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(1873);
const ONE = new V3(1, 1, 1), QI = new Q4(), XAX = new V3(1, 0, 0), ZAX = new V3(0, 0, 1);
const LIFT = 1.4;         // in the air the hull hangs this much higher in its root, so the belly clears what the root clears
const HANG = 0.98;        // how far down (rad) a leg can reach before it finds the ground
const FOLD = -0.04;       // and where it lies when folded

// ── poses. d: slide (m), r: turn (rad) about g; w: when in the opening it moves (0 first … 1 last)
const nac = (s, dz = 0, dx = 0, w = 0.15) => ({ d: [s * (0.30 + dx), -0.05, 0.30 + dz], r: [0, -s * 0.055, 0], g: [s * 1.4, -2.96, 2.0], w });
const V5_DART = {
  hood: { d: [0, 0.05, -0.05], w: 0.0 }, chin: { d: [0, -0.03, -0.11], w: 0.05 }, keel: { d: [0, -0.07, 0.10], w: 0.0 }, saddle: { d: [0, -0.05, 0], w: 0 },
  cheekR: { d: [0.055, 0, 0.07], w: 0.1 }, cheekL: { d: [-0.055, 0, 0.07], w: 0.05 },
  cowlR: { d: [0.17, 0.05, 0.12], r: [0, -0.05, -0.11], g: [0.2, -0.8, 2.2], w: 0.0 }, cowlL: { d: [-0.17, 0.05, 0.12], r: [0, 0.05, 0.11], g: [-0.2, -0.8, 2.2], w: 0.06 },
  outR: { d: [0.15, -0.02, 0.15], w: 0.15 }, outL: { d: [-0.15, -0.02, 0.15], w: 0.2 },
  coreR: nac(1), coreL: nac(-1, 0, 0, 0.2), nacIR: nac(1), nacIL: nac(-1, 0, 0, 0.2), nacFR: nac(1, -0.05, 0.02), nacFL: nac(-1, -0.05, 0.02, 0.2),
  nacOR: nac(1, 0.13, 0.07, 0.3), nacOL: nac(-1, 0.13, 0.07, 0.36), patch: nac(-1, 0.13, 0.07, 0.36),
  ringM: { d: [0, 0, 0.44], w: 0.42 }, ringR: nac(1, 0.30, 0, 0.45), ringL: nac(-1, 0.30, 0, 0.5), slideM: { d: [0, 0, 0.44], w: 0.42 }, slideR: nac(1, 0.30, 0, 0.45), slideL: nac(-1, 0.30, 0, 0.5),
  gunR: { d: [0, 0, -0.20], w: 0.3 }, gunL: { d: [0, 0, -0.20], w: 0.36 }, mast: { r: [1.15, 0, 0], w: 0.0 },
};
// who holds on to whom when it comes apart
const V5_HOLD = { seat: 'cockpit', pilot: 'cockpit', c1a: 'cockpit', c2a: 'cockpit', c1b: 'frame', c2b: 'frame', footF: 'armF', footR: 'armR', footL: 'armL', gFb: 'armF', gRb: 'armR', gLb: 'armL', gFa: 'chassis', gRa: 'chassis', gLa: 'chassis',
  p1Ra: 'chassis', p2Ra: 'chassis', p1La: 'chassis', p2La: 'chassis', p1Rb: 'coreR', p2Rb: 'coreR', p1Lb: 'coreL', p2Lb: 'coreL', nacIR: 'coreR', slideR: 'ringR', slideL: 'ringL', slideM: 'ringM', outL: 'coreL', turbine: 'chassis', canopy: 'frame', patch: 'nacOL', gunL: 'chassis' };
const V5_HEAVY = { chassis: 9, coreR: 6, coreL: 6, cockpit: 5, ringM: 2.5 };
// when each comes home as the ship assembles: the bones first, the skin after, the glass last
const V5_HOME = (n) => (n === 'chassis' ? 0 : /^(core|turbine)/.test(n) ? 0.07 : /^(out|cockpit|arm|foot)/.test(n) ? 0.16 : /^(ring|slide|seat|p\d|g[FRL])/.test(n) ? 0.24 : /^(gun|mast|c\d)/.test(n) ? 0.34 : /^(keel|nacI)/.test(n) ? 0.36 : /^(nacF|chin|saddle)/.test(n) ? 0.44 : /^(cheek|nacO)/.test(n) ? 0.52 : /^(cowl|hood)/.test(n) ? 0.60 : n === 'patch' ? 0.72 : 0.68);
const V5_SPEC = (X) => ({
  mid: [0, -2.4, 0], main: 'chassis', heavy: V5_HEAVY, hold: V5_HOLD, home: Object.fromEntries(X.parts.map((p) => [p.n, V5_HOME(p.n)])), dart: V5_DART,
  lose: [[0.42, 'patch'], [0.56, 'nacOL'], [0.80, 'cowlR'], [0.93, 'cheekL']],
  drives: X.drives.map((at, i) => ({ at, on: ['ringM', 'ringR', 'ringL'][i], R: i ? 0.44 : 0.66, L: i ? 3.4 : 5.2, sick: i === 2 })), torch: [0, -2.6, 7.6],
  spin: { turbine: ['x', 26], ringM: ['z', 9], ringR: ['z', 9], ringL: ['z', 9] }, guns: ['gunR', 'gunL'], hinge: { parts: ['canopy', 'frame'], a: 0.86 }, pilot: 'pilot',
  cab: { at: [0, -1.7, -3.1], z: [-0.5, -1.1], c: [0.74, 0.93, 1] },
  glass: { at: [0, -2.2, -3], hit: [0.62, -1.35, -4.35], body: [0.0035, 0.014, 0.0155], glow: [0.25, 0.62, 0.66], crack: [0.30, 0.38, 0.40], a: [0.52, 0.93], back: [0.30, 0.55] },
  scorch: [[-2.1, -2.6, 1.7, 2.1], [1.35, -2.4, -3.0, 1.9], [0.7, -1.1, 2.2, 1.6], [-0.9, -3.2, -4.4, 1.6], [2.0, -3.1, 1.3, 1.3]], thin: ['saddle', 'frame'],
  legs: [{ arm: 'armF', foot: 'footF', delay: 0 }, { arm: 'armR', foot: 'footR', delay: 0.11 }, { arm: 'armL', foot: 'footL', delay: 0.22 }],
});
const vec = (a) => `vec${a.length}(${a.map((x) => x.toFixed(5)).join(', ')})`;

// ── shaders ────────────────────────────────────────────────────────────────────────────
const VHEAD = (np) => `attribute float _part; uniform mat4 uPM[${np}]; uniform vec4 uPA[${np}], uPC[${np}]; varying vec3 vRest; varying vec4 vPA; varying float vCab, vEnd; uniform vec4 uCab;`;
const partVert = (sh, np, Q, cab, extra = '', body = '') => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${VHEAD(np)}\n${extra}`)
    .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = mat3(uPM[int(_part + .5)]) * normal;')
    .replace('#include <begin_vertex>', `int pi_ = int(_part + .5); vRest = position * ${Q.toFixed(4)}; vPA = uPA[pi_]; vEnd = dot(vRest, uPC[pi_].xyz) + uPC[pi_].w; vec3 transformed = (uPM[pi_] * vec4(vRest, 1.)).xyz;
      { vec3 L_ = uCab.xyz - vRest; float d_ = dot(L_, L_); vCab = uCab.w * max(dot(normal, L_) / sqrt(d_ + .02), 0.) / (d_ + .35) * smoothstep(${cab.z[0].toFixed(3)}, ${cab.z[1].toFixed(3)}, vRest.z); }  // the cockpit's own light, without a light\n${body}`);
};
const FRAG = `${NOISE}\nvarying vec3 vRest; varying vec4 vPA; varying float vCab, vEnd; uniform float uTime, uDmg, uFloor, uInner;`;
// what a crash leaves: soot fanned out from where it was hit and drawn back along the hull; torn ends that glow until they cool
const SCORCH = (S) => /* glsl */ `
  float sF = vnoise(vRest * 23.), sN = fbm3(vRest * vec3(8.5, 8.5, .75)) * .62 + fbm3(vRest * 1.7 + 6.) * .30 + sF * .08, scorch = 0.;
  { float hurt = max(uDmg, vPA.y);
    if (hurt > .001) {
      vec4 h[5]; ${S.scorch.map((h, i) => `h[${i}] = ${vec(h)};`).join(' ')}
      for (int i = 0; i < 5; i++){ vec3 q = vRest - h[i].xyz; q.z *= q.z > 0. ? .52 : 1.25; float r = h[i].w * (.25 + 1.1 * hurt); scorch = max(scorch, smoothstep(1.05, .10, length(q) / r + (sN - .5) * 1.5)); }
      scorch = max(scorch, smoothstep(.95, 1.25, vEnd * .55 + sN + vPA.y * .25) * vPA.y * 1.4);
      scorch = min(scorch * smoothstep(0., .22, hurt), 1.) * (.80 + .18 * sF);
    } }
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.014, .0125, .011), scorch * .94);`;
const EMBER = (S) => /* glsl */ `
  { float e = smoothstep(.62, 1.02, vEnd * .72 + (sN - .5) * .9 + sF * .22) * vPA.x; totalEmissiveRadiance += mix(vec3(1., .10, .012), vec3(1., .50, .17), e) * e * e * 8.; }
  totalEmissiveRadiance += diffuseColor.rgb * ${vec(S.cab.c)} * vCab;`;

const GLASS_FRAG = (G) => /* glsl */ `
  // smoked: what is behind is eaten by the tint, what is in front comes back as reflection; both are premultiplied
  vec3 gN = normalize(vNormal), gV = normalize(vViewPosition); float gF = pow(1. - abs(dot(gN, gV)), 3.2);
  float dirt = smoothstep(.42, .8, fbm3(vRest * vec3(3.1, 1.3, 2.2) + 9.)) * smoothstep(1.2, -.6, normalize(vRest - ${vec(G.at)}).y) ;
  float wipe = vnoise(vRest * vec3(2., 34., 34.)) * vnoise(vRest * 3.);
  // cracks: from where it was hit, spokes first and then cells between them
  vec3 cq = vRest - ${vec(G.hit)}; float cr = length(cq); float reach = uCrack * 2.3;
  // glass breaks in straight lines: spokes that kink a little, and chords strung between them
  float ca = atan(cq.y, cq.x + .3 * cq.z) * 2.546 + 8., kink = (hash11(floor(cr * 4.2) + 3.) - .5) * .16 + (vnoise(vRest * 2.2) - .5) * .5; ca += kink * smoothstep(.05, .6, cr);
  float sec = floor(ca), fa = fract(ca) - .5, cw = .0018 + .0032 * hash11(sec + 9.); float px_ = length(fwidth(vRest)) * .75;
  float spoke = smoothstep(cw + px_, cw * .3, (.5 - abs(fa)) * cr * .393) * step(cr, .35 + 2.6 * hash11(floor(ca + .5) * 1.7 + 2.));
  float ch = cr * cos(fa * .393) * (2.4 + hash11(sec) * 1.6) + fa * (hash11(sec + 21.) - .5) * 1.5, ri = floor(ch);
  float rings = smoothstep((cw + px_) * 3., cw, (.5 - abs(fract(ch) - .5))) * step(.42, hash11(sec * 3.1 + ri * 7.3)) * step(cr, 1.7);
  float crack = max(spoke, rings * .8) * smoothstep(reach, reach * .55, cr) * step(.001, uCrack);
  crack = max(crack, smoothstep(.13, .02, cr) * uCrack * .8);
  float alpha = mix(uTint.x, uTint.y, gF);  alpha = clamp(alpha + dirt * .16 + crack * .55, 0., .97);
  vec3 R_ = reflect(-gV, gN);
  float streak = exp(-pow((R_.x * .86 + R_.y * .34 - .30) / .030, 2.)) + .45 * exp(-pow((R_.x * .86 + R_.y * .34 - .40) / .011, 2.)); streak *= smoothstep(-.15, .5, R_.y) * (.75 + .5 * wipe);
  vec3 body_ = ${vec(G.body)} * (1. + 1.1 * uCabG) + dirt * vec3(.034, .032, .028);
  vec3 spec_ = totalSpecular * (1. - .35 * dirt) + streak * uStreak * (.10 + .9 * gF) + crack * ${vec(G.crack)} * (.35 + luminance(totalSpecular) * 2.);
  gl_FragColor = vec4(body_ * alpha * (1. + luminance(irr_)) + spec_ + ${vec(G.glow)} * vCab * .03, alpha);`;

// clear glass with a colour in it: the far wall multiplies what is behind it, more where you look along it
const THROUGH_FRAG = (G) => /* glsl */ `
  float gF = pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.5); gl_FragColor = vec4(pow(${vec(G.through ?? [1, 1, 1])}, vec3(1. + 1.8 * gF)), 1.);`;

const SHARD_VERT = /* glsl */ `
attribute vec3 aC, aV, aW; attribute vec3 aE; uniform mat4 uW0; uniform vec3 uVel, uN; uniform float uT, uK; varying vec3 vN, vW; varying float vE; varying vec3 vCut;
void main(){
  vCut = aE; float t = (1. - exp(-.15 * uT)) / .15;
  vec3 c = (uW0 * vec4(aC, 1.)).xyz, v = uVel * .86 + mat3(uW0) * aV * uK + uN * (2. + 3. * fract(aW.x * 7.)) * uK;
  float a = length(aW) * uT; vec3 k = normalize(aW); vec3 p = mat3(uW0) * (position - aC), n = mat3(uW0) * normal; float s = sin(a), q = cos(a);
  p = p * q + cross(k, p) * s + k * dot(k, p) * (1. - q); n = n * q + cross(k, n) * s + k * dot(k, n) * (1. - q);
  vE = smoothstep(9., 5., uT); vW = c + v * t + p * vE; vN = n; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
}`;
const SHARD_FRAG = /* glsl */ `
uniform vec3 uCamPos, uSunDir; varying vec3 vN, vW; varying float vE; varying vec3 vCut;
void main(){
  vec3 V = normalize(uCamPos - vW), N = normalize(vN); float f = pow(1. - abs(dot(N, V)), 3.); vec3 R = reflect(-V, N);
  float g = pow(max(dot(R, uSunDir), 0.), 90.) * 14. + pow(max(dot(R, uSunDir), 0.), 8.) * .5;
  float w = .5 + .5 * sin(R.x * 9. + R.y * 5.);                                        // what little there is to reflect goes by in bands
  gl_FragColor = vec4((vec3(1., .97, .92) * g + vec3(.42, .60, .62) * (f * 1.6 + .10) * w + vec3(.02, .05, .052)) , (.16 + .6 * f + min(g, 1.) * .4) * vE); vec3 ew = vCut / max(fwidth(vCut), 1e-5); float cut = smoothstep(2.4, .6, min(ew.x, min(ew.y, ew.z))); gl_FragColor += vec4(vec3(.34, .52, .50) * cut * (.06 + .9 * w * w), cut * .3) * vE;   // a cut edge carries light
}`;

// ── the torch: a short dense column of gas, marched in its own unit cylinder. Shock diamonds where the core pinches.
const PLUME_VERT = /* glsl */ `
uniform vec3 uCamPos; varying vec3 vO, vP;
void main(){ vP = position; vO = (inverse(modelMatrix) * vec4(uCamPos, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const PLUME_FRAG = /* glsl */ `
${NOISE}
uniform float uTime, uK, uAsp, uSeed; uniform vec3 uHue; varying vec3 vO, vP;
void main(){
  vec3 rd = normalize(vP - vO), ro = vP; float a = max(dot(rd.xy, rd.xy), 1e-5), b = dot(ro.xy, rd.xy), c = dot(ro.xy, ro.xy) - 1.;
  float t1 = (-b + sqrt(max(b * b - a * c, 0.))) / a; t1 = min(t1, ((rd.z > 0. ? 1. : 0.) - ro.z) / (abs(rd.z) < 1e-4 ? 1e-4 : rd.z));
  float st = max(t1, 0.) / 14., len = st * length(vec3(rd.xy, rd.z * uAsp)), j = hash13(vec3(gl_FragCoord.xy, uSeed)); vec3 col = vec3(0.);
  for (int i = 0; i < 14; i++){
    vec3 p = ro + rd * st * (float(i) + j); float z = clamp(p.z, 0., 1.), r = length(p.xy);
    float n = vnoise(vec3(p.xy * 3.2, z * 7. - uTime * 16.) + uSeed), cell = z * 5.4;
    float pinch = .55 + .45 * abs(cos(3.14159 * cell)), rc = .34 * pinch * (1. - .72 * z);
    float core = smoothstep(rc, rc * .2, r) * exp(-z * 3.1);
    float disk = exp(-pow((fract(cell) - .5) * 5.5, 2.)) * smoothstep(rc * 1.35, 0., r) * exp(-z * 2.) * smoothstep(.02, .08, z);
    float rs = .40 + .32 * sqrt(z), sheath = exp(-pow(r / rs, 2.) * 3.6) * pow(1. - z, 1.9) * (.45 + 1.1 * n) * smoothstep(0., .03, z);
    col += (vec3(1., .90, .74) * core * 5. + vec3(1., .80, .52) * disk * 9. + mix(vec3(1., .40, .10), vec3(.75, .13, .035), z) * sheath * 1.5) * (1. - r * r);
  }
  gl_FragColor = vec4(col * len * uK * uHue, 1.);
}`;

const SPARK_VERT = /* glsl */ `
attribute vec3 aDir; attribute float aR; uniform float uT, uPx; uniform vec3 uKick; varying float vA;
void main(){
  float t = uT * (.6 + aR * .8);
  vec3 p = position + (aDir * (1.4 + aR * 2.4) + uKick * 2.) * t - vec3(0., 1.6, 0.) * t * t; vec4 mv = modelViewMatrix * vec4(p, 1.);
  vA = pow(max(1. - t / .75, 0.), 2.) * step(.001, uT) * step(aR, length(uKick) * 1.3);
  gl_PointSize = uPx * (2. + aR * 3.) * clamp(18. / -mv.z, .6, 8.); gl_Position = projectionMatrix * mv;
}`;
const SPARK_FRAG = `varying float vA; void main(){ float r = smoothstep(.5, .0, length(gl_PointCoord - .5)); gl_FragColor = vec4(vec3(1., .70, .36) * 5. * r * vA, 1.); }`;

// T(g + d) · R · s · T(−g)
const eT = new V3();
function about(M, g, d, q, s = 1) {
  M.makeRotationFromQuaternion(q);
  if (s !== 1) M.scale(eT.setScalar(s));
  eT.copy(g).applyMatrix4(M).negate().add(g).add(d);
  return M.setPosition(eT);
}

/** assets: { gltf, renderer, maps, spec } — gltf is the ship's glb, parsed; maps: { base, orm, normal } as data URLs (src/ships/<id>.js); renderer (optional) lets the maps go to the GPU before the first frame;
 *  spec (optional): fields laid over the glb's own, for what is tuned in the game and not in Blender. coat (0…1): a lacquer over the paint, on what is smooth and not metal */
export function makeShip(U, { gltf, renderer, maps: mapUrls, spec: over }) {
  const X = gltf.scene.userData, Q = X.Q, NP = X.parts.length, ID = {}, S = { ...(X.spec ?? V5_SPEC(X)), ...over }, MID = new V3().fromArray(S.mid);
  X.parts.forEach((p, i) => { ID[p.n] = i; });
  const root = new THREE.Group(), hull = new THREE.Group(), body = new THREE.Group(), legsGroup = new THREE.Group(); // legsGroup: empty, the gear is part of the body; main and collapse still switch it
  root.add(hull); hull.add(body);

  // ── uniforms every material shares
  const uPM = { value: Array.from({ length: NP }, () => new M4()) }, uPA = { value: Array.from({ length: NP }, () => new THREE.Vector4()) }; // uPA: x heat, y soot
  const uPC = { value: X.parts.map((p) => { const c = new V3().fromArray(p.c), h = new V3().fromArray(p.h), d = new V3(0, -0.2, 0.2).add(MID).sub(c); d.y *= 0.6; if (d.length() < 0.8) d.set(0.15, 0.1, p.n === S.main ? 1 : -1); d.normalize(); const r = Math.abs(d.x) * h.x + Math.abs(d.y) * h.y + Math.abs(d.z) * h.z; return new THREE.Vector4(d.x / r, d.y / r, d.z / r, -d.dot(c) / r); }) }; // which end of a part was torn off: −1 … 1 along it
  const uDmg = { value: 0 }, uG = { value: new Float32Array(6) }, uCab = { value: new THREE.Vector4(...S.cab.at, 0) }, uCrack = { value: 0 }, uCabG = { value: 0 }, uInner = { value: 0 }, IN = S.inner;
  const shared = { uPM, uPA, uPC, uDmg, uCab, uInner, uTime: U.uTime }, INNER = (x) => (IN ? `{ float il = ${x}; totalEmissiveRadiance += (diffuseColor.rgb + .02) * ${vec(IN.c)} * il * il * uInner; }` : '');

  // ── maps: data URLs on an <img>, so nothing is fetched
  const maps = {}, ready = Promise.all(['base', 'orm', 'normal'].map((k) => [k, mapUrls[k]]).map(async ([k, url]) => {
    const im = new Image(); im.src = url; await im.decode();
    const t = maps[k]; t.image = im; t.needsUpdate = true; renderer?.initTexture(t);
  }));
  for (const k of ['base', 'orm', 'normal']) { const t = maps[k] = new THREE.Texture(); t.flipY = false; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (k === 'base') t.colorSpace = THREE.SRGBColorSpace; }

  // ── materials
  const shellMat = new THREE.MeshStandardMaterial({ map: maps.base, normalMap: maps.normal, aoMap: maps.orm, roughnessMap: maps.orm, metalnessMap: maps.orm, metalness: 1, roughness: 1, envMapIntensity: 1 });
  shellMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared); partVert(sh, NP, Q, S.cab);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${SCORCH(S)}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .92, scorch);')
      .replace('#include <metalnessmap_fragment>', (IN ? 'float metalnessFactor = 0.;' : '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - scorch;')
        // the lacquer: what is already smooth and is not metal gets smoother still. A real clear coat (MeshPhysicalMaterial) was measured at 8 % of the frame on foot beside the hull
        + (S.coat ? `\nroughnessFactor *= 1. - ${(0.55 * S.coat).toFixed(3)} * (1. - smoothstep(.34, .62, roughnessFactor)) * (1. - metalnessFactor);` : ''))
      .replace('#include <emissivemap_fragment>', EMBER(S) + INNER('texture2D(metalnessMap, vMetalnessMapUv).b * (1. - scorch * .8)'));
  };
  const mechMat = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 1 });
  mechMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uG }); partVert(sh, NP, Q, S.cab, 'attribute vec4 _col, _srf; varying vec4 vC, vS;', 'vC = _col; vS = _srf;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG}\nvarying vec4 vC, vS; uniform float uG[6];`)
      .replace('#include <color_fragment>', `
        float gr = vnoise(vRest * 9.) * .6 + vnoise(vRest * 47.) * .4, ao_ = vC.a, grime = clamp((.72 - ao_) * 1.05 + (gr - .55) * .8, 0., 1.);
        diffuseColor.rgb = vC.rgb * vC.rgb * (.90 + .75 * gr); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.075, .057, .040), grime * .55);${SCORCH(S)}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vS.x + (gr - .5) * .34 + grime * .25 + scorch * .3, .10, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vS.y * (1. - grime * .7) * (1. - scorch);')
      .replace('#include <emissivemap_fragment>', `${EMBER(S)}${INNER('1. - vS.w')}
        { int gi = int(vS.z * 5. + .5); if (gi > 0) totalEmissiveRadiance += (gi == 5 ? mix(vec3(1., .20, .04), vec3(1., .62, .30), clamp(uG[5] * .4, 0., 1.)) : vC.rgb * vC.rgb) * uG[gi]; }`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= ao_; reflectedLight.indirectSpecular *= mix(ao_, 1., .15); reflectedLight.directDiffuse *= mix(1., ao_, .3); reflectedLight.directSpecular *= mix(1., ao_, .3);');
  };
  const GL = S.glass, glassMat = (side) => {
    const thru = GL.through && side === THREE.BackSide;
    const m = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: GL.rough ?? 0.055, metalness: 0, envMapIntensity: GL.env ?? 1.7, side, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: thru ? THREE.ZeroFactor : THREE.OneFactor, blendDst: thru ? THREE.SrcColorFactor : THREE.OneMinusSrcAlphaFactor, toneMapped: !thru });
    const uTint = { value: new THREE.Vector2(...(side === THREE.BackSide ? GL.back ?? [0, 0] : GL.a)) }, uStreak = { value: side === THREE.BackSide ? 0 : 1 };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, shared, { uCrack, uTint, uStreak, uCabG }); partVert(sh, NP, Q, S.cab);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG}\nuniform float uCrack, uStreak, uCabG; uniform vec2 uTint;`)
        .replace('#include <opaque_fragment>', thru ? THROUGH_FRAG(GL) : `vec3 irr_ = reflectedLight.indirectDiffuse + reflectedLight.directDiffuse;${GLASS_FRAG(GL)}`);
    };
    return m;
  };
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depthMat.onBeforeCompile = (sh) => {
    sh.uniforms.uPM = uPM;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute float _part; uniform mat4 uPM[${NP}];`).replace('#include <begin_vertex>', `vec3 transformed = (uPM[int(_part + .5)] * vec4(position * ${Q.toFixed(4)}, 1.)).xyz;`);
  };

  // ── meshes
  const geo = {}; gltf.scene.traverse((o) => { if (o.isMesh) geo[o.name] = o.geometry; });
  const add = (g, m, order = 0, solid = true) => {
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.castShadow = o.receiveShadow = solid;
    if (solid) o.customDepthMaterial = depthMat;
    body.add(o); return o;
  };
  add(geo.shell, shellMat); for (const k of ['mech0', 'mech1']) if (geo[k]) add(geo[k], mechMat);
  const glass = geo.glass && GL ? [add(geo.glass, glassMat(THREE.BackSide), 1, false), add(geo.glass, glassMat(THREE.FrontSide), 2, false)] : [], glassPart = glass.length ? Math.round(geo.glass.attributes._part.getX(0)) : -1;

  // ── the heart: nothing to see any more, main still lerps its scale
  const heart = new THREE.Object3D(); heart.position.fromArray(X.seat); body.add(heart);

  // ── drives: one torch each, and one light for them all
  const plumeGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, false); plumeGeo.translate(0, 0.5, 0); plumeGeo.rotateX(Math.PI / 2);
  const plumes = S.drives.map((d, i) => {
    const u = { uCamPos: U.uCamPos, uTime: U.uTime, uK: { value: 0 }, uAsp: { value: 4 }, uSeed: { value: i * 3.7 }, uHue: { value: new V3(...(d.c ?? [1, 1, 1])) } };
    const m = new THREE.Mesh(plumeGeo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: PLUME_VERT, fragmentShader: PLUME_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.renderOrder = 5; m.frustumCulled = false; body.add(m);
    return { m, u, at: new V3().fromArray(d.at), on: ID[d.on] ?? -1, R: d.R, L: d.L, sick: !!d.sick };
  });
  const torchLight = new THREE.PointLight(0xff9a63, 0, 40, 1.8); if (IN) torchLight.color.setRGB(...IN.c); torchLight.position.fromArray(S.torch); body.add(torchLight);

  // ── points on the hull: what the summon draws the ship with, and where the sparks fly from
  const NSH = 2048, shapeRest = [], shapeN = [];
  {
    const g = geo.shell, p = g.attributes.position, n = g.attributes.normal, pt = g.attributes._part, ix = g.index, hid = new Set((S.thin ?? []).map((k) => ID[k]));
    const a = new V3(), b = new V3(), c = new V3(), nt = ix.count / 3, cum = new Float32Array(nt), e = new V3(), f = new V3(), out = new V3(); let tot = 0;
    const tri = (i) => { a.fromBufferAttribute(p, ix.getX(i * 3)); b.fromBufferAttribute(p, ix.getX(i * 3 + 1)); c.fromBufferAttribute(p, ix.getX(i * 3 + 2)); };
    for (let i = 0; i < nt; i++) { tri(i); e.subVectors(b, a); f.subVectors(c, a); let ar = e.cross(f).length(); const k = pt.getX(ix.getX(i * 3)); if (hid.has(k)) ar *= 0.4; out.fromBufferAttribute(n, ix.getX(i * 3)); f.fromArray(X.parts[k].c).multiplyScalar(-1 / Q).add(a); if (out.dot(f) < 0) ar = 0; tot += ar; cum[i] = tot; } // facing back to its own part's centre = an inside wall
    for (let s = 0; s < NSH; s++) {
      const r = rng() * tot; let lo = 0, hi = nt - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
      tri(lo); let u = rng(), v = rng(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      shapeRest.push(new V3().copy(a).addScaledVector(b.sub(a), u).addScaledVector(c.sub(a), v).multiplyScalar(Q)); shapeN.push(new V3().fromBufferAttribute(n, ix.getX(lo * 3)));
    }
  }
  const shapePool = shapeRest.map(() => new V3()); let shapeOut = shapePool;

  const NS = 160, sGeo = new THREE.BufferGeometry(), sparkU = { uT: { value: 9 }, uPx: { value: Math.min(globalThis.devicePixelRatio || 1, 1.5) }, uKick: { value: new V3() } };
  {
    const a = new Float32Array(NS * 3), b = new Float32Array(NS * 3), c = new Float32Array(NS);
    for (let i = 0; i < NS; i++) { shapeRest[i].toArray(a, i * 3); b.set([shapeN[i].x + (rng() - 0.5) * 0.9, shapeN[i].y + (rng() - 0.5) * 0.9, shapeN[i].z + (rng() - 0.5) * 0.9], i * 3); c[i] = rng(); }
    sGeo.setAttribute('position', new THREE.BufferAttribute(a, 3)); sGeo.setAttribute('aDir', new THREE.BufferAttribute(b, 3)); sGeo.setAttribute('aR', new THREE.BufferAttribute(c, 1));
  }
  const sparks = new THREE.Points(sGeo, new THREE.ShaderMaterial({ uniforms: sparkU, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false; sparks.renderOrder = 6; body.add(sparks);

  // ── the canopy again, already in pieces: 96 shards cut along its triangles, each with its own way out
  const shardU = { uCamPos: U.uCamPos, uSunDir: U.uSunDir, uW0: { value: new M4() }, uVel: { value: new V3() }, uN: { value: new V3() }, uT: { value: 0 }, uK: { value: 1 } };
  const shards = glassPart < 0 ? null : (() => {
    const g = geo.glass.toNonIndexed(), p = g.attributes.position, n = g.attributes.normal, N = p.count, P = new Float32Array(N * 3), NN = new Float32Array(N * 3), C = new Float32Array(N * 3), Vv = new Float32Array(N * 3), W = new Float32Array(N * 3), v = new V3(), m = new V3(), mid = new V3().fromArray(GL.at);
    const cells = Array.from({ length: 96 }, () => { const i = Math.floor(rng() * N); return { at: new V3().fromBufferAttribute(p, i).multiplyScalar(Q), k: 0.7 + rng() * 0.9, sum: new V3(), n: 0 }; }), who = new Uint8Array(N / 3);
    for (let i = 0; i < N; i++) { v.fromBufferAttribute(p, i).multiplyScalar(Q); v.toArray(P, i * 3); m.fromBufferAttribute(n, i).toArray(NN, i * 3); }
    for (let t = 0; t < N / 3; t++) { m.set(0, 0, 0); for (let j = 0; j < 3; j++) m.add(v.fromArray(P, (t * 3 + j) * 3)); m.divideScalar(3); let bd = 1e9; cells.forEach((c, i) => { const d = m.distanceTo(c.at) * c.k; if (d < bd) { bd = d; who[t] = i; } }); cells[who[t]].sum.add(m); cells[who[t]].n++; }
    for (const c of cells) { c.c = c.sum.divideScalar(Math.max(c.n, 1)); c.v = c.c.clone().sub(mid).normalize().multiplyScalar(2.5 + rng() * 6 / (1 + c.n / 60)); c.w = new V3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize().multiplyScalar(1.5 + rng() * 9 / (1 + c.n / 40)); }
    for (let i = 0; i < N; i++) { const c = cells[who[(i / 3) | 0]]; c.c.toArray(C, i * 3); c.v.toArray(Vv, i * 3); c.w.toArray(W, i * 3); }
    // the outline of each shard: barycentrics, with the edges inside a shard pushed out of reach
    const vi = geo.glass.index.array, nb = new Map(), aE = new Float32Array(N * 3), ek = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);
    for (let i = 0; i < N; i++) { const t = (i / 3) | 0, k = ek(vi[i], vi[t * 3 + (i + 1) % 3]); nb.set(k, (nb.get(k) ?? 0) + (nb.has(k) ? -who[t] : who[t] + 1)); } // left with 1 when both sides are the same shard
    for (let i = 0; i < N; i++) { const t = (i / 3) | 0, j = i % 3, inner = nb.get(ek(vi[t * 3 + (j + 1) % 3], vi[t * 3 + (j + 2) % 3])) === 1; for (let q = 0; q < 3; q++) aE[(t * 3 + q) * 3 + j] = (q === j ? 1 : 0) + (inner ? 9 : 0); }
    const o = new THREE.BufferGeometry(); o.setAttribute('aE', new THREE.BufferAttribute(aE, 3)); for (const [k, a] of [['position', P], ['normal', NN], ['aC', C], ['aV', Vv], ['aW', W]]) o.setAttribute(k, new THREE.BufferAttribute(a, 3));
    const s = new THREE.Mesh(o, new THREE.ShaderMaterial({ uniforms: shardU, vertexShader: SHARD_VERT, fragmentShader: SHARD_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide })); s.frustumCulled = false; s.renderOrder = 4; body.add(s); return s;
  })();
  // hidden things are drawn as nothing, never switched off: their buffers are on the GPU from the first frame
  const show = (o, on) => o?.geometry.setDrawRange(0, on ? Infinity : 0); show(shards, false); show(sparks, false);

  // ── the parts
  const mid = MID, inHinge = new Set(S.hinge?.parts ?? []), HOLD = S.hold ?? {}, HEAVY = S.heavy ?? {}, HOME = S.home ?? {};
  const parts = X.parts.map((p, i) => {
    const c = new V3().fromArray(p.c), pv = new V3().fromArray(p.p), h = new V3().fromArray(p.h), vol = Math.max(h.x * h.y * h.z, 1e-4), o = S.dart?.[p.n], out = c.clone().sub(mid); out.x += (rng() - 0.5) * 0.4; out.y += 0.3; out.normalize();
    const v3 = (a) => new V3().fromArray(a ?? [0, 0, 0]);
    return {
      n: p.n, i, c, pv, rad: h.length() * 0.8, seed: rng(), home: (HOME[p.n] ?? 0.5) * 0.97 + (i % 7) * 0.006, dart: o ? { d: v3(o.d), r: v3(o.r), g: o.g ? v3(o.g) : pv.clone(), w: (o.w ?? 0) * 0.5 } : null, hinge: inHinge.has(p.n),
      open: 0, openV: 0, off: new V3(), vel: new V3(), n0: out, stiff: 240 + rng() * 260, loose: HEAVY[p.n] >= 5 ? 0.15 : 0.5 + rng() * 0.7, locked: true,
      sD: out.clone().multiplyScalar(3.2 + rng() * 2.6).add(new V3((rng() - 0.5) * 1.6, 0.8 + rng() * 1.6, (rng() - 0.5) * 1.6)), sQ: new Q4().setFromAxisAngle(new V3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(), (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 1.1)),
      mass: HEAVY[p.n] ?? clamp(vol * 6, 0.25, 3),
      // as a free body: x where its centre is, q how far it has turned since it let go, W0 where every vertex was then
      free: false, x: new V3(), x0: new V3(), v: new V3(), q: new Q4(), w: new V3(), W0: new M4(), D: new M4(), hid: false, freeT: 0,
    };
  });
  const P = (n) => parts[ID[n]], leader = (p) => P(HOLD[p.n]) ?? p, LOSE = (S.lose ?? []).filter(([, n]) => n in ID).slice(0, 4);
  for (const p of parts) p.lead = leader(p);
  const pist = (X.pist ?? []).map((p) => { const A = new V3().fromArray(p.A), B = new V3().fromArray(p.B); return { a: ID[p.a], b: ID[p.b], pa: ID[p.pa], pb: ID[p.pb], A, B, dir: B.clone().sub(A).normalize() }; });
  const legs = (S.legs ?? []).map((l) => { const H = P(l.arm).pv, A = P(l.foot).pv, dy = A.y - H.y, dz = A.z - H.z, L = Math.hypot(dy, dz); return { arm: ID[l.arm], foot: ID[l.foot], H, A, L, sgn: Math.sign(dz), th0: Math.asin(dy / L), k: 1, delay: l.delay ?? 0, rest: new V3() }; });
  const floats = !legs.length, SPRING = floats ? 9 : 70, DAMP = floats ? 4.4 : 7.5, SINK = floats ? 0.5 : 0.4; let settle = 1; // no legs: what holds it up is slow and soft, and there is a lot of hull on it
  const ANKLE = 0.16;
  const muz = X.muzzle.map((m) => new V3().fromArray(m)), rec = [0, 0].map(() => ({ x: 0, v: 0, hot: 0 })), GUN = [0, 1].map((i) => ID[S.guns?.[i]] ?? -1);
  const lampO = new V3().fromArray(X.lamp.o), lampN = new V3().fromArray(X.lamp.n), keelP = new V3().fromArray(X.keel), SEAT = new V3().fromArray(X.seat);
  const spin = Object.fromEntries(Object.entries(S.spin ?? {}).map(([n, [ax, k]]) => [ID[n], { ax: ax === 'x' ? XAX : ZAX, k, a: 0, v: 0 }]));

  // ── state
  const M = uPM.value, tM = new M4(), inv = new M4(), tv = new V3(), tw = new V3(), tq = new Q4(), tq2 = new Q4(), tE = new THREE.Euler(), zero = new V3();
  let target = 1, since = 9, planted = true, springY = 0, springV = 0, lift = 0, lastBoost = 0, igniteT = 9, matK = 1, mergeK = 0, pilotK = 0, hitT = 9, hitK = 0, dmg = 0, crackT = 0, lamp = 0, canopy = 0, canopyV = 0, now = 0, wT = 0, hasPrev = false;
  const prevW = new V3(), prevV = new V3(), bodyV = new V3(), acc = new V3(), qInv = new Q4(), hitArg = { p: new V3(), v: new V3() };

  // a part lets go: from here on it is a body of its own in the world
  function release(p, vel, burst, n) {
    p.free = true; p.freeT = 0; p.q.identity(); p.x0.copy(p.c).applyMatrix4(M[p.i]).applyMatrix4(body.matrixWorld); p.x.copy(p.x0);
    for (const o of parts) if (o === p || (o.lead === p && !o.free)) { o.W0.multiplyMatrices(body.matrixWorld, M[o.i]); if (o !== p) { o.free = true; o.freeT = 0; } }
    const m = Math.sqrt(p.mass);
    tv.copy(mid).applyMatrix4(body.matrixWorld); tv.subVectors(p.x0, tv).normalize();
    p.v.copy(vel).multiplyScalar(0.72 + 0.28 / m).addScaledVector(tv, burst * (0.5 + p.seed) / m).addScaledVector(n, burst * (0.35 + 0.5 * p.seed) / m);
    p.v.x += (rng() - 0.5) * burst * 0.5 / m; p.v.y += (rng() - 0.35) * burst * 0.5 / m; p.v.z += (rng() - 0.5) * burst * 0.5 / m;
    p.w.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize().multiplyScalar((0.35 + rng() * 1.5) * burst * 0.33 / p.mass ** 0.6).clampLength(0, 9);
  }
  function fly(p, dt) { // one step, and D = everything it has moved since it let go
    p.freeT += dt;
    p.v.multiplyScalar(Math.exp(-0.15 * dt)); p.v.y -= 0.35 * dt;
    p.x.addScaledVector(p.v, dt);
    const r = api.wreckHit?.(hitArg.p.copy(p.x), hitArg.v.copy(p.v), p.rad);
    if (r) { const vn = p.v.dot(r); if (vn < 0) { p.v.addScaledVector(r, -1.35 * vn); tv.crossVectors(r, p.v).multiplyScalar(0.5 / Math.max(p.rad, 0.3)); p.w.multiplyScalar(0.6).add(tv).clampLength(0, 9); p.x.addScaledVector(r, 0.02); } }
    const a = p.w.length() * dt; if (a > 1e-6) p.q.premultiply(tq.setFromAxisAngle(tv.copy(p.w).normalize(), a));
    about(p.D, p.x0, tv.subVectors(p.x, p.x0), p.q);
  }

  const api = {
    root, hull, legsGroup, heart, K: SHIP_K, depth: 2.2, ready,
    crystalU: { uGlow: { value: 0 } },
    onTouch: null, onIgnite: null, wrecked: false, wreckT: 0,

    // land: 0 fly / 1 land. groundAt(worldVec3) → world y or null. o: { boost, thrust, kneel } 0..1. Returns how planted the gear is.
    animate(dt, t, land, groundAt, o = {}) {
      const boost = clamp(o.boost ?? 0, 0, 1), thrust = o.thrust ?? 0, kneel = o.kneel ?? 0, glow = api.crystalU.uGlow.value, sdt = Math.min(dt, 1 / 30);
      now = t; hitT += dt; igniteT += dt;
      if (land !== target) { target = land; since = 0; }
      since += dt;
      // the hull sits low on its gear and hangs higher when it flies; it leaves the ground before the legs fold
      lift = clamp(lift + (target ? (since > 0.35 ? -dt / 1.05 : 0) : dt / 1.1), 0, 1);
      springV += (-springY * SPRING - springV * DAMP) * sdt; springY += springV * sdt;
      body.position.y = ease(lift) * LIFT + springY - kneel * SINK;
      if (floats) { const q = (1 - lift) * (1 - 0.6 * kneel); body.position.y += (Math.sin(t * 0.83) * 0.035 + Math.sin(t * 0.37 + 1) * 0.03) * q; body.rotation.set(Math.sin(t * 0.53 + 2) * 0.006 * q, 0, Math.sin(t * 0.41) * 0.008 * q); }
      root.updateMatrixWorld(true);
      inv.copy(body.matrixWorld).invert();

      // what the frame feels: how the hull's velocity changes, in its own axes
      tw.copy(mid).applyMatrix4(body.matrixWorld);
      if (!hasPrev || dt <= 0 || tw.distanceToSquared(prevW) > 900) { prevV.set(0, 0, 0); acc.set(0, 0, 0); hasPrev = true; }
      else { bodyV.subVectors(tw, prevW).divideScalar(dt); tv.subVectors(bodyV, prevV).divideScalar(dt).clampLength(0, 160); prevV.copy(bodyV); body.getWorldQuaternion(qInv).invert(); acc.lerp(tv.applyQuaternion(qInv), 1 - Math.exp(-dt * 25)); }
      prevW.copy(tw);

      const shown = matK > 0.001 && !api.wrecked, mm = clamp(matK, 0, 1), hit = hitK * Math.max(0, 1 - hitT / 0.5);
      canopyV += ((Math.max(kneel, mergeK) * (S.hinge?.a ?? 0) - canopy) * 46 - canopyV * 11.5) * sdt; canopy += canopyV * sdt;
      for (let i = 0; i < 2; i++) { const r = rec[i]; r.v += (-r.x * 900 - r.v * 34) * sdt; r.x += r.v * sdt; r.hot *= Math.exp(-dt * 7); }
      const rattle = (0.0010 + 0.0035 * boost + 0.004 * dmg + 0.02 * hit) * (0.3 + 0.7 * glow);

      if (!api.wrecked) for (const p of parts) {
        const m = M[p.i], e = clamp((mm - p.home) / 0.26, 0, 1);
        if (e >= 1 && !p.locked) { p.locked = true; p.vel.addScaledVector(p.n0, -0.55 / Math.sqrt(p.mass)); }  // it goes home with a knock
        if (e < 1) p.locked = false;
        // one spring each: bolted plates hardly move, the light ones chatter
        p.vel.addScaledVector(p.off, -p.stiff * sdt).multiplyScalar(Math.exp(-9 * sdt)).addScaledVector(acc, -0.045 * p.loose * sdt); p.off.addScaledVector(p.vel, sdt).clampLength(0, 0.035 * p.loose);
        if (p.free) continue;
        const D = p.dart; tq.identity(); tv.copy(p.off);
        const rk = rattle * p.loose; tv.x += Math.sin(t * 61 + p.seed * 40) * rk; tv.y += Math.sin(t * 73 + p.seed * 70) * rk;
        if (D) {
          const want = ease(clamp((boost - D.w) / 0.5, 0, 1));
          p.openV += ((want - p.open) * 130 - p.openV * 15) * sdt; p.open += p.openV * sdt;
          tv.addScaledVector(D.d, p.open); tq.setFromEuler(tE.set(D.r.x * p.open, D.r.y * p.open, D.r.z * p.open));
          about(m, D.g, tv, tq);
        } else about(m, p.pv, tv, tq);
        const sp = spin[p.i];
        if (sp) { sp.v = lerp(sp.v, 0.25 * glow + thrust * 3 + boost * sp.k, 1 - Math.exp(-dt * 1.6)); sp.a += sp.v * dt; m.multiply(about(tM, p.pv, zero, tq.setFromAxisAngle(sp.ax, sp.a))); }
        for (let i = 0; i < 2; i++) if (p.i === GUN[i]) m.elements[14] += rec[i].x;
        if (p.hinge) m.premultiply(about(tM, p.pv, zero, tq.setFromAxisAngle(XAX, canopy * (S.hinge.k?.[p.n] ?? 1))));
        p.e = e;
      }

      // ── gear, if it has any: a trailing arm per leg. Its angle is whatever puts the shoe on the ground, so the hull's spring is the hydraulics' work
      let minK = 1;
      if (floats) { if (since > (target ? 0 : 0.45)) settle = clamp(settle + (target ? dt / 0.95 : -dt / 1.15), 0, 1); minK = settle * (1 - lift); }
      for (const l of legs) {
        if (since > (target ? l.delay : 0.45 + l.delay)) l.k = clamp(l.k + (target ? dt / 0.95 : -dt / 1.15), 0, 1);
        const k = ease(l.k); let th = lerp(FOLD, -HANG, k);
        l.rest.copy(l.A).setY(0); tv.copy(l.rest).applyMatrix4(body.matrixWorld);
        const g = k > 0.2 && !api.wrecked ? groundAt(tv) : null; let on = false;
        if (g !== null && g !== undefined) { const need = Math.asin(clamp((g + ANKLE - tv.y - l.H.y) / l.L, -0.999, 0.35)); if (need >= th) { th = need; on = true; } } // body space y = world y below the hull's origin; the hull's tilt on the ground is under a degree
        minK = Math.min(minK, l.k * (1 - lift));   // a leg that hangs over an edge still counts: it is as far down as it goes
        if (api.wrecked) continue;
        const a = P0(l.arm), f = P0(l.foot);
        if (!a.free) { about(M[l.arm], l.H, a.off, tq.setFromAxisAngle(XAX, -l.sgn * (th - l.th0))); }
        if (!f.free) { tv.copy(l.A).applyMatrix4(M[l.arm]).sub(l.A); about(M[l.foot], l.A, tv, tq.setFromAxisAngle(XAX, on ? 0 : -l.sgn * (th * 0.35 + 0.1))); }
      }
      // ── pistons: the barrel looks at the rod, the rod looks at the barrel
      if (!api.wrecked) for (const p of pist) {
        tv.copy(p.A).applyMatrix4(M[p.pa]); tw.copy(p.B).applyMatrix4(M[p.pb]);
        tq.setFromUnitVectors(p.dir, eT2.subVectors(tw, tv).normalize());
        if (!parts[p.a].free) about(M[p.a], p.A, tv.sub(p.A), tq); if (!parts[p.b].free) about(M[p.b], p.B, tw.sub(p.B), tq);
      }
      // ── coming together: each flies in, stops a hand short, and is driven home
      if (!api.wrecked) for (const p of parts) {
        const m = M[p.i];
        if (p.free) { if (p.lead === p) fly(p, dt); continue; }
        let s = p.n === S.pilot ? (pilotK > 0.001 ? 0.35 + 0.65 * ease(pilotK) : 0) : 1;
        if (p.e < 1) {
          const f = 1 - Math.pow(1 - clamp(p.e / 0.78, 0, 1), 3), gap = p.e < 0.9 ? 0.05 : 0.05 * (1 - sstep(0.9, 1, p.e));
          s *= sstep(0, 0.10, p.e); tv.copy(p.sD).multiplyScalar(1 - f).addScaledVector(p.n0, gap);
          m.premultiply(about(tM, p.c, tv, tq2.copy(p.sQ).slerp(QI, f), Math.max(s, 1e-5)));
        } else if (s !== 1) m.premultiply(about(tM, p.c, zero, QI, Math.max(s, 1e-5)));
      }
      // ── loose pieces and the wreck: world bodies, drawn from inside the hull's frame
      if (api.wrecked) { api.wreckT = wT += dt; for (const p of parts) if (p.lead === p) fly(p, dt); shardU.uT.value = wT; show(shards, wT < 9); }
      for (const p of parts) if (p.free) {
        const gone = !api.wrecked && p.lead.freeT > 7 ? 1e-5 : 1;
        M[p.i].multiplyMatrices(p.lead.free ? p.lead.D : p.D, p.W0).premultiply(inv); if (gone !== 1) M[p.i].scale(tv.setScalar(gone));
      }

      // ── light: it wakes in steps, and stutters when it is hurt
      const dark = hitT < 0.7 ? 0.35 + 0.65 * Math.abs(Math.sin(hitT * 57) * Math.sin(hitT * 23)) : 1;
      const sick = dmg > 0.2 ? (Math.sin(t * 13.1) + Math.sin(t * 31.7) + Math.sin(t * 5.3) > 1.9 - dmg * 2.4 ? 1 - dmg * 0.75 : 1) : 1;
      lamp = (api.wrecked ? Math.max(0, 0.6 - wT * 1.5) * Math.abs(Math.sin(wT * 41)) : 1) * dark * sick * (shown || api.wrecked ? sstep(0.7, 1, mm) : 0);
      const b = ease(boost), th = Math.max(thrust * 0.20 * (1 - land), b) * (shown ? 1 : 0), G = uG.value;
      G[1] = lamp * (0.35 + 2.7 * glow); G[2] = lamp * (0.25 + 1.7 * glow) * (0.85 + 0.15 * Math.sin(t * 3.1)); G[3] = lamp * (0.4 + 1.0 * glow) * (Math.sin(t * 2.2) > -0.4 ? 1 : 0.25);
      G[4] = lamp * (0.20 + 1.5 * glow + 5 * mergeK); G[5] = lamp * (0.05 + 0.5 * glow) + th * 4.2;
      if (IN) G[2] = uInner.value = lamp * (IN.rest * (0.72 + 0.28 * Math.sin(t * 0.9)) * (0.6 + 0.4 * glow) + IN.boost * th + 1.6 * mergeK);
      uCab.value.w = lamp * (0.5 + 3.5 * glow + 34 * mergeK * (0.85 + 0.15 * Math.sin(t * 23))); uCabG.value = lamp * (0.2 + mergeK * 2);
      const fl = 0.94 + 0.06 * Math.sin(t * 47) * Math.sin(t * 29);
      for (const q of plumes) {
        const k = q.sick && dmg > 0.55 ? th * (Math.sin(t * 19) > 0.2 ? 0.25 : 0.7) : th;
        q.u.uK.value = k * (1 + 0.7 * Math.max(0, 1 - igniteT / 0.5));
        const L = lerp(0.8, q.L, b) * fl * (1 + 0.35 * Math.max(0, 1 - igniteT / 0.35)), R = q.R * lerp(0.75, 1, b);
        if (th > 0.01) q.m.scale.set(R, R, L); else q.m.scale.setScalar(1e-4); q.u.uAsp.value = L / R; q.m.position.copy(q.at); if (q.on >= 0) q.m.position.applyMatrix4(M[q.on]);
      }
      torchLight.intensity = th * 70 * fl;
      if (boost > 0.5 && lastBoost <= 0.5) { igniteT = 0; api.onIgnite?.(); }
      lastBoost = boost;
      uDmg.value += (dmg - uDmg.value) * (1 - Math.exp(-dt * 5)); uCrack.value += ((dmg > 0.5 ? clamp((dmg - 0.35) * 1.7, 0, 1) : 0) - uCrack.value) * (1 - Math.exp(-dt * 14));
      for (const p of parts) { const u = uPA.value[p.i]; u.x = p.free ? Math.exp(-p.lead.freeT * 1.15) * 1.25 : 0; u.y = api.wrecked ? 0.62 : p.free ? 0.45 : 0; }
      for (let i = 0; i < 2; i++) if (GUN[i] >= 0) uPA.value[GUN[i]].x = Math.max(uPA.value[GUN[i]].x, rec[i].hot * 0.5);
      sparkU.uT.value = hitT; show(sparks, hitT < 0.9);
      for (const g of glass) g.visible = !api.wrecked;

      // the weight arrives: the hull sinks into its gear and creaks back up
      const down = minK > 0.97;
      if (down && !planted) { springV -= floats ? 0.45 : 1.9; api.onTouch?.(); }
      planted = down;
      return down ? 1 : minK;
    },

    // 0 = not there, 1 = solid. Bones, machinery, skin, glass: each part flies in and locks.
    materialize(k) { matK = clamp(k, 0, 1); },
    // 0..1 while a body streams in or out: the canopy stands open and the cockpit floods with light
    merge(k) { mergeK = clamp(k, 0, 1); },
    // the figure in the seat
    pilot(k) { pilotK = clamp(k, 0, 1); },
    // a knock: dirLocal in the ship's frame (toward where it came from), strength 0..1
    impact(dirLocal, k = 1) {
      hitT = 0; hitK = clamp(k, 0, 1); sparkU.uKick.value.copy(dirLocal).multiplyScalar(-hitK);
      for (const p of parts) { p.vel.addScaledVector(dirLocal, -hitK * (0.5 + p.seed) * p.loose); p.vel.addScaledVector(p.n0, hitK * (p.seed - 0.3) * p.loose); }
    },
    // 0..1, stays: soot and stuttering lamps, then plates let go and the canopy cracks
    damage(k) {
      dmg = clamp(k, 0, 1);
      if (api.wrecked) return;
      for (const [at, n] of LOSE) {
        const p = P(n);
        if (dmg >= at && !p.free) { p.lead = p; release(p, bodyV, 5, tw.set(0, 0.5, 0)); }
        else if (dmg < at && p.free) p.free = false;
      }
    },
    // up to 4 world points where plates are missing → how many
    wounds(out) { let n = 0; for (const [, k] of LOSE) { const p = P(k); if (p.free && !api.wrecked && n < 4) body.localToWorld((out[n] ??= new V3()).copy(p.c).lerp(mid, 0.25)), n++; } return n; },
    // it comes apart. vel: the ship's velocity (world), n: which way the blow throws it (world), k: how hard. hit(pos, vel, radius) → a surface normal, or nothing
    wreck({ vel = zero, n = zero, k = 1, hit = null } = {}) {
      if (api.wrecked) return;
      root.updateMatrixWorld(true);
      if (hit) api.wreckHit = hit; wT = 0; api.wreckT = 0; api.wrecked = true;
      for (const p of parts) if (!p.free) p.lead = leader(p); // what had already let go keeps flying on its own
      for (const p of parts) if (p.lead === p && !p.free) release(p, vel, 3 + 6 * k, n);
      for (const p of parts) if (p.lead !== p && !p.free) { p.free = true; p.W0.multiplyMatrices(body.matrixWorld, M[p.i]); } // its leader had already gone
      if (shards) shardU.uW0.value.multiplyMatrices(body.matrixWorld, M[glassPart]); shardU.uVel.value.copy(vel); shardU.uN.value.copy(n); shardU.uK.value = 0.6 + k * 0.7; shardU.uT.value = 0; show(shards, true);
      hitT = 0; hitK = 1;
    },
    wreckHit: null,
    // whole again; main brings it back with materialize(0…1)
    mend() {
      api.wrecked = false; api.wreckT = wT = 0; dmg = 0; uDmg.value = uCrack.value = 0; show(shards, false); hasPrev = false;
      for (const p of parts) { p.free = false; p.lead = leader(p); p.off.set(0, 0, 0); p.vel.set(0, 0, 0); p.open = p.openV = 0; }
    },
    // the two barrels: i = 0 right, 1 left
    muzzle(i, out) { out.copy(muz[i]); if (GUN[i] >= 0) out.applyMatrix4(M[GUN[i]]); return body.localToWorld(out); },
    recoil(i) { rec[i].v = 5.2; rec[i].hot = 1; },
    // one forward floodlight: where it is and where it looks, in the world. k: how bright it is now, 0..1
    lamps(out) { body.localToWorld(out.pos.copy(lampO)); out.dir.copy(lampN).transformDirection(body.matrixWorld); out.k = lamp; return out; },
    core(out) { return body.localToWorld(out.copy(SEAT)); },
    // n points on the assembled hull, world space; the array and its vectors are reused between calls
    shape(n) {
      root.updateMatrixWorld(true);
      while (shapePool.length < n) shapePool.push(new V3());
      if (shapeOut.length !== n) shapeOut = shapePool.slice(0, n);
      for (let i = 0; i < n; i++) body.localToWorld(shapeOut[i].copy(shapeRest[i % NSH]));
      return shapeOut;
    },
    keel(out) { return body.localToWorld(out.copy(keelP)); },
  };
  const P0 = (i) => parts[i], eT2 = new V3();
  return api;
}
