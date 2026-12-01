import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { NOISE, SKY, FOG } from './glsl.js';

export const SUN = new THREE.Vector3(-0.36, 0.14, -1).normalize();
export const CENTER = new THREE.Vector3(0, 620, 0); // the structure hangs in the void; nothing under it
export const PLATFORM = { center: new THREE.Vector3(0, 0, 1600), R: 34 }; // the only ground: it breaks when you leave it

// The gate: a triangular tunnel cut into the face that looks at (+x, +z), standing on the terrace at y 88.
// Frame: d = depth into the face from the terrace's inner edge, lat = across, h = above the terrace floor.
export const GATE = { y: 88, H: 16, W: 8, L: 74, c0: 346 * Math.SQRT1_2, sMin: 0.4, slope: 0.6187 };
GATE.mouth = new THREE.Vector3(GATE.c0 * Math.SQRT1_2, GATE.y + 6, GATE.c0 * Math.SQRT1_2); // structure-local
GATE.out = new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2);
// the second ending swallows the structure: from then on nothing of it is solid (collapse.js sets this)
let GONE = false;
export const setGone = (v) => { GONE = v; };
export function gateFrame(local) {
  const d = GATE.c0 - (local.x + local.z) * Math.SQRT1_2;
  const lat = (local.x - local.z) * Math.SQRT1_2;
  const h = local.y - GATE.y;
  const s = 1 - (1 - GATE.sMin) * THREE.MathUtils.clamp(d / GATE.L, 0, 1);
  return { d, lat, h, s };
}
// inside the tunnel's triangular section, shrunk by pad
export function inGate(local, pad = 0) {
  if (GONE) return false;
  const { d, lat, h, s } = gateFrame(local);
  if (d < GATE.slope * Math.max(h, 0) - 0.5 || d > GATE.L || h < -0.6) return false;
  const H = GATE.H * s;
  return h < H - pad && Math.abs(lat) < GATE.W * s * (1 - Math.max(h, 0) / H) - pad;
}
const GATE_GLSL = /* glsl */ `
float gateCut(vec3 p){ // > 0 inside the tunnel's section (structure-local)
  float d = ${(346 * Math.SQRT1_2).toFixed(3)} - dot(p.xz, vec2(.70711));
  float lat = dot(p.xz, vec2(.70711, -.70711));
  float h = p.y - 88.;
  float s = 1. - .6 * clamp(d / 74., 0., 1.);
  float H = 16. * s;
  return min(min(d + 1., 74. - d), min(min(h - .05, H - h), 8. * s * (1. - h / H) - abs(lat)));
}`;

// Shared by every exterior shader.
export const U = {
  uSunDir: { value: SUN },
  uCamPos: { value: new THREE.Vector3() },
  uFogDensity: { value: 0.00052 },
  uTime: { value: 0 },
  uLine: { value: 1 }, // line intensity (pulses, flares on approach)
  // the collapse (collapse.js): the singularity's centre + horizon radius (w 0 = none), its pull, the disc's axis
  uHole: { value: new THREE.Vector4() },
  uPull: { value: new THREE.Vector4() },
  uAxis: { value: new THREE.Vector3(0, 1, 0) },
};

// The pull of the singularity at uHole.xyz. uPull: x its reach (m), y swirl (rad), z how unevenly the surface tears.
// W, N: a vertex (world) of a piece centred at C with randoms R (0..1). Everything inside the reach is drawn in:
// each vertex by its own distance (the near end goes first: pieces stretch toward the hole, thin across it),
// each piece at its own moment (the surface tears along the pieces), swirled about the axis and flattened into
// the disc plane on the way. Returns how far the piece has been taken (0..1); heat = tidal heating of the vertex.
export const COLLAPSE_GLSL = /* glsl */ `
uniform vec4 uHole; uniform vec4 uPull; uniform vec3 uAxis;
mat3 rotA(vec3 a, float t){ float c = cos(t), s = sin(t), k = 1. - c;
  return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
float pull(inout vec3 W, inout vec3 N, vec3 C, vec3 R, out float heat){
  vec3 H = uHole.xyz;
  float reach = uPull.x * (1. + uPull.z * (R.x - .5));
  float k = clamp(reach / max(distance(C, H), 1.), 0., 1.);
  mat3 T = rotA(normalize(R - .5 + 1e-3), smoothstep(.45, 1., k) * (R.y - .5) * 7.);
  W = C + T * (W - C); N = T * N;
  vec3 rel = W - H; float d = max(length(rel), 1e-3);
  float kv = clamp(pow(reach / d, 5.), 0., 1.);
  float h = dot(rel, uAxis);
  vec3 dir = normalize(rel - uAxis * h * smoothstep(.15, .8, mix(k * k, kv, .7)) + 1e-4);
  mat3 Sw = rotA(uAxis, uPull.y * mix(k * k * k, kv, .6) * (.75 + .5 * R.z));
  W = H + Sw * dir * d * (1. - kv);
  N = Sw * N;
  heat = smoothstep(.25, 1., kv);
  return k;
}`;
// the structure's twins (collapse.js): finely cut into pieces, drawn in by pull(). The same fragment shaders, with COLLAPSE.
export const SHARD_VERT = /* glsl */ `
${COLLAPSE_GLSL}
uniform vec3 uCamPos;
attribute vec3 aChunk; attribute vec3 aRand;
varying vec3 vW; varying vec3 vN; varying vec3 vL; varying float vHeat;
void main(){
  vL = position;
  vec3 W = (modelMatrix * vec4(position, 1.)).xyz;
  vec3 N = normalize(mat3(modelMatrix) * normal);
  float k = 0.; vHeat = 0.;
  if (uHole.w > 0.) k = pull(W, N, (modelMatrix * vec4(aChunk, 1.)).xyz, aRand, vHeat);
  vW = W; vN = N;
  gl_Position = projectionMatrix * viewMatrix * vec4(W, 1.);
#ifdef CULL
  // while a piece still holds, its back stays culled as on the original; once it tumbles both sides show
  if (k < .45 && dot(N, uCamPos - W) < 0.) gl_Position = vec4(0., 0., 2., 1.);
#endif
}`;

