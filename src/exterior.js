import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { NOISE, SKY, FOG, SHADOW, LAMP, MASS } from './glsl.js';
import { makePortal } from './portal.js';

export const SUN = new THREE.Vector3(-0.335, 0.135, -1).normalize();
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
export const isGone = () => GONE;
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
  uFogDensity: { value: 0.00034 },
  uTime: { value: 0 },
  uFogTime: { value: 0 },
  uHaze: { value: 1 },       // the lit dust: goes out with everything else in the second ending
  uFar: { value: 1 },        // the other shapes out in the haze: 0 = never there
  // the local shadow map (set in buildExterior), the ship's floodlight, and one flash of light (a hit, a blast)
  uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 },
  uLampPos: { value: new THREE.Vector3() }, uLampDir: { value: new THREE.Vector3(0, 0, -1) }, uLampK: { value: 0 },
  uFlash: { value: new THREE.Vector4() }, uFlashC: { value: new THREE.Color(1, 0.6, 0.35) },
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

// ── The stone: cast basalt, in panels the height of a house. Tie holes, lips that broke off, run-off, dust on the
// ledges. The terminals and a few plates are dark glass. No ornament: what you read is mass, and age.
const STRUCT_FRAG = /* glsl */ `
${NOISE}${SKY}${FOG}${GATE_GLSL}${SHADOW}${LAMP}${MASS}
uniform float uTime; uniform float uLine; uniform float uCrystal; uniform float uGate; uniform vec4 uFlash; uniform vec3 uFlashC;
varying vec3 vW; varying vec3 vN; varying vec3 vL;
#ifdef COLLAPSE
varying float vHeat; uniform vec4 uHole; uniform vec4 uPull;
#endif
// the slope of the stone's height, octaves by distance
vec3 relief(vec3 p, float fw){
  vec3 g = vnoiseD(p * .11).xyz * .286;
  if (fw < 1.6) g += vnoiseD(p * .62).xyz * .26;
  if (fw < .35) { vec4 r = vnoiseD(p * 1.3 + 9.); g += r.xyz * sign(r.w - .5) * .13 + vnoiseD(p * vec3(5.1, 2.3, 5.1)).xyz * vec3(5.1, 2.3, 5.1) * .035; }
  if (fw < .06) g += vnoiseD(p * 13.).xyz * .156 + vnoiseD(p * 31.).xyz * .155;
  return g;
}
void main(){
  vec3 p = vL;
#ifndef FREE
  if (gateCut(p) > 0.) discard;
#endif
  vec3 N = normalize(vN);
#ifdef COLLAPSE
  if (!gl_FrontFacing) N = -N;
#endif
  vec3 toC = uCamPos - vW; float dist = length(toC);
  vec3 V = toC / dist;
  float fw = length(fwidth(p));
  float fine = 1. - smoothstep(.04, .5, fw);

  // panels, in the face's own coordinates: walls (u, y), ledges & slopes (r, across)
  vec2 hn = N.xz / max(length(N.xz), 1e-4);
  float u = dot(p.xz, vec2(-hn.y, hn.x));
  bool wall = abs(N.y) < .82;
  vec3 T = vec3(-hn.y, 0., hn.x), B = wall ? normalize(cross(N, T)) : vec3(hn.x, 0., hn.y);
  vec2 uv = wall ? vec2(u, p.y) : vec2(u, dot(p.xz, hn));
  vec2 size = wall ? vec2(19., 14.) : vec2(17., 17.);
  float row = floor(uv.y / size.y);
  uv.x += (hash11(row + 3.) - .5) * size.x * 1.4;                    // courses do not line up
  vec2 cell = floor(uv / size);
  float hc = hash13(vec3(cell, wall ? 1. : 2.));
  if (hc > .62) { size *= vec2(.5, 1.); cell = floor(uv / size); }    // some were cast in halves
  if (hc < .16) { size *= vec2(1., .5); cell = floor(uv / size); }
  float hp = hash13(vec3(cell, 5.));
  vec2 f = fract(uv / size), q2 = (f - .5) * size;
  vec2 ed = size * .5 - abs(q2);
  float wear = vnoise(p * .55) * .9 + vnoise(p * 2.1) * .35;          // broken lips
  vec2 lip = smoothstep(vec2(.55 + wear * .9), vec2(.08), ed);
  float bd = min(ed.x, ed.y);
  float seam = (1. - smoothstep(.06 + wear * .1, .2 + wear * .22 + fw, bd)) * (1. - uCrystal) * (1. - smoothstep(1.2, 5., fw));
  vec2 th = abs(abs(q2) - size * vec2(.27, .3));                      // tie holes: where the shuttering was held
  float hole = (1. - smoothstep(.16, .24 + fw, length(th))) * (1. - uCrystal) * (1. - smoothstep(.12, .5, fw)) * step(.2, hp);
  float inset = step(hp, .12) * (1. - uCrystal);                       // a panel set back into the wall
  float insetAO = inset * (1. - smoothstep(.0, 3.4, size.y * .5 - q2.y)) * .75;
  float glass = max(step(.965, hp) * smoothstep(.5, .9, bd), uCrystal);

  // relief: one height field, three octaves by distance
  vec3 g = fw < 5. ? relief(p, fw) : vec3(0.);
  vec3 Np = normalize(N - g * mix(.62, .03, glass) * (1. - .5 * smoothstep(1., 5., fw)));
  Np = normalize(Np + (T * sign(q2.x) * lip.x + B * sign(q2.y) * lip.y) * .6 * (1. - uCrystal) * (1. - smoothstep(1., 4., fw)));

  float ero = fbm3(p * .012);
  float streak = fbm3(vec3(u * .36, p.y * .012, hp * 3.));
  float runoff = wall ? smoothstep(.52, .78, fbm3(vec3(u * .9 + 4., p.y * .02, 1.))) : 0.;
  float dust = (wall || N.y < 0.) ? 0. : smoothstep(.25, .62, fbm3(p * .07 + 3.)) * (1. - glass);
  vec3 albedo = mix(vec3(.062, .060, .058), vec3(.112, .105, .097), ero) * mix(.55, 1.25, streak) * (.78 + .44 * hp);
  albedo *= 1. - .5 * runoff;
  albedo = mix(albedo, vec3(.21, .19, .165), dust * .75);
  // up close: aggregate, pores, and the grain of the boards it was cast against
  float board = wall ? vnoise(vec3(u * .8, floor(p.y * 3.2), 4.)) : vnoise(vec3(floor(uv.x * 3.2), uv.y * .8, 4.));
  float grain = vnoise(p * 9.) * .5 + vnoise(p * 27.) * .5;
  float pore = (wall ? 1. : .4) * smoothstep(wall ? .74 : .80, .86, vnoise(p * 7.3)) * (1. - smoothstep(.01, .10, fw));
  albedo *= mix(1., (.72 + .32 * board) * (.62 + .76 * grain), fine) * (1. - .75 * pore);
  albedo *= mix(1., .22, glass);
  float cosT = max(dot(Np, V), 0.);
  float F = .035 + .965 * pow(1. - cosT, 5.);
  float ao = (1. - seam * .85) * (1. - hole * .9) * (1. - insetAO);

  float sh = sunShadow(vW, N);
#if !defined(FREE) && !defined(COLLAPSE)
  sh *= massShadow(p, N);
#endif
  float ndl = max(dot(Np, uSunDir), 0.) * sh;
  vec3 sunC = vec3(1., .905, .79) * 5.2;
  vec3 col = albedo * sunC * ndl;
  // the dust lights it from everywhere: strongest from the star's side
  vec3 amb = hazeBase(normalize(Np + uSunDir * .25)) * 1.7 + vec3(.022, .025, .031);
  col += albedo * amb * 2.2 * ao;
  vec3 H = normalize(uSunDir + V);
  float wet = mix(.10 + .55 * runoff, 1., glass) * (1. - dust);
  vec3 env = voidSky(reflect(-V, normalize(mix(N, Np, mix(.8, .25, wet)))));
  float pane = glass * (1. - uCrystal);
  env *= mix(1., .16 + .5 * pow(fbm3(vec3(u * .5, p.y * .12, hp * 9.)), 2.) * 2., pane);
  col += env * F * wet * mix(1., 1.6, glass) * ao;
  col += sunC * pow(max(dot(Np, H), 0.), mix(26., 900., glass)) * mix(.035, 1.6, glass) * (.4 + wet) * sh * step(0., dot(N, uSunDir));
  // glass: a little of the star comes through it
  float back = pow(max(dot(-V, uSunDir), 0.), 4.);
  col += vec3(.30, .235, .16) * uCrystal * back * (.25 + .75 * smoothstep(.35, .8, fbm3((p - V * 6.) * .05)));
  // grit that catches the star
  vec3 gc = floor(p * 2.2);
  float hg = hash13(gc);
  vec3 gn = normalize(N + (vec3(hash13(gc + 1.), hash13(gc + 2.), hash13(gc + 3.)) - .5) * .9);
  col += vec3(1., .93, .82) * step(.9, hg) * pow(max(dot(gn, H), 0.), 700.) * 14. * fine * sh;

  col *= ao * .55 + .45;
  // the line lights its own blade
#ifndef FREE
  float ly = abs(p.y);
  float lineLight = (exp(-ly / 9.) * 1.3 + exp(-ly / 40.) * .07) * uLine;
  col += vec3(1., .13, .07) * lineLight * (albedo * 7. + glass * .03) * ao;
  // what leaks out of the opening
  vec3 G = vec3(${(346 * 0.5).toFixed(2)}, 93., ${(346 * 0.5).toFixed(2)});
  vec3 toG = G - p; float dG = length(toG);
  float gl = exp(-dG / 9.) * (.15 + .85 * max(dot(Np, toG / dG), 0.)) * uGate;
  col += mix(vec3(.20, .42, 1.), vec3(1., .36, .10), smoothstep(-6., 6., dot(p.xz - G.xz, vec2(.7071, -.7071)) + 3. * sin(uTime * .7))) * gl * albedo * 5.;
#endif
  // the ship's lamp, and one flash
  col += albedo * lampLight(vW, Np, V, wet * 1.5, 40.) * 3.4 * ao;
  vec3 tf = uFlash.xyz - vW; float df = length(tf);
  col += uFlashC * uFlash.w * albedo * (max(dot(Np, tf / max(df, .01)), 0.) + .15) * 40. / (1. + df * df * .02);
#ifdef COLLAPSE
  // the disc lights everything that falls toward it (uPull.w: how bright it burns)
  vec3 toH = uHole.xyz - vW; float dH = length(toH); toH /= dH;
  vec3 hcol = vec3(1., .5, .26) * uPull.w * 4. / (1. + dH * dH / 9e4);
  float hl = max(dot(Np, toH), 0.);
  col += hcol * (albedo * hl * 2. + pow(max(dot(Np, normalize(toH + V)), 0.), mix(30., 400., glass)) * mix(.08, 1.5, glass) * wet);
  col += hcol * pow(1. - cosT, 4.) * .05;   // rims against the light
  // torn and stretched, the stone heats as it falls: red at first, white at the end
  col += mix(vec3(1.2, .22, .07), vec3(2.4, 1.8, 1.4), vHeat * vHeat) * vHeat * vHeat * (1.4 + 2. * glass + 1.5 * seam);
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
  vec3 c = mix(vec3(1.9, .16, .08), vec3(3.6, 2.1, 1.7), smoothstep(1.3, 0., abs(vL.y)));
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
${NOISE}${SKY}${FOG}${SHADOW}${LAMP}
uniform float uCrumble, uLine; uniform vec4 uFlash; uniform vec3 uFlashC; uniform vec4 uMirror;
varying vec3 vW; varying vec3 vN; varying vec3 vL; varying float vT;
${MASS}
// standing water: the reflected ray against the structure's square section at closest approach
vec3 mirror(vec3 wp, vec3 R){
  vec3 sky = voidSky(R);
  float l = length(R.xz); vec2 h = R.xz / max(l, 1e-4);
  float along = -dot(wp.xz, h); if (along < 0. || uMirror.w < .5) return sky;
  float y = wp.y + R.y / max(l, 1e-4) * along - 620.;
  float across = abs(wp.x * h.y - wp.z * h.x);
  float w = sR(abs(y)) * max(abs(h.x), abs(h.y));
  float in_ = smoothstep(4., -4., across - w) * step(abs(y), 500.);
  sky = mix(sky, hazeBase(R) * .38, in_);
  return sky + vec3(4.2, .75, .5) * uLine * smoothstep(7., 2., abs(y)) * smoothstep(6., -6., across - 500. * max(abs(h.x), abs(h.y)));
}
// what you walk on: it cooled, crazed, and shed its skin
float ground(vec2 x, float f1, float f2){
  float crease = abs(vnoise(vec3(x * 2.7, 4.)) - .5) * 2.;
  return vnoise(vec3(x * 1.1, 0.)) * .06 - (1. - smoothstep(0., .16, crease)) * .02 * f1 + smoothstep(.54, .76, vnoise(vec3(x * 6.3, 8.))) * .014 * f1
    + vnoise(vec3(x * 19., 2.)) * .011 * f1 + vnoise(vec3(x * 61., 6.)) * .006 * f2;
}
void main(){
  vec3 p = vL;
  vec3 V = normalize(uCamPos - vW);
  // near the ground one side of a pixel is long and the other short: judge the detail by both
  vec2 dx = dFdx(p.xz), dz = dFdy(p.xz); float ma = max(length(dx), length(dz)), fw = ma, fm = sqrt(ma * min(length(dx), length(dz)) + 1e-9);
  float fine = 1. - smoothstep(.02, .13, fm), finer = 1. - smoothstep(.004, .022, fm);
  vec3 N0 = normalize(vN), N = N0;
  bool top = N.y > .5;
  float mid = fbm3(vec3(p.xz * .09, 1.));
  float water = top ? smoothstep(.50, .60, fbm3(vec3(p.xz * .115, 5.)) + .05 * vnoise(vec3(p.xz * 2.3, 2.))) : 0.;
  float e = .014, h0 = ground(p.xz, fine, finer);
  if (top) N = normalize(N + vec3(h0 - ground(p.xz + vec2(e, 0.), fine, finer), 0., h0 - ground(p.xz + vec2(0., e), fine, finer)) / e * .8 * fine * (1. - water));
  float grit = vnoise(vec3(p.xz * 23., 3.)) * .5 + vnoise(vec3(p.xz * 71., 5.)) * .5;
  vec3 albedo = mix(vec3(.036, .035, .034), vec3(.088, .082, .075), mid) * (.62 + .76 * mix(.5, grit, fine));
  // crazed as it cooled: hairs of black, and chips that broke off paler than the skin
  float craze = 1. - smoothstep(.004, .02 + fm * .6, abs(vnoise(vec3(p.xz * .83, 11.)) + .06 * vnoise(vec3(p.xz * 5., 12.)) - .53)); 
  albedo *= 1. - .8 * craze * fine * (1. - water);
  albedo *= 1. + .55 * smoothstep(.70, .74, vnoise(vec3(p.xz * 6.3, 8.))) * fine * (1. - water);
  float dust = smoothstep(.52, .75, fbm3(vec3(p.xz * .2 + 9., 2.))) * (1. - water);
  albedo = mix(albedo, vec3(.17, .155, .135), dust * .55);
  albedo *= mix(1., .32, water);
  float deep = top ? 1. : smoothstep(-.05, .6, vT) * .9 + .02;       // down in a crack there is no light, until it opens
  albedo *= deep;
  float sh = sunShadow(vW, N0);
  vec3 col = albedo * (vec3(1., .905, .79) * 5.2 * max(dot(N, uSunDir), 0.) * sh + hazeBase(normalize(N + uSunDir * .3)) * 3.4 + .012);
  float cosT = max(dot(N, V), 0.);
  float F = .03 + .97 * pow(1. - cosT, 5.);
  float gloss = mix(.10 + .22 * smoothstep(.3, .7, mid), 1., water);
  vec3 R = reflect(-V, normalize(mix(N, vec3(0., 1., 0.), water)));
  col += (top ? mirror(vW, R) : voidSky(R)) * F * gloss * mix(.55, 1., sh);
  vec3 H = normalize(uSunDir + V);
  col += vec3(1., .905, .79) * 5.2 * pow(max(dot(N, H), 0.), mix(34., 420., water)) * mix(.05, .5, water) * sh;
  col += albedo * lampLight(vW, N, V, 1.5 * gloss, 60.) * 3.4;
  vec3 tf = uFlash.xyz - vW; float df = length(tf);
  col += uFlashC * uFlash.w * albedo * (max(dot(N, tf / max(df, .01)), 0.) + .1) * 40. / (1. + df * df * .02);
  // one engraved hairline: the bearing to the structure
  float bearing = (1. - smoothstep(.02, .05 + fw, abs(p.x))) * step(p.z, 0.) * (1. - smoothstep(.6, 2., fw)) * step(.18, vnoise(vec3(p.z * .8, 1., 1.)));
  col = mix(col, vec3(.0), bearing * .7) + vec3(1., .19, .12) * bearing * .05;
  // the cracks wake a moment before it breaks
  col += vec3(1., .22, .12) * smoothstep(-.6, 0., vT) * (1. - step(0., vT)) * .05;
  col *= deep;
  gl_FragColor = vec4(applyFog(col, vW), 1.);
}`;

const SKY_FRAG = /* glsl */ `
${NOISE}${SKY}
uniform float uStars; varying vec3 vL;
void main(){
  vec3 d = normalize(vL);
  vec3 col = voidSky(d);
  vec3 c = d * 380.; vec3 id = floor(c); float h = hash13(id);
  float st = step(.9982, h) * smoothstep(.42, .05, length(fract(c) - .5)) * (.3 + .7 * hash13(id + 7.));
  col += vec3(.8, .86, 1.) * st * uStars * .5 * smoothstep(.05, .75, abs(d.y - .1)) * (1. - smoothstep(.3, .9, dot(d, uSunDir)));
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
  vF = pow(max(dot(normalize(rel), uSunDir), 0.), 4.);
}`;
const DUST_FRAG = /* glsl */ `
varying float vA; varying float vF;
void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, 0., d) * vA;
  gl_FragColor = vec4(vec3(.74, .66, .55) * (.10 + 2.6 * vF) * a, 1.); }`;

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
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, uCrumble: { value: -1 }, uOrigin: { value: new THREE.Vector3() }, uMirror: { value: new THREE.Vector4(0, 0, 0, 1) } }, vertexShader: FLOOR_VERT, fragmentShader: FLOOR_FRAG }));
  m.position.copy(PLATFORM.center);
  m.frustumCulled = false;
  m.userData.edge = edge;
  return m;
}