const VERT_WORLD = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying vec3 vL;
void main(){
  vL = position;
  vec4 w = modelMatrix * vec4(position, 1.);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// ── Structure: obsidian with crystal veins, strata, seams, glints ──────────
const STRUCT_FRAG = /* glsl */ `
${NOISE}${SKY}${FOG}${GATE_GLSL}
uniform float uTime; uniform float uLine; uniform float uCrystal; uniform float uGate;
varying vec3 vW; varying vec3 vN; varying vec3 vL;
#ifdef COLLAPSE
varying float vHeat; uniform vec4 uHole; uniform vec4 uPull;
#endif
vec3 film(float t){ // the reference: violet ↔ teal, sinking into deep green
  float k = .5 + .5 * cos(6.2831 * t);
  float j = .5 + .5 * cos(6.2831 * (t * 1.7 + .3));
  return mix(mix(vec3(.12, .6, .58), vec3(.58, .44, .98), k), vec3(.06, .16, .18), j * .45);
}
void main(){
  vec3 p = vL;
  if (gateCut(p) > 0.) discard;
  vec3 N = normalize(vN);
#ifdef COLLAPSE
  if (!gl_FrontFacing) N = -N;
#endif
  vec3 V = normalize(uCamPos - vW);
  float fw = length(fwidth(p));
  float ero = fbm(p * .011);

  // facade grid in face coordinates: walls (u, y), ledges & slopes (r1, x - z)
  vec2 hn = N.xz / max(length(N.xz), 1e-4);
  float u = dot(p.xz, vec2(-hn.y, hn.x));
  float r1 = abs(p.x) + abs(p.z);
  bool wall = abs(N.y) < .7;
  vec2 uv = wall ? vec2(u, p.y) : vec2(r1, p.x - p.z);
  vec2 ribbonUv = uv;
  uv = mat2(.7071, .7071, -.7071, .7071) * uv;                       // a lattice of diamonds
  vec2 size = wall ? vec2(21., 21.) : vec2(30., 30.);
  vec2 cell = floor(uv / size), f = fract(uv / size);
  vec2 bd2 = min(f, 1. - f) * size;
  float bd = min(bd2.x, bd2.y);
  float hc = hash13(vec3(cell, wall ? 1. : 2.));
  float rb = floor(ribbonUv.y / 18.);
  float ribbonD = min(fract(ribbonUv.y / 18.), 1. - fract(ribbonUv.y / 18.)) * 18.;
  float ribbon = wall ? step(hash11(rb * 7.3), .1) * smoothstep(.5, .9, ribbonD) : 0.;  // bands of crystal
  float plate = max(step(hc, .14) * smoothstep(.55, .9, bd), ribbon);
  float crystal = max(plate, uCrystal);
  float seam = (1. - smoothstep(.07, .22 + fw, bd)) * (1. - uCrystal) * (1. - smoothstep(.6, 2.5, fw));

  // strata: fine horizontal grooves cut into the obsidian (the hatching of the sketch)
  float band = floor(p.y / 18.);
  float pitch = mix(1.1, 4.5, hash11(band + 7.));
  float gy = abs(fract(p.y / pitch) - .5) * pitch;
  float groove = (1. - smoothstep(.05, .16 + fw, gy)) * step(.35, hash11(band)) * (1. - smoothstep(.35, 1.1, fw)) * (1. - crystal);

  // micro relief
  float fine = 1. - smoothstep(.05, .6, fw);
  vec3 q = p * 2.2;
  vec3 g = fine <= 0. ? vec3(0.) : vec3(vnoise(q + vec3(.5, 0, 0)) - vnoise(q - vec3(.5, 0, 0)),
                vnoise(q + vec3(0, .5, 0)) - vnoise(q - vec3(0, .5, 0)),
                vnoise(q + vec3(0, 0, .5)) - vnoise(q - vec3(0, 0, .5)));
  vec3 Np = normalize(N + g * mix(.16, .025, crystal) * fine);

  float cosT = max(dot(Np, V), 0.);
  // only the crystal shows the film and the cloud inside: skip both on bare obsidian (most of the frame)
  vec3 iri = vec3(0.);
  if (crystal > 0.) iri = film(.3 + .7 * fbm(p * .02 + hc * 9.) + (1. - cosT) * 1.1);

  // age: run-off streaks down the walls, pits, patches that kept their polish, dust settled on ledges
  float streak = fbm3(vec3(u * .32, p.y * .011, hc * 3.));
  float pits = smoothstep(.7, .86, vnoise(p * 3.6)) * fine * .6;
  float polish = smoothstep(.35, .75, fbm3(p * .035 + 7.));
  float dust = (wall || N.y < 0. || crystal >= 1.) ? 0. : smoothstep(.3, .7, fbm3(p * .08 + 3.)) * (1. - crystal);
  vec3 albedo = vec3(.03, .029, .034) * (.4 + 1.2 * ero) * mix(.45, 1.3, streak) * (1. - pits * .55) * (1. - .35 * step(.8, hc) * (1. - crystal));
  albedo *= .8 + .4 * vnoise(p * 9.) * fine;
  if (dust > 0.) albedo = mix(albedo, vec3(.1, .095, .11) * (.6 + .7 * vnoise(p * 2.5)), dust * .8);
  float F = .035 + .965 * pow(1. - cosT, 5.);

  vec3 sunC = vec3(1., .94, 1.04) * 2.6;
  float ndl = max(dot(Np, uSunDir), 0.);
  vec3 fill = vec3(.07, .065, .1) * (.6 + .4 * N.y) + vec3(.03, .025, .05) * max(-N.y, 0.);
  vec3 col = albedo * (sunC * ndl + fill * 1.4);
  vec3 env = voidSky(reflect(-V, Np));
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(Np, H), 0.), mix(28., 700., crystal)) * mix(.05, 2.5, crystal);
  // obsidian: dark mirror. crystal: iridescent mirror with depth
  float gloss = mix(mix(.18, 1., polish) * (1. - dust) * (1. - pits * .6), 1., crystal);
  col += env * gloss * mix(vec3(F), iri * (.25 + 1.6 * F), crystal) + sunC * spec * gloss * mix(vec3(1.), iri, crystal);
  vec3 pin = p - V * 6.;                                            // parallax: the inside of the stone
  float cloud = crystal > 0. ? smoothstep(.35, .8, fbm(pin * .05 + vec3(0., uTime * .01, 0.))) : 0.;
  col += iri * crystal * (.004 + .022 * cloud);
  // light through the crystal when you look toward the star
  float back = pow(max(dot(-V, uSunDir), 0.), 4.);
  col += iri * crystal * back * (.05 + .14 * cloud);
  // glints: diamond dust catching the star
  vec3 gc = floor(p * 1.6);
  float hg = hash13(gc);
  vec3 gn = normalize(N + (vec3(hash13(gc + 1.), hash13(gc + 2.), hash13(gc + 3.)) - .5) * .9);
  float glint = step(.86, hg) * pow(max(dot(gn, H), 0.), 900.) * 30. * fine;
  float twinkle = step(.996, hg) * (.5 + .5 * sin(uTime * 1.3 + hg * 300.)) * .2 * fine;
  col += vec3(.95, .92, 1.) * (glint + twinkle) * mix(.12, 1., crystal);

  // carving: grooves and seams swallow light, their lips catch a thread of it
  float carve = max(groove * .8, seam);
  col *= 1. - carve * .8;
  col += (sunC * ndl * .012 + fill * .04) * smoothstep(.0, .3, carve) * (1. - carve);

  // the line lights its own blade
  float ly = abs(p.y);
  float lineLight = (exp(-ly / 14.) * 1.4 + exp(-ly / 45.) * .15) * uLine;
  col += vec3(1., .42, .34) * lineLight * (albedo * 14. + crystal * iri * .04 + .002);

  // the gate breathes cold light onto its terrace
  vec3 G = vec3(${(346 * 0.5).toFixed(2)}, 94., ${(346 * 0.5).toFixed(2)});
  vec3 toG = G - p; float dG = length(toG);
  float gl = exp(-dG / 22.) * (.35 + .65 * max(dot(N, toG / dG), 0.)) * uGate;
  col += vec3(.7, .88, 1.) * gl * (albedo * 5. + .0012 + crystal * .006);
#ifdef COLLAPSE
  // the disc lights everything that falls toward it (uPull.w: how bright it burns)
  vec3 toH = uHole.xyz - vW; float dH = length(toH); toH /= dH;
  vec3 hcol = vec3(1., .5, .26) * uPull.w * 4. / (1. + dH * dH / 9e4);
  float hl = max(dot(Np, toH), 0.);
  col += hcol * (albedo * hl * 3. + pow(max(dot(Np, normalize(toH + V)), 0.), mix(30., 400., crystal)) * mix(.08, 1.5, crystal) * gloss + iri * crystal * .05 * hl);
  col += hcol * pow(1. - cosT, 4.) * .05;   // rims against the light
  // torn and stretched, the stone heats as it falls: red at first, white at the end
  col += mix(vec3(1.2, .22, .07), vec3(2.4, 1.8, 1.4), vHeat * vHeat) * vHeat * vHeat * (1.4 + 2. * crystal + 1.5 * seam);
#endif

  gl_FragColor = vec4(applyFog(col, vW), 1.);
}`;

const LINE_FRAG = /* glsl */ `
uniform float uTime; uniform float uLine; varying vec3 vW; varying vec3 vN; varying vec3 vL;
#ifdef COLLAPSE
varying float vHeat;
#endif
void main(){
  float flick = .92 + .08 * sin(uTime * 2.3) * sin(uTime * 3.7 + vL.x * .02);
  vec3 c = mix(vec3(4.2, 1.1, .85), vec3(7., 6.2, 5.8), smoothstep(1.6, 0., abs(vL.y)));
#ifdef COLLAPSE
  // drawn out into a spiral, it burns brighter and goes out before it reaches the dark
  c *= (1. + vHeat * 2.) * (1. - smoothstep(.55, .95, vHeat));
#endif
  gl_FragColor = vec4(c * flick * uLine, 1.);
}`;
export { STRUCT_FRAG, LINE_FRAG };

// ── The platform: polished basalt broken into plates. It holds until you leave it. ──
const FLOOR_VERT = /* glsl */ `
${COLLAPSE_GLSL}
uniform float uCrumble; uniform vec3 uOrigin;
attribute vec3 aCenter; attribute vec3 aRand;
varying vec3 vW; varying vec3 vN; varying vec3 vL; varying float vT;
mat3 axisRot(vec3 a, float t){ float c = cos(t), s = sin(t), k = 1. - c;
  return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
void main(){
  vL = position;
  float t = uCrumble - (length(aCenter.xz - uOrigin.xz) * .16 + aRand.x * .9);
  vec3 p = position, n = normal;
  if (uCrumble > 0. && t > 0.) {
    mat3 R = axisRot(normalize(aRand - .5 + vec3(0., .0001, 0.)), t * t * .09 * (.4 + aRand.y));
    p = R * (p - aCenter) + aCenter;
    n = R * n;
    p.y -= 1.1 * t * t + .15 * t;
    p.xz += normalize(aCenter.xz - uOrigin.xz + .001) * t * t * .25 * aRand.z;
  }
  vT = t;
  vec4 w = modelMatrix * vec4(p, 1.);
  n = normalize(mat3(modelMatrix) * n);
  float heat;
  if (uHole.w > 0.) pull(w.xyz, n, (modelMatrix * vec4(aCenter, 1.)).xyz, aRand, heat);
  vW = w.xyz; vN = n;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FLOOR_FRAG = /* glsl */ `
${NOISE}${SKY}${FOG}
uniform float uCrumble; varying vec3 vW; varying vec3 vN; varying vec3 vL; varying float vT;
void main(){
  vec3 p = vL;
  vec3 V = normalize(uCamPos - vW);
  float fw = length(fwidth(p.xz));
  float fine = 1. - smoothstep(.03, .5, fw);
  vec3 N = normalize(vN);
  bool top = N.y > .5;
  float mid = fbm3(vec3(p.xz * .07, 1.));
  vec2 q = p.xz * 5.;
  float hx = vnoise(vec3(q + vec2(.5, 0.), 2.)) - vnoise(vec3(q - vec2(.5, 0.), 2.));
  float hz = vnoise(vec3(q + vec2(0., .5), 2.)) - vnoise(vec3(q - vec2(0., .5), 2.));
  if (top) N = normalize(N + vec3(-hx, 0., -hz) * .08 * fine);
  vec3 albedo = vec3(.02, .02, .024) * (.6 + .9 * mid) * (.85 + .3 * vnoise(vec3(p.xz * 7., 3.)) * fine);
  if (!top) albedo *= .45;
  float ndl = max(dot(N, uSunDir), 0.);
  vec3 col = albedo * (vec3(1., .94, 1.04) * 2.2 * ndl + vec3(.05, .05, .07));
  float F = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.);
  float polish = smoothstep(.3, .7, fbm3(vec3(p.xz * .12, 5.)));
  col += voidSky(reflect(-V, N)) * F * mix(.15, .7, polish);
  // one engraved hairline: the bearing to the structure
  float bearing = (1. - smoothstep(.02, .06 + fw, abs(p.x))) * step(p.z, 0.) * (1. - smoothstep(.6, 2., fw));
  col += vec3(.32, .3, .36) * bearing * .12;
  // the cracks wake a moment before it breaks
  col += vec3(1., .35, .28) * smoothstep(-.6, 0., vT) * (1. - step(0., vT)) * .02;
  gl_FragColor = vec4(applyFog(col, vW), 1.);
}`;

const SKY_FRAG = /* glsl */ `
${NOISE}${SKY}
uniform float uStars; varying vec3 vL;
void main(){
  vec3 d = normalize(vL);
  vec3 col = voidSky(d);
  vec3 c = d * 380.; vec3 id = floor(c); float h = hash13(id);
  float st = step(.9975, h) * smoothstep(.45, .05, length(fract(c) - .5)) * (.4 + .6 * hash13(id + 7.));
  vec3 c2 = d * 1100.; vec3 id2 = floor(c2); float h2 = hash13(id2);
  st += step(.999, h2) * smoothstep(.5, .1, length(fract(c2) - .5)) * .35;
  col += vec3(.85, .85, 1.) * st * uStars;
  gl_FragColor = vec4(col, 1.);
}`;

const DUST_VERT = /* glsl */ `
uniform vec3 uCamPos; uniform float uTime; uniform float uPx; attribute float aSeed; varying float vA; varying float vF;
uniform vec3 uSunDir;
void main(){
  vec3 p = position + vec3(sin(uTime * .05 + aSeed * 6.) * 3., uTime * .25 * (aSeed - .35), cos(uTime * .04 + aSeed * 4.) * 3.);
  vec3 rel = mod(p - uCamPos + 70., 140.) - 70.;
  vec3 wp = uCamPos + rel;
  vec4 mv = viewMatrix * vec4(wp, 1.);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;
  gl_PointSize = clamp(uPx * 55. / dist, .6, 3.5 * uPx);
  vA = smoothstep(70., 25., length(rel)) * smoothstep(.4, 3., dist) * (.35 + .65 * aSeed);
  vF = pow(max(dot(normalize(rel), uSunDir), 0.), 6.);
}`;
const DUST_FRAG = /* glsl */ `
varying float vA; varying float vF;
void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, 0., d) * vA;
  gl_FragColor = vec4(vec3(.62, .6, .75) * (.25 + 2.5 * vF) * a, 1.); }`;

function shader(frag, extra = {}) {
  return new THREE.ShaderMaterial({ uniforms: { ...U, ...extra }, vertexShader: VERT_WORLD, fragmentShader: frag });
}

// Voronoi plates inside a ragged disc. Each plate knows its centre so the vertex shader can drop it.
function makePlatform() {
  const { R } = PLATFORM;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pts = [];
  for (let x = -R - 6; x <= R + 6; x += 3.4) for (let z = -R - 6; z <= R + 6; z += 3.4) pts.push([x + (rnd() - 0.5) * 2.6, z + (rnd() - 0.5) * 2.6]);
  const edge = (a) => R * (0.86 + 0.1 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 7 + 2) + 0.04 * Math.sin(a * 13));
  const P = [], Nn = [], C = [], Rd = [];
  const tri = (a, b, c, n, cen, r) => { for (const v of [a, b, c]) { P.push(...v); Nn.push(...n); C.push(...cen); Rd.push(...r); } };
  for (const [sx, sz] of pts) {
    if (Math.hypot(sx, sz) > edge(Math.atan2(sz, sx))) continue;
    let poly = [[sx - 6, sz - 6], [sx + 6, sz - 6], [sx + 6, sz + 6], [sx - 6, sz + 6]];
    for (const [ox, oz] of pts) {
      if (ox === sx && oz === sz || Math.hypot(ox - sx, oz - sz) > 9) continue;
      const nx = ox - sx, nz = oz - sz, mx = (ox + sx) / 2, mz = (oz + sz) / 2;
      const side = (q) => (q[0] - mx) * nx + (q[1] - mz) * nz; // < 0 keeps
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], da = side(a), db = side(b);
        if (da <= 0) out.push(a);
        if (da * db < 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      }
      poly = out;
    }
    poly = poly.map(([x, z]) => { const dx = x - sx, dz = z - sz, l = Math.hypot(dx, dz); const k = Math.max(0, l - 0.035) / l; return [sx + dx * k, sz + dz * k]; });
    const top = (rnd() - 0.5) * 0.03, bot = -1.4 - rnd() * 2.6;
    const cen = [sx, (top + bot) / 2, sz], r = [rnd(), rnd(), rnd()];
    for (let i = 1; i < poly.length - 1; i++) {
      tri([poly[0][0], top, poly[0][1]], [poly[i + 1][0], top, poly[i + 1][1]], [poly[i][0], top, poly[i][1]], [0, 1, 0], cen, r);
      tri([poly[0][0], bot, poly[0][1]], [poly[i][0], bot, poly[i][1]], [poly[i + 1][0], bot, poly[i + 1][1]], [0, -1, 0], cen, r);
    }
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const n = [b[1] - a[1], 0, -(b[0] - a[0])], l = Math.hypot(n[0], n[2]); n[0] /= l; n[2] /= l;
      tri([a[0], top, a[1]], [a[0], bot, a[1]], [b[0], bot, b[1]], n, cen, r);
      tri([a[0], top, a[1]], [b[0], bot, b[1]], [b[0], top, b[1]], n, cen, r);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setAttribute('aCenter', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aRand', new THREE.Float32BufferAttribute(Rd, 3));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, uCrumble: { value: -1 }, uOrigin: { value: new THREE.Vector3() } }, vertexShader: FLOOR_VERT, fragmentShader: FLOOR_FRAG }));
  m.position.copy(PLATFORM.center);
  m.frustumCulled = false;
  m.userData.edge = edge;
  return m;
}

// The gate: a triangular tunnel of light lines narrowing toward a white end, like a drawing's vanishing point.
const GATE_VERT = /* glsl */ `
${COLLAPSE_GLSL}
attribute vec3 aG; varying vec3 vG; varying vec3 vW;
void main(){ vG = aG; vec4 w = modelMatrix * vec4(position, 1.);
  if (uHole.w > 0.) { vec3 n = vec3(0.); float heat; pull(w.xyz, n, w.xyz, vec3(.5), heat); }
  vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GATE_FRAG = /* glsl */ `
${NOISE}${SKY}${FOG}
uniform float uTime; uniform float uDie; varying vec3 vG; varying vec3 vW;
void main(){
  float u = vG.x, v = vG.y, kind = vG.z; // u across the surface 0..1, v depth 0..1, kind 0 wall 1 floor 2 frame 3 end
  vec3 col;
  if (kind > 2.5) { col = vec3(2., 1.97, 1.9); }
  else if (kind > 1.5) { col = vec3(1.5, 1.95, 2.5) * (.92 + .08 * sin(uTime * 7. + u * 40.)); }
  else {
    float fw = fwidth(u) * 260.;
    float k = u * 260.;
    float ln = 1. - smoothstep(.12, .42 + fw, abs(fract(k) - .5));     // lines running into the depth
    float flick = .45 + .55 * vnoise(vec3(floor(k), v * 7. - uTime * 1.8, 0.));
    float seg = step(.28, vnoise(vec3(floor(k) * 1.7, v * 18. - uTime * 3., 4.)));
    float cross = (1. - smoothstep(.1, .35, abs(fract(v * 60. - uTime * .25) - .5))) * kind * .5; // floor scanlines
    float edgeGlow = smoothstep(.35, 0., min(u, 1. - u)) * (1. - kind);
    float depth = smoothstep(.0, 1., v);
    col = vec3(.55, .78, 1.) * (ln * flick * seg * (.07 + .45 * depth) + cross * (.04 + .25 * depth) + edgeGlow * .3);
    col += vec3(.008, .011, .02) + vec3(.9, .95, 1.) * pow(depth, 9.) * .7;
    float glitch = step(.985, fract(sin(floor(uTime * 12.) * 91.7 + floor(v * 40.) * 3.1) * 4375.));
    col *= 1. + glitch * 1.5;
  }
  gl_FragColor = vec4(applyFog(col * uDie, vW), 1.);
}`;
function makeGate() {
  const { y, H, W, L, c0, sMin, slope } = GATE;
  const at = (d, lat, h) => { const s = c0 - d; return [(s + lat) * Math.SQRT1_2, y + h, (s - lat) * Math.SQRT1_2]; };
  const sec = (d) => 1 - (1 - sMin) * Math.min(Math.max(d / L, 0), 1);
  // the three edges of the section: floor (A→B), right wall (B→C), left wall (C→A), as (lat, h) per unit scale
  const corners = [[-W, 0], [W, 0], [0, H]];
  const P = [], G = [];
  const push = (v, g) => { P.push(...v); G.push(...g); };
  const quad = (a, b, c, d, ga, gb, gc, gd) => { push(a, ga); push(b, gb); push(c, gc); push(a, ga); push(c, gc); push(d, gd); };
  const ND = 24, NU = 8;
  for (let e = 0; e < 3; e++) {
    const p0 = corners[e], p1 = corners[(e + 1) % 3], kind = e === 0 ? 1 : 0;
    for (let i = 0; i < NU; i++) for (let j = 0; j < ND; j++) {
      const pt = (ui, vj) => {
        const u = ui / NU, lat0 = p0[0] + (p1[0] - p0[0]) * u, h0 = p0[1] + (p1[1] - p0[1]) * u;
        const front = slope * h0, d = front + (L - front) * (vj / ND), s = sec(d);
        return [at(d, lat0 * s, h0 * s), [u, vj / ND, kind]];
      };
      const [a, ga] = pt(i, j), [b, gb] = pt(i + 1, j), [c, gc] = pt(i + 1, j + 1), [d, gd] = pt(i, j + 1);
      quad(a, d, c, b, ga, gd, gc, gb); // faces point into the tunnel
    }
  }
  // the end: a white triangle
  const s = sec(L);
  push(at(L, corners[0][0] * s, 0), [0, 1, 3]); push(at(L, 0, H * s), [0, 1, 3]); push(at(L, corners[1][0] * s, 0), [0, 1, 3]);
  // the frame: a bright band just outside the mouth, on the slope
  const T = 0.2;
  for (let e = 1; e < 3; e++) { // the two lit edges; the floor edge stays dark, you walk over it
    const p0 = corners[e], p1 = corners[(e + 1) % 3];
    const dx = p1[0] - p0[0], dh = p1[1] - p0[1], l = Math.hypot(dx, dh), nx = dh / l * T, nh = -dx / l * T;
    const v = [p0, p1, [p1[0] + nx, p1[1] + nh], [p0[0] + nx, p0[1] + nh]].map(([lat, h]) => at(slope * Math.max(h, 0) - 0.06, lat, Math.max(h, 0)));
    quad(v[0], v[1], v[2], v[3], [0, 0, 2], [0, 0, 2], [0, 0, 2], [0, 0, 2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aG', new THREE.Float32BufferAttribute(G, 3));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, uTime: { value: 0 }, uDie: { value: 1 } }, vertexShader: GATE_VERT, fragmentShader: GATE_FRAG, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  return m;
}

export function buildExterior(gltf, renderer) {
  const scene = new THREE.Scene();

  const sky = new THREE.Mesh(new THREE.SphereGeometry(20000, 48, 24),
    new THREE.ShaderMaterial({ uniforms: { ...U, uStars: { value: 1 } }, vertexShader: VERT_WORLD, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false }));
  sky.renderOrder = -1;
  scene.add(sky);

  const floor = makePlatform();
  scene.add(floor);

  const structure = new THREE.Group();
  const uGate = { value: 1 };
  const matS = shader(STRUCT_FRAG, { uCrystal: { value: 0 }, uGate });
  const matD = shader(STRUCT_FRAG, { uCrystal: { value: 1 }, uGate });
  const matL = shader(LINE_FRAG);
  const parts = {};
  gltf.scene.traverse(o => { if (o.isMesh) parts[o.name] = o; });
  for (const [name, mesh] of Object.entries(parts)) {
    mesh.material = name === 'Line' ? matL : name.startsWith('Diamond') ? matD : matS;
    structure.add(mesh);
  }
  const gate = makeGate();
  structure.add(gate);
  structure.position.copy(CENTER);
  scene.add(structure);
  const gateLight = new THREE.PointLight(0xbfe6ff, 260, 70, 1.6);
  gateLight.position.copy(GATE.mouth).addScaledVector(GATE.out, 6).add(CENTER);
  scene.add(gateLight);

  // dust
  const N = 7000, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = Math.random() * 140; pos[i * 3 + 1] = Math.random() * 140; pos[i * 3 + 2] = Math.random() * 140; seed[i] = Math.random(); }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  dg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
    uniforms: { ...U, uPx: { value: renderer.getPixelRatio() } }, vertexShader: DUST_VERT, fragmentShader: DUST_FRAG,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  dust.frustumCulled = false;
  scene.add(dust);

  // lights for the small standard-material things (humanoid, ship)
  const sun = new THREE.DirectionalLight(0xf2ecff, 2.6);
  sun.position.copy(SUN).multiplyScalar(100);
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0x2a2638, 0x050508, 0.6));
  const lineGlow = new THREE.PointLight(0xff6a55, 0, 900, 1.2);
  lineGlow.position.copy(CENTER);
  scene.add(lineGlow);

  // environment for glossy bits: the void itself
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = sky.clone();
  envSky.material = sky.material.clone();
  envSky.material.uniforms.uStars.value = 0;
  envScene.add(envSky);
  scene.environment = pm.fromScene(envScene, 0, 1, 40000).texture;
  scene.environmentIntensity = 1.4;

  return {
    scene, sky, structure, dust, lineGlow, floor, gate, gateLight, uGate, parts,
    update(t, dt, camera) {
      sky.position.copy(camera.position);
      gate.material.uniforms.uTime.value = t;
      parts.DiamondTop.rotation.y += dt * 0.015;
      parts.DiamondBottom.rotation.y -= dt * 0.015;
    },
  };
}

// ── Collision / proximity against the structure (L1 metric: square sections) ──
const HALF = [[262, 104], [236, 130], [236, 156], [178, 196], [178, 236], [120, 280], [120, 318], [88, 346], [88, 410], [14, 508], [5, 494], [0, 494]];
export function structureRadius(ay) { // ay = |y - centre|
  if (GONE) return 0;
  let r = 0;
  if (ay >= 262 && ay <= 392) r = 92;
  if (ay >= 344 && ay <= 500) r = Math.max(r, 76 * (1 - Math.abs(ay - 422) / 78));
  for (let i = 0; i < HALF.length - 1; i++) {
    const [z0, r0] = HALF[i], [z1, r1] = HALF[i + 1];
    if (ay <= z0 && ay >= z1) r = Math.max(r, z0 === z1 ? Math.max(r0, r1) : r1 + (r0 - r1) * (ay - z1) / (z0 - z1));
  }
  return r;
}
// height of the top surface (upper half) over L1 radius r, structure-local; table at 0.25 m
const TOP = (() => {
  const n = 2100, t = new Float32Array(n).fill(-1);
  for (let ay = 500; ay >= 0; ay -= 0.05) {
    const R = structureRadius(ay);
    for (let i = Math.min(Math.floor(R * 4), n - 1); i >= 0 && t[i] < 0; i--) t[i] = ay;
  }
  return t;
})();
export function topAt(local) { // null over the void
  if (GONE) return null;
  const r = Math.abs(local.x) + Math.abs(local.z);
  const i = Math.round(r * 4);
  if (i >= TOP.length || TOP[i] < 0) return null;
  if (inGate({ x: local.x, y: GATE.y + 1, z: local.z }, -0.2) && local.y < GATE.y + GATE.H) return GATE.y;
  return TOP[i];
}
export function pushOutOfStructure(p, cy, margin) {
  if (inGate({ x: p.x, y: p.y - cy, z: p.z }, margin * 0.3)) return false;
  const ay = Math.abs(p.y - cy);
  const R = structureRadius(ay) + margin;
  const l1 = Math.abs(p.x) + Math.abs(p.z);
  if (R > margin && l1 < R) {
    const s = R / Math.max(l1, 1e-3);
    p.x *= s; p.z *= s;
    return true;
  }
  return false;
}

// ── Post ───────────────────────────────────────────────────────────────────
const FINAL = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uExposure: { value: 1.1 }, uGrain: { value: 0.085 }, uOpen: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uFade: { value: 0 },
    // the collapse (collapse.js): the hole on screen (xy uv, z horizon radius in screen heights, w strength),
    // its disc (xy toward the near side, z cos of the tilt, w outer radius), a ripple's radius, and the failing picture
    uLens: { value: new THREE.Vector4() }, uDisc: { value: new THREE.Vector4() }, uRipple: { value: 0 }, uGlitch: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */ `
  uniform sampler2D tDiffuse; uniform float uTime, uExposure, uGrain, uOpen, uFade; uniform vec2 uRes; varying vec2 vUv;
  uniform vec4 uLens, uDisc; uniform float uRipple, uGlitch;
  float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
  void main(){
    // found footage: the film moves in the gate at 12 frames a second, a hair at a time
    float fr = floor(uTime * 12.);
    vec2 uv = vUv + (vec2(h(vec2(fr, 1.)), h(vec2(fr, 2.))) - .5) * vec2(.0006, .001);
    vec2 q = uv - .5;
    float ca = dot(q, q) * .016;
    // the picture fails: bands slip, blocks fall out of place, the resolution goes, the channels part
    vec2 split = vec2(0.);
    float gf = floor(uTime * 24.);
    if (uGlitch > 0.) {
      float g = uGlitch;
      float rows = 5. + floor(h(vec2(gf, 1.7)) * 36.);
      float band = floor(vUv.y * rows);
      float slip = step(1. - g * .45, h(vec2(band, gf)));
      uv.x += slip * (h(vec2(band + 3., gf)) - .5) * .32 * g;
      vec2 bc = floor(vUv * vec2(16., 9.) * (1. + floor(h(vec2(gf, 2.3)) * 3.)));
      uv += step(1. - g * g * .28, h(bc + gf * 1.37)) * (vec2(h(bc + 7.1), h(bc + 3.9)) - .5) * .22;
      uv.y = fract(uv.y + step(.965 - g * .05, h(vec2(gf, 9.9))) * g * h(vec2(gf, 10.1)));  // the frame rolls
      float px = 1. + floor(pow(g, 2.2) * 26. * (.4 + h(vec2(gf, 4.4))) + pow(g, 5.) * 70.);
      uv = (floor(uv * uRes / px) + .5) * px / uRes;
      split = vec2((h(vec2(gf, 5.5)) - .3) * .016 * g + slip * .018, 0.);
    }
    // the singularity bends the light around it: each pixel looks along a ray that has been turned toward the hole
    float shadow = 0., ring = 0., front = 0.; vec2 uv0 = uv, ln = vec2(0.);
    if (uLens.w > 0. || uRipple > 0.) {
      vec2 asp = vec2(uRes.x / uRes.y, 1.);
      vec2 d = (uv - uLens.xy) * asp; float r = length(d); ln = d / max(r, 1e-6);
      float Rs = uLens.z, E = Rs * 1.6;
      float rs = r - E * E / max(r, Rs * .6) * uLens.w;   // a point lens: what sits behind is spread into a ring
      // and once it is gone, one wave of the strain it leaves crosses the frame
      rs += sin((r - uRipple) * 70.) * .006 * exp(-pow((r - uRipple) * 9., 2.)) * step(.001, uRipple) * (1. - smoothstep(.4, 1.6, uRipple));
      uv = uLens.xy + ln * rs / asp;
      shadow = (1. - smoothstep(Rs * .97, Rs * 1.015, r)) * min(uLens.w, 1.);
      ring = exp(-pow((r - Rs * 1.06) / (Rs * .05 + 1.2 / uRes.y), 2.)) * uLens.w;
      // the near side of the disc crosses in front of the dark
      float b = dot(d, uDisc.xy), a = dot(d, vec2(-uDisc.y, uDisc.x));
      float rho = length(vec2(a, b / max(uDisc.z, .04)));
      front = smoothstep(0., Rs * .25, b) * smoothstep(Rs * 1.25, Rs * 2.6, rho) * (1. - smoothstep(uDisc.w * .4, uDisc.w * .6, rho)) * shadow * .85;
    }
    vec3 c = vec3(texture2D(tDiffuse, uv - q * ca - split).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv + q * ca + split).b);
    if (uLens.w > 0.) {
      vec3 c0 = texture2D(tDiffuse, uv0).rgb;
      c *= 1. - shadow;
      c = mix(c, c0, front * smoothstep(.25, .9, dot(c0, vec3(.3, .5, .2))));
      // the photon ring: light that went once around, brighter on the side the disc turns toward you
      c += vec3(1.3, .95, .75) * ring * (.9 + .6 * ln.x) * 1.8;
    }
    // halation: hot light bleeds warm into the emulsion
    float hl = dot(c, vec3(.299, .587, .114));
    c += vec3(.9, .28, .12) * pow(max(hl - .55, 0.), 1.5) * .22;
    c = aces(c * uExposure * (1. + (h(vec2(fr, 3.)) - .5) * .03));
    // a light leak drifting along one edge
    vec2 lq = (vUv - vec2(-.08 + .1 * sin(uTime * .043), .78 + .12 * sin(uTime * .029))) * vec2(1.3, 1.);
    c += vec3(1., .38, .14) * smoothstep(.75, 0., length(lq)) * .045 * (.6 + .4 * sin(uTime * .31));
    c += vec3(.004, .003, .009) * (1. - c);
    c *= 1. - dot(q, q) * 1.05;
    c = pow(c, vec3(1. / 2.2));
    vec2 px = gl_FragCoord.xy;
    float t = floor(uTime * 24.);
    vec3 g = vec3(h(px + t * 13.1), h(px * 1.3 + t * 7.7), h(px * .7 + t * 3.3)) - .5;
    float lum = dot(c, vec3(.299, .587, .114));
    c += (g.r * .8 + g * .2) * uGrain * (.55 + .9 * (1. - lum));
    // dust on the print, one frame at a time, and now and then a scratch
    float cs = uRes.y * .035;
    vec2 cell = floor(px / cs);
    if (h(cell + fr * 17.31) > .9993) {
      vec2 f = fract(px / cs) - .5 + (vec2(h(cell + fr), h(cell - fr)) - .5) * .5;
      float d = length(f * vec2(1., .6 + h(cell * 1.7))) ;
      c = mix(c, vec3(h(cell * 3. + fr) > .6 ? .82 : .015), smoothstep(.1, .03, d) * .75);
    }
    float sw = floor(uTime * .6);
    if (h(vec2(sw, 9.)) > .55) {
      float x = h(vec2(sw, 10.)) + (h(vec2(fr, 11.)) - .5) * .0025;
      float sc = 1. - smoothstep(0., 1.2 / uRes.x, abs(vUv.x - x));
      c = mix(c, vec3(.8, .78, .74), sc * .22 * step(.35, h(vec2(fr, floor(vUv.y * 5.)))));
    }
    // the slit opens: a white line that becomes the page
    float w = uOpen * uOpen * .62;
    float band = 1. - smoothstep(w, w + .002 + uOpen * .02, abs(vUv.y - .5));
    c = mix(c, vec3(.949, .937, .906), band * step(.001, uOpen));
    if (uGlitch > 0.) {
      float lv = mix(48., 3., uGlitch * uGlitch);
      c = floor(c * lv + .5) / lv;
      c *= 1. - step(1. - uGlitch * .16, h(vec2(gf, 8.8)));        // whole frames lost
      c *= .82 + .18 * step(.5, fract(gl_FragCoord.y * .5)) * uGlitch + (1. - uGlitch) * .18;
    }
    c = mix(c, vec3(0.), uFade);
    gl_FragColor = vec4(c, 1.);
  }`,
};

export function buildPost(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.42, 0.65, 1.05);
  // bloom is a blur: at half the drawing buffer it looks the same and costs a quarter (it was ~2/3 of the frame)
  const bloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => bloomSize(Math.round(w / 2), Math.round(h / 2));
  bloom.setSize(size.x, size.y);
  composer.addPass(bloom);
  // no MSAA (4× was half the cost of every frame); FXAA smooths the edges before the grain goes on
  const fxaa = new ShaderPass(FXAAShader);
  fxaa.uniforms.resolution.value.set(1 / size.x, 1 / size.y);
  const fxaaSize = fxaa.setSize?.bind(fxaa);
  fxaa.setSize = (w, h) => { fxaaSize?.(w, h); fxaa.uniforms.resolution.value.set(1 / w, 1 / h); };
  composer.addPass(fxaa);
  const final = new ShaderPass(FINAL);
  final.uniforms.uRes.value.copy(size);
  composer.addPass(final);
  return { composer, final, bloom };
}