// ── what the walls carry: fins and buttresses, cast with them. Real edges for the light to catch, and scale.
// Above the line they keep clear of where a body climbs; below it nobody walks, and it is allowed to be monstrous.
function makeRibs() {
  let seed = 23; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const P = [], Nn = [];
  const v = () => new THREE.Vector3(), n = v(), a = v(), b = v();
  const quad = (p, q, r, s, out) => {
    n.crossVectors(a.subVectors(q, p), b.subVectors(s, p)).normalize();
    const flip = n.dot(out) < 0; if (flip) n.negate();
    for (const x of flip ? [p, s, r, p, r, q] : [p, q, r, p, r, s]) { P.push(x.x, x.y, x.z); Nn.push(n.x, n.y, n.z); }
  };
  // one fin on a battered wall: face (sx, sz), from (z0, r0) to (z1, r1), at u across, w wide, standing out p0..p1
  const fin = (sx, sz, z0, r0, z1, r1, u, w, p0, p1) => {
    const tx = -sz * Math.SQRT1_2, tz = sx * Math.SQRT1_2, ox = sx * Math.SQRT1_2, oz = sz * Math.SQRT1_2;
    const pt = (z, r, uu, o) => new THREE.Vector3(ox * (r * Math.SQRT1_2 + o) + tx * uu, z, oz * (r * Math.SQRT1_2 + o) + tz * uu);
    const o = new THREE.Vector3(ox, 0, oz), t = new THREE.Vector3(tx, 0, tz), up = new THREE.Vector3(0, Math.sign(z1 - z0), 0);
    const k = 0.82; // the outer edge a little narrower: a cast has draft
    const A = [pt(z0, r0, u - w, -1), pt(z0, r0, u + w, -1), pt(z0, r0, u + w * k, p0), pt(z0, r0, u - w * k, p0)];
    const B = [pt(z1, r1, u - w, -1), pt(z1, r1, u + w, -1), pt(z1, r1, u + w * k, p1), pt(z1, r1, u - w * k, p1)];
    quad(A[3], A[2], B[2], B[3], o); quad(A[0], A[3], B[3], B[0], t.clone().negate()); quad(A[2], A[1], B[1], B[2], t);
    quad(B[0], B[1], B[2], B[3], up); quad(A[0], A[1], A[2], A[3], up.clone().negate());
  };
  const WALLS = [[88, 346, 120, 318], [120, 280, 178, 236], [178, 196, 236, 156]];
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    for (const [z0, r0, z1, r1] of WALLS) for (const h of [1, -1]) {
      const half = (Math.min(r0, r1) * Math.SQRT1_2) - 5;
      for (let u = -half; u < half; u += 7 + rnd() * 24) {
        if (h > 0 && z0 === 88 && sx > 0 && sz > 0 && Math.abs(u) < 26) continue; // the opening
        const f0 = h > 0 ? 0.14 + rnd() * 0.3 : 0, f1 = rnd() < 0.3 ? 0.55 + rnd() * 0.35 : 1;
        const g = (f) => [z0 + (z1 - z0) * f, r0 + (r1 - r0) * f];
        const [za, ra] = g(f0), [zb, rb] = g(f1);
        const big = rnd() < 0.22;
        fin(sx, sz, za * h, ra, zb * h, rb, u, big ? 2 + rnd() * 2.6 : 0.5 + rnd() * 0.9, big ? 2 + rnd() * 2.5 : 0.7 + rnd(), h > 0 ? 0.4 + rnd() * 0.7 : 0.6 + rnd() * 2);
      }
    }
    // the pedestal under the lower terminal, and the hanging blade: long keels running in to the stem
    for (let u = -52; u < 52; u += 6 + rnd() * 9) fin(sx, sz, -266, 92, -(330 + rnd() * 58), 92, u, 0.7 + rnd() * 1.5, 1 + rnd() * 3, 0.8 + rnd() * 2);
    for (let u = -230; u < 230; u += 9 + rnd() * 34) {
      const lim = (r) => Math.abs(u) < r * Math.SQRT1_2 - 4;
      if (!lim(420)) continue;
      const f0 = rnd() * 0.3, f1 = 0.6 + rnd() * 0.4, g = (f) => [-(14 + 74 * f), 508 - 98 * f];
      const [za, ra] = g(f0), [zb, rb] = g(f1);
      fin(sx, sz, za, ra, zb, rb, u, 0.8 + rnd() * 2.4, 0.8 + rnd() * 2, 3 + rnd() * 10);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  return g;
}

// ── The drift: slabs broken off something, turning slowly in the dust. They have weight: they can be hit, and they hit.
const SLAB_VERT = /* glsl */ `
${COLLAPSE_GLSL}
attribute vec4 aS; varying vec3 vW; varying vec3 vN; varying vec3 vL; varying float vHeat; varying float vHurt;
void main(){
  mat4 M = modelMatrix * instanceMatrix;
  vec4 w = M * vec4(position, 1.); vec3 n = normalize(mat3(M) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vL = position * sc + aS.xyz * 90.; vHeat = 0.; vHurt = aS.w;
  if (uHole.w > 0.) pull(w.xyz, n, M[3].xyz, fract(aS.xyz * 7.3), vHeat);
  vW = w.xyz; vN = n; gl_Position = projectionMatrix * viewMatrix * w;
}`;
const SLAB_FRAG = STRUCT_FRAG.replace('void main(){', 'varying float vHurt;\nvoid main(){').replace('gl_FragColor = vec4(applyFog(col, vW), 1.);', `
  // where it has been hit it still glows, down in the cracks
  col += vec3(1., .26, .06) * vHurt * (pow(1. - abs(vnoise(p * .8 + 3.) - .5) * 2., 14.) * 5. + seam * 1.4);
  gl_FragColor = vec4(applyFog(col, vW), 1.);`);
export const SLABS = 150, CHUNKS = 96; // chunks: what a broken one leaves, waiting at no size
function makeSlabs() {
  let seed = 91; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const group = new THREE.Group(), kinds = [], list = [];
  const mat = new THREE.ShaderMaterial({ uniforms: { ...U, uCrystal: { value: 0 }, uGate: { value: 0 } }, defines: { FREE: '', COLLAPSE: '' }, vertexShader: SLAB_VERT, fragmentShader: SLAB_FRAG });
  for (let k = 0; k < 6; k++) {
    // hewn: a block with its corners struck off
    const pts = [], sx = 0.5, sy = 0.5 * (0.35 + rnd() * 0.5), sz = 0.5 * (0.22 + rnd() * 0.5);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
      const c = [(i & 1 ? 1 : -1) * sx, (i & 2 ? 1 : -1) * sy, (i & 4 ? 1 : -1) * sz], cut = 0.04 + rnd() * rnd() * 0.55;
      c[j] *= 1 - cut * 1.6; c[(j + 1) % 3] *= 1 - rnd() * 0.06; pts.push(new THREE.Vector3(...c));
    }
    const geo = new ConvexGeometry(pts), cap = Math.ceil(SLABS / 6) + CHUNKS / 6;
    const aS = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); aS.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aS', aS);
    const m = new THREE.InstancedMesh(geo, mat, cap); m.frustumCulled = false; m.count = 0;
    group.add(m); kinds.push(m);
  }
  for (let i = 0; i < SLABS; i++) {
    // a loose ring about the structure, thicker low and toward the floor you start on
    const a = rnd() * Math.PI * 2, near = rnd() < 0.42;
    const r = near ? 560 + rnd() * 760 : 620 + rnd() * 1500, an = near ? Math.PI / 2 + (rnd() - 0.5) * 1.5 : a;
    const L = rnd() < 0.12 ? 34 + rnd() * 52 : 3 + rnd() * rnd() * 26;
    const base = new THREE.Vector3(Math.cos(an) * r, 90 + rnd() * 940, Math.sin(an) * r);
    if (Math.hypot(base.x - 0, base.z - 1600) < 150 && base.y < 260) base.y += 260;      // not over the floor
    if (base.x > 0 && base.z > 0 && Math.abs(base.x - base.z) < 130 && Math.abs(base.y - 712) < 90) base.y += 190;  // the opening's approach stays clear
    const m = kinds[i % 6], idx = m.count++;
    m.geometry.attributes.aS.setXYZW(idx, rnd(), rnd(), rnd(), 0);
    list.push({ i, m, idx, base, L, r: L * 0.42, pos: base.clone(), axis: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), w: (0.012 + rnd() * 0.06) * (12 / (6 + L)) * (rnd() < 0.5 ? -1 : 1), ph: rnd() * 6.28, orb: (rnd() - 0.3) * 0.0016,
      sc: new THREE.Vector3(L, L * (0.7 + rnd() * 0.8), L * (0.7 + rnd() * 0.8)), hp: 1 + L / 9, hp0: 1 + L / 9, dead: 0, hurt: 0, push: new THREE.Vector3(), off: new THREE.Vector3() });
  }
  const chunks = [];
  for (let i = 0; i < CHUNKS; i++) { const m = kinds[i % 6], idx = m.count++; m.geometry.attributes.aS.setXYZW(idx, rnd(), rnd(), rnd(), 0); chunks.push({ m, idx, life: 0, L: 1, pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), w: (rnd() - 0.5) * 5, a: rnd() * 6 }); }
  let nextChunk = 0;
  const burst = (pos, r, vel, n, hot = 1) => {
    for (let i = 0; i < n; i++) {
      const c = chunks[nextChunk]; nextChunk = (nextChunk + 1) % CHUNKS;
      c.life = 9 + Math.random() * 5; c.L = r * (0.16 + Math.random() * Math.random() * 0.75); c.hot = hot;
      c.vel.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      c.pos.copy(pos).addScaledVector(c.vel, r * 0.55); c.vel.multiplyScalar(3 + Math.random() * 13).add(vel);
    }
  };
  // k: how hard. It glows where it was struck, gets shoved, and past its strength it comes apart (and drifts back, much later)
  const hit = (s, dir, k) => {
    s.hurt = Math.min(1.6, s.hurt + 0.5 * k); s.push.addScaledVector(dir, (k * 14) / (1 + s.L * 0.25)); s.hp -= k;
    if (s.hp > 0 || s.dead > 0) return false;
    s.dead = 50; burst(s.pos, s.r, s.push, Math.min(16, 5 + s.L * 0.4) | 0);
    return true;
  };
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  // the first block a ray meets between t0 and t1, on its real faces: { s, t } or null; n gets the face's normal
  const rayM = new THREE.Matrix4(), rayI = new THREE.Matrix4(), lr = new THREE.Ray(), tri = [0, 1, 2].map(() => new THREE.Vector3()), at = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), found = { s: null, t: 0 };
  const ray = (o, d, t0, t1, n) => {
    found.s = null; found.t = t1;
    for (const s of list) {
      if (s.dead > 0) continue;
      e1.subVectors(s.pos, o); const tc = e1.dot(d), R = s.L * 0.95;
      if (tc < t0 - R || tc > found.t + R || e1.lengthSq() - tc * tc > R * R) continue;
      s.m.getMatrixAt(s.idx, rayM); if (Math.abs(rayM.determinant()) < 1e-6) continue;
      rayI.copy(rayM).invert(); lr.origin.copy(o).applyMatrix4(rayI); lr.direction.copy(d).transformDirection(rayI);
      const P = s.m.geometry.attributes.position;
      for (let i = 0; i < P.count; i += 3) {
        for (let j = 0; j < 3; j++) tri[j].fromBufferAttribute(P, i + j);
        if (!lr.intersectTriangle(tri[0], tri[1], tri[2], true, at)) continue;
        const t = at.applyMatrix4(rayM).sub(o).dot(d);
        if (t < t0 || t > found.t) continue;
        found.t = t; found.s = s;
        for (const v of tri) v.applyMatrix4(rayM);
        n.crossVectors(e1.subVectors(tri[1], tri[0]), e2.subVectors(tri[2], tri[0])).normalize();
      }
    }
    return found.s ? found : null;
  };
  const pq = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const update = (t, dt, pull) => { // pull: the singularity (collapse.js), which takes these as well, the near ones first
    for (const c of chunks) {
      if (c.life <= 0 && c.life !== -1) { c.life = -1; c.m.setMatrixAt(c.idx, M.makeScale(1e-4, 1e-4, 1e-4)); }
      if (c.life <= 0) continue;
      if (pull?.gone) c.life = Math.min(c.life, 0.4);
      c.life -= dt; c.vel.multiplyScalar(Math.exp(-dt * 0.12)); c.pos.addScaledVector(c.vel, dt); c.a += c.w * dt;
      c.m.setMatrixAt(c.idx, M.compose(c.pos, q.setFromAxisAngle(c.axis, c.a), sc.setScalar(c.L * Math.min(1, Math.max(c.life, 0) / 2.5))));
      c.hot *= Math.exp(-dt * 0.6); c.m.geometry.attributes.aS.setW(c.idx, c.hot * 1.3);
    }
    for (const s of list) {
      const a = s.orb * t, c = Math.cos(a), n = Math.sin(a);
      s.off.addScaledVector(s.push, dt); s.push.multiplyScalar(Math.exp(-dt * 0.25));
      s.pos.set(s.base.x * c - s.base.z * n, s.base.y + Math.sin(t * 0.05 + s.ph) * 4, s.base.x * n + s.base.z * c).add(s.off);
      if (s.dead > 0) { s.dead -= dt; if (s.dead <= 0) { s.hp = s.hp0; s.off.set(0, 0, 0); s.push.set(0, 0, 0); s.back = 0; } }
      s.back = Math.min(1, (s.back ?? 1) + dt * 0.4);
      s.hurt *= Math.exp(-dt * 0.55);
      q.setFromAxisAngle(s.axis, s.ph + t * s.w);
      let k = s.dead > 0 ? 1e-4 : s.back;
      if (pull) {
        pq.subVectors(s.pos, pull.at); const d = pq.length(), e = pull.gone ? 1 : pull.k * THREE.MathUtils.clamp((pull.reach - d * 0.8) / (d * 0.9 + 260), 0, 1);
        pq.multiplyScalar(1 - e * e).applyAxisAngle(Y, e * e * 3.2); s.pos.copy(pull.at).add(pq); k *= Math.max(1 - e * e * e, 1e-4);
      }
      sc.copy(s.sc).multiplyScalar(k);
      s.m.setMatrixAt(s.idx, M.compose(s.pos, q, sc));
      s.m.geometry.attributes.aS.setW(s.idx, s.hurt);
    }
    for (const m of kinds) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aS.needsUpdate = true; }
  };
  update(0, 0);
  return { group, list, pull: null, update, hit, ray, burst, reset() { for (const s of list) { s.dead = 0; s.hp = s.hp0; s.hurt = 0; s.back = 1; s.off.set(0, 0, 0); s.push.set(0, 0, 0); } for (const c of chunks) c.life = Math.min(c.life, 0); } };
}

// ── The others: shapes in the haze, kilometres off. You never reach them. It was not the only one.
const FAR_FRAG = /* glsl */ `
${NOISE}${SKY}${FOG}
uniform float uFar; varying vec3 vW; varying vec3 vN; varying vec3 vL;
void main(){
  vec3 dir = normalize(vW - uCamPos); float d = distance(vW, uCamPos);
  float f = 1. - exp(-d * .000215 * (1. + 1.2 * smoothstep(700., -900., vW.y)));
  vec3 col = vec3(.006, .0062, .007) + vec3(.02, .018, .015) * max(dot(normalize(vN), uSunDir), 0.) * (.6 + .4 * vnoise(vW * .01));
  gl_FragColor = vec4(mix(col, voidSky(dir), clamp(max(f, 1. - uFar), 0., 1.)), 1.);
}`;
function makeFar() {
  const g = new THREE.Group(), mat = shader(FAR_FRAG);
  const spec = [[-3300, 300, -4600, 520, 2600, 700, 0.3, 0], [3900, -200, -5200, 900, 1500, 900, 0.8, 1], [-6200, 900, -900, 700, 3400, 500, 0.1, 0], [1500, 1500, -7800, 1300, 420, 1300, 0.78, 1], [5600, 500, 2100, 500, 2200, 640, 0.5, 0]];
  for (const [x, y, z, w, h, d, r, oct] of spec) {
    const m = new THREE.Mesh(oct ? new THREE.CylinderGeometry(w * 0.16, w, h / 2, 4, 1).translate(0, h / 4, 0) : new THREE.CylinderGeometry(w * 0.34, w * 0.5, h, 4, 1), mat);
    m.position.set(x, y, z); m.rotation.y = r; g.add(m);
    if (oct) { const b = new THREE.Mesh(new THREE.CylinderGeometry(w, w * 0.16, h / 2, 4, 1).translate(0, -h / 4 - 14, 0), mat); b.position.copy(m.position); b.rotation.y = r; g.add(b); }
  }
  return g;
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
  parts.Ribs = new THREE.Mesh(makeRibs());
  parts.Ribs.name = 'Ribs';
  for (const [name, mesh] of Object.entries(parts)) {
    mesh.material = name === 'Line' ? matL : name.startsWith('Diamond') ? matD : matS;
    structure.add(mesh);
  }
  parts.Ribs.castShadow = true;
  const portal = makePortal(U, GATE, COLLAPSE_GLSL, scene);
  const gate = portal.mesh;
  structure.add(gate);
  structure.position.copy(CENTER);
  scene.add(structure);
  const slabs = makeSlabs();
  scene.add(slabs.group);
  scene.add(makeFar());
  // two lights for lit things near the opening: one in its mouth, one that goes with the halo. Never removed, only dimmed.
  const gateLight = new THREE.PointLight(0xff8a50, 0, 60, 1.6);
  gateLight.position.copy(GATE.mouth).addScaledVector(GATE.out, 3).add(CENTER);
  const haloLight = new THREE.PointLight(0x4a8cff, 0, 9, 1.5);
  const flashLight = new THREE.PointLight(0xffa066, 0, 160, 1.4);
  scene.add(gateLight, haloLight, flashLight);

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

  // the star, for the things with real materials (the subject, the ship). It throws one shadow map that follows you;
  // the stone and the floor read the same map by hand (glsl.js SHADOW)
  const sun = new THREE.DirectionalLight(new THREE.Color(1, 0.905, 0.79), 5.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const SR = 44;
  Object.assign(sun.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 1, far: 420 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.2;
  scene.add(sun, sun.target);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const texel = (2 * SR) / 2048, sR = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN).normalize(), sU = new THREE.Vector3().crossVectors(SUN, sR), sp = new THREE.Vector3();
  const follow = (p) => { // snapped to its own texels: the edges do not crawl
    const a = Math.round(p.dot(sR) / texel) * texel, b = Math.round(p.dot(sU) / texel) * texel, c = p.dot(SUN);
    sp.copy(sR).multiplyScalar(a).addScaledVector(sU, b).addScaledVector(SUN, c);
    sun.target.position.copy(sp); sun.position.copy(sp).addScaledVector(SUN, 200);
    if (sun.shadow.map) { U.uShadow.value = sun.shadow.map.depthTexture; U.uShadowM.value.copy(sun.shadow.matrix); U.uShadowOn.value = 1; }
  };
  scene.add(new THREE.HemisphereLight(0x8a949e, 0x1c1713, 1.15));
  const lineGlow = new THREE.PointLight(0xff4a30, 0, 900, 1.2);
  lineGlow.position.copy(CENTER);
  scene.add(lineGlow);

  // environment for glossy bits: the haze itself, with two long soft banks of it brighter than the rest
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = sky.clone();
  envSky.material = sky.material.clone();
  Object.assign(envSky.material.uniforms, U, { uStars: { value: 0 } });
  envScene.add(envSky);
  const card = (x, y, z, w, h, r, g, b) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m); };
  card(-60, 46, 30, 120, 16, 0.62, 0.68, 0.76);
  card(70, 30, 40, 80, 9, 0.42, 0.44, 0.47);
  card(0, 80, -20, 60, 30, 0.30, 0.31, 0.33);
  scene.environment = pm.fromScene(envScene, 0.02, 1, 40000).texture;
  scene.environmentIntensity = 1.0;

  return {
    scene, sky, structure, dust, lineGlow, floor, gate, gateLight, haloLight, flashLight, uGate, parts, portal, slabs, sun, follow,
    update(t, dt, camera, bufH) {
      U.uFogTime.value = t;
      sky.position.copy(camera.position);
      portal.update(t, dt, camera, bufH);
      slabs.update(t, dt, slabs.pull);
      U.uFlash.value.w *= Math.exp(-dt * 9);
      flashLight.intensity = U.uFlash.value.w * 900;
      parts.DiamondTop.rotation.y += dt * 0.015;
      parts.DiamondBottom.rotation.y -= dt * 0.015;
    },
    // one flash of light in the world (a hit, a blast): k ~ 0.2 a shot, 4 a wreck
    flash(p, k, r = 1, g = 0.6, b = 0.35) { if (k < U.uFlash.value.w * 0.7) return; U.uFlash.value.set(p.x, p.y, p.z, k); U.uFlashC.value.setRGB(r, g, b); flashLight.position.copy(p); flashLight.color.setRGB(r, g, b); },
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
// a ray (structure space) against the solid: distance or -1, and the face's normal
export function rayStructure(o, d, max, n) {
  const f = (t) => { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; return Math.abs(x) + Math.abs(z) - structureRadius(Math.abs(y)); };
  let t0 = 0;
  for (let t = 4; t < max; t += 5) {
    if (f(t) < 0) {
      if (inGate({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t }, 0)) { t0 = t; continue; }
      let a = t0, b = t; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (f(m) < 0) b = m; else a = m; }
      const x = o.x + d.x * a, y = o.y + d.y * a, z = o.z + d.z * a, e = 0.4, ay = Math.abs(y);
      const dr = (structureRadius(ay + e) - structureRadius(Math.max(ay - e, 0))) / (2 * e);
      if (Math.abs(dr) > 6) n.set(0, Math.sign(y) || 1, 0); else n.set(Math.sign(x) || 1, -dr * (Math.sign(y) || 1), Math.sign(z) || 1).normalize();
      return a;
    }
    t0 = t;
  }
  return -1;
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
    uLens: { value: new THREE.Vector4() }, uDisc: { value: new THREE.Vector4() }, uRipple: { value: 0 }, uGlitch: { value: 0 },
    // the portal: the shutter stays open and what is bright is dragged sideways, its colours arriving apart
    uDrag: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */ `
  uniform sampler2D tDiffuse; uniform float uTime, uExposure, uGrain, uOpen, uFade; uniform vec2 uRes; varying vec2 vUv;
  uniform vec4 uLens, uDisc; uniform float uRipple, uGlitch, uDrag;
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
    if (uDrag > 0.) {
      float row = floor(vUv.y * uRes.y / 5.), jit = h(vec2(row, floor(uTime * 15.))), len = uDrag * (.018 + .10 * jit * jit);
      vec3 tr = vec3(0.);
      for (int i = 0; i < 14; i++) {
        float k = (float(i) + jit) / 14., x = k * 2. - 1.;             // -1 the red end, +1 the blue
        vec3 s = min(max(texture2D(tDiffuse, uv + vec2(x * len, 0.)).rgb - .55, 0.), 3.);
        float e = dot(s, vec3(.34));
        tr += e * (vec3(1., .30, .05) * exp(-pow((x + .62) * 2.6, 2.)) + vec3(.9, .8, .74) * exp(-pow(x * 3.4, 2.)) + vec3(.07, .26, 1.) * exp(-pow((x - .60) * 2.4, 2.)));
      }
      c += tr * .30 * min(uDrag * 1.6, 1.);
    }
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
