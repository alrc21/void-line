// The two planets behind the glass at the summit (apex.js), and the glass itself.
// One: the eye, a desert under red haze with a colossal lit arch on the horizon that only ever grows.
// Two: the giant, pale dunes under an olive-black sky and a red planet that is mostly in its own dark.
//
// Everything is built at boot and hidden: one ground mesh for both (rings of grid that follow you, each on its own cells),
// one sky, a few still figures, the glass that leads back. The ground is a function, written twice: here for the feet,
// in GLSL for the picture. Sines only, so both agree to the millimetre.
import * as THREE from 'three';
import { U } from './exterior.js';
import { NOISE, SKY, SHADOW, MASS } from './glsl.js';

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
export const BALL_R = 3.4; // the glass: 6.8 m across

// ── the ground ─────────────────────────────────────────────────────────────
// a dune: a long rise into the wind, a crest, a short fall behind it; both feet of it flat
const foot = (x) => x * x * (1.6 - 0.6 * x);
const ridge = (s) => { const t = s - Math.floor(s), a = foot(Math.min(t / 0.74, 1.3)), b = foot(Math.min((1 - t) / 0.26, 1.3)), h = Math.max(0.08 - Math.abs(a - b), 0) / 0.08; return Math.min(a, b) - h * h * 0.02; };
const ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const sin = Math.sin, exp = Math.exp;
export function duneH(w, x, z) {
  if (w < 1.5) {
    const c = ss(70, 480, Math.abs(x + 20 * sin(z * 0.006)));
    const s = (-z + 34 * sin(x * 0.0061 + 0.7) + 15 * sin(x * 0.0173 + z * 0.004 + 2)) / 236 + 0.5894;
    const m = (-z * 0.93 + x * 0.36 + 7 * sin(x * 0.031 + 1) + 5 * sin(z * 0.043)) / 53;
    return ridge(s) * (4.5 + 38 * c) * (0.62 + 0.38 * sin(x * 0.0037 + 1.3) * sin(z * 0.0029 + 0.4)) + ridge(m) * (0.7 + 2.6 * c);
  }
  const s = (-z + 0.16 * x + 30 * sin(x * 0.0071 + 0.4) + 11 * sin(x * 0.019 + z * 0.006 + 1)) / 250 + 0.42;
  const m = (-z * 0.8 + x * 0.6 + 8 * sin(x * 0.027 + 2) + 6 * sin(z * 0.037)) / 61, r2 = x * x + z * z;
  const hx = (x + 300) / 250, hz = (z + 430) / 170;
  return ridge(s) * 15 * (0.7 + 0.3 * sin(x * 0.0043 + 0.5) * sin(z * 0.0031 + 2)) + ridge(m) * 2 * (1 - exp(-r2 / 3000)) + (15 + 6 * ss(-20, 70, x)) * exp(-Math.sqrt(z * z + 1.5) / 48 - x * x / 26000) + 44 * exp(-hx * hx - hz * hz);
}
const DUNE = /* glsl */ `
uniform float uPlanet;
float foot(float x){ return x * x * (1.6 - .6 * x); }
float ridge(float s){ float t = fract(s), a = foot(min(t / .74, 1.3)), b = foot(min((1. - t) / .26, 1.3)), h = max(.08 - abs(a - b), 0.) / .08; return min(a, b) - h * h * .02; }
float duneH(vec2 p){
  float x = p.x, z = p.y;
  if (uPlanet < 1.5) {
    float c = smoothstep(70., 480., abs(x + 20. * sin(z * .006)));
    float s = (-z + 34. * sin(x * .0061 + .7) + 15. * sin(x * .0173 + z * .004 + 2.)) / 236. + .5894;
    float m = (-z * .93 + x * .36 + 7. * sin(x * .031 + 1.) + 5. * sin(z * .043)) / 53.;
    return ridge(s) * (4.5 + 38. * c) * (.62 + .38 * sin(x * .0037 + 1.3) * sin(z * .0029 + .4)) + ridge(m) * (.7 + 2.6 * c);
  }
  float s = (-z + .16 * x + 30. * sin(x * .0071 + .4) + 11. * sin(x * .019 + z * .006 + 1.)) / 250. + .42;
  float m = (-z * .8 + x * .6 + 8. * sin(x * .027 + 2.) + 6. * sin(z * .037)) / 61., r2 = x * x + z * z;
  vec2 q = vec2((x + 300.) / 250., (z + 430.) / 170.);
  return ridge(s) * 15. * (.7 + .3 * sin(x * .0043 + .5) * sin(z * .0031 + 2.)) + ridge(m) * 2. * (1. - exp(-r2 / 3000.)) + (15. + 6. * smoothstep(-20., 70., x)) * exp(-sqrt(z * z + 1.5) / 48. - x * x / 26000.) + 44. * exp(-dot(q, q));
}`;

// ── the skies ──────────────────────────────────────────────────────────────
// each is a function of a direction: the dome calls it, the haze takes its low part, the glass bends it upside down
const WSKY = /* glsl */ `
uniform float uTime; uniform vec4 uWalk;                    // x: how much the arch has grown, y: how far to the side you are
vec2 eyeQ(vec3 d){ float a = max(length(d.xz), 1e-3); return vec2(d.x / max(-d.z, .02) + uWalk.y, d.y / a) * uWalk.x / .222; }
vec3 eyeHaze(vec3 d){                                       // the light the arch puts into the air
  float a = max(length(d.xz), 1e-3), fr = smoothstep(-.5, 1., -d.z / a); vec2 q = eyeQ(d); float y = max(q.y, 0.);
  vec3 c = vec3(.080, .0155, .0085) * (.05 + .90 * fr * fr) * exp(-max(d.y / a, 0.) * 6.5);
  if (d.z < 0.) c += (vec3(.20, .040, .0115) * exp(-q.x * q.x * 1.6 - y * 16.) + vec3(.050, .0082, .0034) * exp(-q.x * q.x * .30 - y * 1.9)) * fr;
  return c;
}
vec3 eyeSky(vec3 d){
  float a = max(length(d.xz), 1e-3), e = d.y / a, fr = smoothstep(-.4, 1., -d.z / a);
  vec3 dh = normalize(vec3(d.x, max(d.y, 0.), d.z));
  vec3 col = eyeHaze(dh);
  if (e < 0.) return mix(col, vec3(.010, .0035, .003), smoothstep(0., -.35, e) * .9);
  vec2 q = eyeQ(d);
  // smoke, lit from underneath, gathering over the arch; it drifts
  vec3 s = vec3(d.x * 3.1, d.y * 4.4 - uTime * .0022, d.z * 3.1);
  float n = fbm3(s + 3.7), n2 = fbm(s * vec3(2.1, 1.7, 2.1) + n * 2.4 + vec3(uTime * .004, 0., 0.)), n3 = fbm3(s * vec3(6.5, 5.5, 6.5) + n2 * 3.5);
  float wisp = smoothstep(.24, .78, n * .4 + n2 * .6); wisp *= wisp * (.45 + 1.1 * n3) * smoothstep(.0, .14, e) * exp(-e * 5.2) * fr;
  col += vec3(.46, .084, .0370) * wisp * (.13 + exp(-pow(abs(q.x + .35), 2.) * .22)) * step(d.z, 0.);
  col = col * mix(1., .42, smoothstep(.16, .62, e)) + vec3(.0010, .0005, .0005);                    // black overhead
  if (d.z < 0.) {
    float X = abs(q.x), px = fwidth(q.y) + 1e-4;
    float hx = q.x + .06, hill = .585 * exp(-pow(abs(hx) / (hx < 0. ? 1.62 : 2.2), 2.1)), body = smoothstep(px, -px, q.y - hill);    // the right haunch is longer and lower
    float in1 = max(1. - X * X, 0.), top = .11 + .235 * pow(in1, .66), low = .11 * pow(min(X, 1.), 2.8);
    float sd = max(max(q.y - top, low - q.y), (X - 1.) * .6);
    float lip = length(vec2((q.x + .05) / 1.44, (q.y - .02) / .445));
    // the mass: nearly black and round; its under side red with what burns inside it; its crown goes into the sky
    vec3 b = vec3(.0125, .0019, .0011) * (1. - .55 * smoothstep(.2, 1., q.y / max(hill, .05))) + vec3(.010, .0016, .0007) * exp(-max(sd, 0.) * 6.);
    float under = (1. - smoothstep(.86, 1.0, lip)) * smoothstep(.02, .24, q.y);
    b += (vec3(.075, .0115, .0046) * exp(-max(sd, 0.) * 11.) + vec3(.013, .0021, .0010)) * under * (1. - .35 * smoothstep(-.2, 1., q.x));
    b = mix(b, col, .45 * smoothstep(.72, 1., q.y / max(hill, .05)));
    b = mix(b, eyeHaze(d), .62 * exp(-q.y * 15.) + .02);
    col = mix(col, b, body);
    // inside: salmon, and white only low in the middle, where the ground meets it; something curved, far in
    float t = q.y / .345;
    vec3 f = mix(vec3(.74, .150, .056), vec3(.33, .054, .0270), smoothstep(.02, .90, t)) * mix(1., .72, smoothstep(.2, 1., X));
    f *= 1. + .13 * smoothstep(.010, -.010, q.y - (.285 - .24 * q.x - .13 * q.x * q.x));
    f += vec3(1.00, .52, .17) * exp(-t * 8.5 - q.x * q.x * 3.6) + vec3(.55, .125, .020) * exp(-t * 5. - q.x * q.x * .9);
    col = mix(col, f, smoothstep(px * 1.5, -px * 1.5, sd) * step(X, 1.));
    col += vec3(.050, .0080, .0032) * exp(-max(sd, 0.) * 20.) * step(0., sd) * smoothstep(1.3, .7, X);   // it spills, softly: there is no line round it
  }
  return col;
}
const vec3 GP = vec3(.008, .136, -.99068);                  // where the giant stands: 8 degrees up, straight ahead
vec3 giantHaze(vec3 d){
  float a = max(length(d.xz), 1e-3), e = max(d.y / a, 0.), f = d.z / a, l = d.x / a;
  vec3 c = vec3(.270, .125, .058) * exp(-e * 14.) + vec3(.034, .0145, .0052) * exp(-e * 4.6);
  c *= .20 + .80 * smoothstep(.75, -.95, f) * (.84 - .26 * l);
  return c + vec3(.0088, .0054, .0023) * (1. - .45 * smoothstep(.2, .9, e));                      // olive-black
}
vec3 giantSky(vec3 d){
  float a = max(length(d.xz), 1e-3), e = d.y / a;
  vec3 dh = normalize(vec3(d.x, max(d.y, 0.), d.z)), hz = giantHaze(dh);
  if (e < 0.) return mix(hz, vec3(.0050, .0036, .0024), smoothstep(0., -.3, e) * .92);
  vec3 r = normalize(cross(GP, vec3(0., 1., 0.))), u = cross(r, GP);
  vec2 p = vec2(dot(d, r), dot(d, u)) / .168; float rr = length(p), front = step(0., dot(d, GP)), px = fwidth(rr) + 1e-4;
  vec3 col = hz;
  float glare = front * exp(-max(rr - 1., 0.) * 2.2);
  // stars, only where the giant leaves the dark alone
  vec3 sc = d * 210., id = floor(sc); float h = hash13(id);
  col += vec3(1., .86, .70) * step(.9972, h) * smoothstep(.18, .02, length(fract(sc) - .5)) * (.08 + .7 * pow(hash13(id + 7.), 4.)) * smoothstep(.22, .6, e) * (1. - glare) * .7;
  if (front > 0. && rr < 1.2) {
    vec3 n = vec3(p, sqrt(max(1. - rr * rr, 0.))), L = vec3(-.905, .335, .262);
    vec3 m = vec3(n.x * .96 + n.y * .28, n.y * .96 - n.x * .28, n.z);            // it stands tilted
    float w = fbm3(m * vec3(1.6, 2.6, 1.6) + 9.), band = fbm3(vec3(m.y * 6.5 + w * .7, w * .8, 3.)), mott = fbm(m * vec3(10., 26., 10.) + w * 3.);
    float ndl = dot(n, L) + (mott - .5) * .16, lit = smoothstep(-.42, 1.02, ndl); lit = pow(lit, 3.7);
    vec3 al = mix(vec3(.38, .023, .0056), vec3(.56, .047, .0092), smoothstep(.28, .70, band)) * (.78 + .44 * mott);
    vec3 c = al * lit * 1.08 + vec3(1.05, .215, .034) * pow(1. - n.z, 3.2) * smoothstep(.05, .95, ndl) * .85;
    c += col * .80 + al * vec3(.050, .110, .22) + vec3(.0060, .0010, 0.);                                 // the far side is the sky's own black, a little warmer
    col = mix(col, c, smoothstep(px, -px, rr - 1.));
    col += vec3(.42, .095, .020) * exp(-max(rr - 1., 0.) * 30.) * step(1., rr) * smoothstep(.1, 1., dot(p, L.xy) / rr) * .30;
  }
  // sand, blown off the crests, stands between you and its foot: it goes by, slowly, from the left
  float n1 = fbm(vec3(d.x * 3.4 - uTime * .011, d.y * 6.5 + uTime * .002, d.z * 3.4)), n2 = fbm3(vec3(d.x * 12. - uTime * .030 + n1 * 2., d.y * 21., d.z * 12.));
  float v = clamp(exp(-e * 5.4) * (.26 + 1.30 * n1 + .50 * n2), 0., 1.);
  return mix(col, hz * (.86 + .5 * n2) + vec3(.052, .023, .0095) * v, v);
}
vec3 worldHaze(vec3 d, float w){ return w < 1.5 ? eyeHaze(d) : giantHaze(d); }
vec3 worldSky(vec3 d, float w){ return w < 1.5 ? eyeSky(d) : giantSky(d); }`;

const FILL = 'gl_Position.z = gl_Position.w * .999999;';
const SKY_V = `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p; ${FILL} }`;
const SKY_F = /* glsl */ `${NOISE}${WSKY} uniform float uPlanet; varying vec3 vD; void main(){ gl_FragColor = vec4(worldSky(normalize(vD), uPlanet), 1.); }`;

// rings of grid, each twice as coarse as the one inside it. A ring moves in steps of its own cells: a vertex is always
// somewhere it has been before, so nothing swims and nothing pops
const N = 192, LEVELS = 7, CELL = 0.6, PRINTS = 32, PRINT_LIFE = 60;
const GROUND_V = /* glsl */ `
${DUNE}
uniform vec3 uFoot, uSun; varying vec3 vP; varying float vS;
void main(){
  float c = ${CELL} * exp2(position.y); vec2 at = floor(uFoot.xz / (2. * c) + .5) * 2. * c + position.xz * c;
  float y = duneH(at); vP = vec3(at.x, y, at.y);
  // the dunes throw shadows on each other: up the ray, a few steps
  float s = 1., t = max(2.5, c * 1.5);
  for (int i = 0; i < 12; i++){ s = min(s, smoothstep(-.035, .045, (y + .35 + uSun.y * t - duneH(at + uSun.xz * t)) / t)); t *= 1.48; }
  vS = s;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;
const GROUND_F = /* glsl */ `
#define PRINTS ${PRINTS}
${NOISE}${DUNE}${WSKY}${SHADOW}
uniform vec3 uCamPos, uSun, uSunC, uAmb, uSand; uniform float uAir; varying vec3 vP; varying float vS;
uniform vec4 uPrint[PRINTS], uTrail;                         // x, z, heading, when; the circle all of them are in, and the time now
void main(){
  vec3 V = uCamPos - vP; float d = length(V); V /= d;
  vec2 p = vP.xz; float fw = max(length(fwidth(p)) * .7, .02), e = max(fw, .10);
  float h0 = duneH(p); vec2 g = vec2(duneH(p + vec2(e, 0.)) - h0, duneH(p + vec2(0., e)) - h0) / e;
  // the wind's own marks: long drifts lying along the crest, and close by, ripples
  float dr = vnoise(vec3(p.x * .085 + p.y * .03, p.y * .62 - p.x * .10, 2.)), dr2 = vnoise(vec3(p.x * .21, p.y * 1.9 - p.x * .22, 5.));
  float kd = (1. - smoothstep(.35, 1.6, fw)) * (1. - smoothstep(45., 170., d)), kr = (1. - smoothstep(.030, .095, fw)) * (1. - smoothstep(22., 58., d));
  g.y += ((dr - .5) * .13 + (dr2 - .5) * .045) * kd;
  if (kr > 0.) { float ph = (p.y - p.x * .11 + .55 * vnoise(vec3(p * .5, 1.)) + .10 * vnoise(vec3(p * 2.7, 4.))) * 21.; g.y += cos(ph) * .11 * kr * smoothstep(.25, .8, vnoise(vec3(p * .13, 6.)) * .6 + dr * .5); g.x += (vnoise(vec3(p * 9., 3.)) - .5) * .06 * kr; }
  // where somebody has walked: a sole pressed in, a rim pushed up round it, going as the wind fills it
  float pr = 0.;
  if (distance(p, uTrail.xy) < uTrail.z && fw < .12) {
    float kp = 1. - smoothstep(.03, .12, fw);
    for (int i = 0; i < PRINTS; i++) {
      vec2 o = p - uPrint[i].xy; float age = (uTrail.w - uPrint[i].w) / ${PRINT_LIFE}.;
      if (age > 1. || dot(o, o) > .16) continue;
      float cs = cos(uPrint[i].z), sn = sin(uPrint[i].z); vec2 l = vec2(o.x * cs - o.y * sn, o.x * sn + o.y * cs), R = vec2(.086 - .016 * smoothstep(-.02, .10, l.y), .185);
      vec2 k = l / R; float q = length(k), w = kp * (1. - age) * (1. - age);
      float in_ = 1. - smoothstep(.62, 1.02, q), dh = .30 * smoothstep(.35, .85, q) * (1. - smoothstep(.90, 1.15, q)) - .085 * smoothstep(1.0, 1.25, q) * (1. - smoothstep(1.3, 1.9, q));
      vec2 gl = k / max(q, .05) * dh * w; g += vec2(gl.x * cs + gl.y * sn, -gl.x * sn + gl.y * cs) * 1.5; pr = max(pr, in_ * w);
    }
  }
  g *= 1. - .85 * smoothstep(4., 40., fw);                                          // a pixel that covers a whole dune has no slope of its own
  vec3 n = normalize(vec3(-g.x, 1., -g.y));
  float sh = vS * mix(1., sunShadow(vP, n), step(d, 90.)), nl = dot(n, uSun);
  float dif = max(nl + .02, 0.) * sh, gr = pow(1. - max(dot(n, V), 0.), 4.);
  float grain = .86 + .28 * vnoise(vec3(p * 31., 1.)) * kr;
  // sand against the light: what grazes it goes through the top grains and comes out toward you
  float thru = pow(max(dot(-V, uSun), 0.), 3.) * gr * sh * smoothstep(-.10, .12, nl);
  float open = uPlanet < 1.5 ? mix(.028, 1., smoothstep(10., -150., p.y)) : 1.; // planet one: the light is what comes out of the eye, and where you arrive it hardly reaches
  vec3 col = (uSand * grain * (uSunC * dif + uAmb * (.55 + .45 * n.y) * (1. + .5 * dr * kd)) + uSunC * thru * .16) * open;
  // two: beyond the crest the air itself is lit, and the sand under it goes pale
  if (uPlanet > 1.5) { float k = smoothstep(70., 330., d); col *= mix(.62, 1., smoothstep(20., 160., d)); col = mix(col, uSand * vec3(3.05, 2.08, 1.62) * (.80 + .40 * mix(.5, dr, 1. - smoothstep(.12, .70, fw))) * (.30 + 1.9 * dif) * (.62 + .38 * vS), k * .80); }
  col *= 1. - .50 * pr;
  { vec2 q = p - vec2(34., 54.); col += uSand * grain * vec3(1.25, 1.32, 1.48) * (exp(-dot(q, q) / 62.) + .02 * exp(-dot(q, q) / 220.)) * (.35 + .65 * max(dot(n, normalize(vec3(-q.x, 3.2, -q.y))), 0.)); } // the way back lights the sand it stands on
  // a few grains face you, near the camera only
  if (d < 26.) { vec3 id = vec3(floor(p * 55.), 3.); float r = hash13(id); col += uSunC * step(.9972, r) * smoothstep(.0, .12, dif + thru) * pow(fract(r * 913. + dot(V.xz, vec2(3.1, 2.3))), 14.) * .9 * (1. - d / 26.); }
  float low = exp(-max(vP.y - 6., 0.) * .016);
  float f = 1. - exp(-pow(d * uAir, 1.25) * (.45 + .55 * low));
  gl_FragColor = vec4(mix(col, worldHaze(normalize(vec3(-V.x, max(-V.y, 0.) * .6, -V.z)), uPlanet), f), 1.);
}`;

// still people, far ahead: they do not turn round. When you get near there is nobody
const FIG_V = /* glsl */ `varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const FIG_F = /* glsl */ `${NOISE}${WSKY} uniform vec3 uCamPos, uSun, uSunC; uniform float uAir; varying vec3 vP; varying vec3 vN;
void main(){ vec3 V = uCamPos - vP; float d = length(V); V /= d; if (hash13(vec3(gl_FragCoord.xy, 1.)) > smoothstep(55., 100., d)) discard;
  vec3 c = vec3(.006, .003, .003) + uSunC * .05 * pow(1. - max(dot(normalize(vN), V), 0.), 3.) * max(dot(normalize(vN), uSun) + .3, 0.);
  gl_FragColor = vec4(mix(c, eyeHaze(normalize(vec3(-V.x, 0., -V.z))), 1. - exp(-pow(d * uAir, 1.25))), 1.); }`;

// ── the glass ──────────────────────────────────────────────────────────────
// a solid ball: a ray bends going in and again coming out, so what is behind it hangs upside down in it. From inside it is
// simply there, all round you. uKind: what it holds (0 the void, 1 and 2 the planets). uHost: where it stands
export const glassMat = (vert, uniforms) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms, vertexShader: vert, fragmentShader: /* glsl */ `
${NOISE}${SKY}${MASS}${WSKY}${DUNE.replace('uniform float uPlanet;', 'uniform float uKind;\n#define uPlanet uKind')}
uniform vec3 uCamPos, uSun, uSunC; uniform float uHost, uYaw; varying vec3 vW; varying vec3 vN;
// the dunes, from where the camera will stand when it is there: a walk down the ray, then its light in one line
vec3 sands(vec3 d){
  bool one = uKind < 1.5; vec3 o = one ? vec3(${eye0(1)}) : vec3(${eye0(2)}), sun = one ? vec3(${gl3(HOME[1].sun.toArray())}) : vec3(${gl3(HOME[2].sun.toArray())}), sc = one ? vec3(${gl3(HOME[1].sunC)}) : vec3(${gl3(HOME[2].sunC)}), sa = one ? vec3(${gl3(HOME[1].sand)}) : vec3(${gl3(HOME[2].sand)});
  float t = 1.5, h = 0.; for (int i = 0; i < 26; i++) { h = o.y + d.y * t - duneH(o.xz + d.xz * t); if (h < .002 * t || t > 2600.) break; t += max(h * 1.4, t * .035); }
  if (t > 2600.) return worldSky(d, uKind);
  vec2 p = o.xz + d.xz * t; float e = .4 + t * .004, y = duneH(p); vec3 n = normalize(vec3(y - duneH(p + vec2(e, 0.)), e, y - duneH(p + vec2(0., e))));
  float s = smoothstep(-.03, .05, (y + .4 + sun.y * 14. - duneH(p + sun.xz * 14.)) / 14.) * smoothstep(-.03, .05, (y + .4 + sun.y * 45. - duneH(p + sun.xz * 45.)) / 45.), dif = max(dot(n, sun) + .02, 0.) * s;
  vec3 c = sa * (sc * dif + vec3(.004, .0032, .003)) * (one ? mix(.028, 1., smoothstep(10., -150., p.y)) : 1.);
  if (!one) c = mix(c, sa * vec3(2.45, 1.67, 1.30) * (.30 + 1.9 * dif) * (.62 + .38 * s), smoothstep(70., 330., t) * .80);
  return mix(c, worldHaze(normalize(vec3(d.x, 0., d.z)), uKind), 1. - exp(-pow(t * (one ? ${HOME[1].air} : ${HOME[2].air}), 1.25)));
}
vec3 held(vec3 d){
  if (uKind > .5) return (d.y < .06 ? sands(d) : worldSky(d, uKind)) * (uKind < 1.5 ? 1.9 : .8);
  vec3 c = voidSky(vec3(d.x * -1., d.y, d.z)) * 1.6 + vec3(.006, .007, .009);           // the void, and the structure small in it, the line across it
  if (d.z < 0.) { vec2 q = d.xy / -d.z * 1050. + vec2(0., 40.); float a = abs(q.y), r = sR(a), k = smoothstep(6., -6., abs(q.x) - r * .86);
    c = mix(c, vec3(.010, .010, .012) + vec3(.09, .075, .06) * smoothstep(.55, .95, abs(q.x) / max(r, 1.)) * step(q.x, 0.), k); c += vec3(3.4, .55, .28) * k * smoothstep(9., 2., a); }
  return c;
}
void main(){
  vec3 V = normalize(vW - uCamPos), N = normalize(vN), d = V; float rim = 0.; vec3 add = vec3(0.);
  if (gl_FrontFacing) {
    vec3 r1 = refract(V, N, 1. / 1.5), p2 = N - 2. * dot(r1, N) * r1; d = refract(r1, -p2, 1.5); if (dot(d, d) < .01) d = reflect(r1, -p2);
    float cosv = max(dot(-V, N), 0.); rim = pow(1. - cosv, 3.5);
    vec3 R = reflect(V, N), H = normalize(uSun - V);
    vec3 env = uHost < .5 ? hazeBase(R) * 2.2 + vec3(.006) : worldHaze(normalize(vec3(R.x, abs(R.y), R.z)), uHost) * 1.2;
    float sp = pow(max(dot(N, H), 0.), 900.), dst = step(.985, hash13(floor(N * 70.))) * (.2 + rim);        // a hard glint; dust that has settled on it
    add = env * (.05 + .95 * rim) + uSunC * (sp * 2.2 + dst * .035 * smoothstep(-.4, .6, dot(N, uSun)));
  }
  float c = cos(uYaw), s = sin(uYaw); d = vec3(d.x * c - d.z * s, d.y, d.x * s + d.z * c);
  if (gl_FrontFacing) d = normalize(vec3(d.xy * .62, d.z));                                // it holds it a little nearer than it is
  gl_FragColor = vec4(held(normalize(d)) * (1. - rim * .85) + add, 1.);
}` });

// what each planet is lit by, and how it is photographed
const gl3 = (a) => a.map((x) => x.toFixed(5)).join(', '), eye0 = (n) => gl3([HOME[n].side0, duneH(n, 0, 0) + HOME[n].eye0, HOME[n].far]);
const HOME = {
  1: { sun: new THREE.Vector3(0, 0.085, -1).normalize(), sunC: [0.60, 0.120, 0.034], amb: [0.0030, 0.0013, 0.0013], sand: [0.40, 0.27, 0.20], air: 0.00072, body: 2.0, white: 0.80, edge: 26, sky: 0x3a1008, gnd: 0x140604, hemi: 0.25, env: 0.02,
    veil: [0.44, 0.13, 0.05], lift: [0, 0, 0], gamma: [1.0, 1.02, 1.0], gain: [1.0, 1.0, 1.0], dust: [0.075, 0.026, 0.012],
    eye0: 1.6, far: 88, side0: 0, pitch0: 0.118, fov0: 30, back: 15, tilt: 0.085 },   // eye0 … fov0: the frame you arrive on. back, tilt: the one you play in
  2: { sun: new THREE.Vector3(-0.66, 0.115, -0.74).normalize(), sunC: [2.3, 1.32, 0.86], amb: [0.0040, 0.0033, 0.0026], sand: [0.50, 0.375, 0.300], air: 0.00045, body: 3.2, white: 0.30, edge: 60, sky: 0x8a5a38, gnd: 0x0c0a08, hemi: 0.45, env: 0.08,
    veil: [0.46, 0.15, 0.06], lift: [0, 0, 0], gamma: [1.0, 1.0, 1.0], gain: [1.0, 1.0, 1.0], dust: [0.085, 0.055, 0.036],
    eye0: 2.7, far: 33, side0: 0, pitch0: 0.030, fov0: 42, back: 14, tilt: 0.10 },
};
const VEIL0 = [0.42, 0.44, 0.50];        // going home: the void's own cold light
export const ARRIVE = 3.6;               // seconds the picture is held for you before you can walk

// deps: scene, ext, hero, fx, camera, final, rim, key, renderer, S, sfx, tx, apex, stage(cine on/off), fwd, right, HERO_K, footGround, walkOut
export function makeWorlds(d) {
  const { scene, ext, hero, fx, camera, final, rim, key, renderer, S, sfx, apex, HERO_K } = d, FU = final.uniforms;
  const W = { uPlanet: { value: 1 }, uTime: U.uTime, uWalk: { value: new THREE.Vector4(1, 0, 0, 0) }, uCamPos: U.uCamPos, uFoot: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(0, 0.1, -1) }, uSunC: { value: new THREE.Vector3() },
    uPrint: { value: Array.from({ length: PRINTS }, () => new THREE.Vector4(0, 0, 0, -1e4)) }, uTrail: { value: new THREE.Vector4() },
    uAmb: { value: new THREE.Vector3() }, uSand: { value: new THREE.Vector3() }, uAir: { value: 0.001 }, uShadow: U.uShadow, uShadowM: U.uShadowM, uShadowOn: U.uShadowOn, uSunDir: U.uSunDir, uHaze: U.uHaze };
  const mat = (vertexShader, fragmentShader, o) => new THREE.ShaderMaterial({ uniforms: W, vertexShader, fragmentShader, ...o });
  const group = new THREE.Group(); group.name = 'worlds';
  const add = (g, m) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; group.add(o); return o; };

  // the ground
  {
    const S1 = N + 1, P = new Float32Array(S1 * S1 * LEVELS * 3), I = [], H = N / 2, hole = N / 4 - 2;
    for (let l = 0; l < LEVELS; l++) {
      const o = l * S1 * S1;
      for (let j = 0; j < S1; j++) for (let i = 0; i < S1; i++) P.set([i - H, l, j - H], (o + j * S1 + i) * 3);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        if (l && i - H >= -hole && i - H < hole && j - H >= -hole && j - H < hole) continue;
        const a = o + j * S1 + i; I.push(a, a + S1, a + 1, a + 1, a + S1, a + S1 + 1);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1));
    add(g, mat(GROUND_V, GROUND_F)).renderOrder = 0;
  }
  add(new THREE.SphereGeometry(10, 48, 32), mat(SKY_V, SKY_F, { side: THREE.BackSide, depthWrite: false })).renderOrder = 1;   // after the ground: only what the ground leaves
  // the figures of the first planet
  const figs = (() => {
    const P = [], Nn = [], q = new THREE.Matrix4();
    for (const [x, z, k, a] of [[-31, -262, 1, 0.2], [-33.4, -263.5, 0.94, 1], [-37.5, -261, 1.04, 2], [-39.6, -262.2, 0.9, 0.5], [-47, -264, 1, 3]]) {
      for (const g of [new THREE.CylinderGeometry(0.20, 0.42, 1.62, 9, 1), new THREE.SphereGeometry(0.15, 9, 7).translate(0, 0.98, 0)]) {
        const n = g.toNonIndexed(); n.applyMatrix4(q.makeRotationY(a).scale(new THREE.Vector3(k, k, k * 0.8)).setPosition(x, duneH(1, x, z) + 0.8 * k, z));
        P.push(...n.attributes.position.array); Nn.push(...n.attributes.normal.array);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    return add(g, mat(FIG_V, FIG_F));
  })();
  // the way back: the same glass, the void small in it
  const back = new THREE.Vector3(34, 0, 54), ballU = { ...W, uKind: { value: 0 }, uHost: W.uPlanet, uYaw: { value: 0 } };
  const ball = add(new THREE.SphereGeometry(BALL_R, 64, 40), glassMat('varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(position); gl_Position = projectionMatrix * viewMatrix * w; }', ballU));
  scene.add(group);

  // ── state ──
  const hemi = scene.children.find((o) => o.isHemisphereLight), was = { sky: hemi.color.clone(), gnd: hemi.groundColor.clone(), hemi: hemi.intensity, env: scene.environmentIntensity, sun: ext.sun.color.clone(), key: key.color.clone(), rimD: rim.distance, keyD: key.distance };
  const hidden = [], lit = new Set();
  scene.traverse((o) => { if (o.isLight) for (let q = o; q; q = q.parent) lit.add(q); });
  // put a thing away, but never a light nor what carries one: their number is compiled into every lit material
  const put = (o) => { if (lit.has(o)) { if (!o.isLight) for (const c of o.children) put(c); } else if (o.visible && (o.isMesh || o.isPoints || o.children.length)) { o.visible = false; hidden.push(o); } };
  const v3 = () => new THREE.Vector3(), t1 = v3(), t2 = v3(), C = v3(), from = v3(), way = v3(), eye = v3(), spring = v3();
  const m4 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), qFrom = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const WHITE = new THREE.Color(1, 1, 1); let heard = 0, next = 0;
  // a footfall leaves a print: the oldest one goes
  function prints() {
    const f = hero.falls, L = W.uPrint.value, T = W.uTrail.value; T.w = U.uTime.value;
    if (f.n !== heard && S.grounded) { heard = f.n; if (f.v > 0.05) { L[next].set(f.at.x, f.at.z, S.facing, T.w); next = (next + 1) % PRINTS; } }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of L) if (T.w - q.w < PRINT_LIFE) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.y); z1 = Math.max(z1, q.y); }
    T.x = (x0 + x1) / 2; T.y = (z0 + z1) / 2; T.z = x1 < x0 ? 0 : Math.hypot(x1 - x0, z1 - z0) / 2 + 0.5;
  }
  let latch = false, veil = 0, fov0 = 40, arrived = true, lift = 0;
  const lookTo = (dir, out) => { m4.lookAt(t2.set(0, 0, 0), dir, UP); return out.setFromRotationMatrix(m4); };
  const setVeil = (c, k) => FU.uVeil.value.set(c[0], c[1], c[2], k);

  function arrive(n) { // the cut: one world is put away, the other is there
    S.world = n; S.mode = n ? 'world' : 'walk'; S.arrT = 0; S.actT = 0; arrived = false; latch = true;
    S.vel.set(0, 0, 0); S.vy = 0; S.grounded = true; S.climb = false; S.landT = 9; S.crouch = 0; S.jumpQ = false; S.pitch = S.pitchT = 0; S.camInit = false; S.fallT = 0;
    FU.uDrag.value = 0;
    if (n) {
      const h = HOME[n], k = W;
      if (!hidden.length) for (const o of scene.children) if (o !== hero.root && o !== fx.points && o !== group) put(o);
      group.visible = true; figs.visible = n === 1;
      k.uPlanet.value = n; k.uSun.value.copy(h.sun); k.uSunC.value.fromArray(h.sunC); k.uAmb.value.fromArray(h.amb); k.uSand.value.fromArray(h.sand); k.uAir.value = h.air;
      FU.uWorld.value = n; FU.uLift.value.fromArray(h.lift); FU.uGamma.value.fromArray(h.gamma); FU.uGain.value.fromArray(h.gain);
      hemi.color.set(h.sky); hemi.groundColor.set(h.gnd); hemi.intensity = h.hemi; scene.environmentIntensity = h.env;
      ext.sun.color.setRGB(h.sunC[0], h.sunC[1], h.sunC[2]).multiplyScalar(1 / Math.max(...h.sunC)); key.color.copy(ext.sun.color); ext.sun.color.lerp(WHITE, h.white); ext.sun.intensity = h.body; rim.distance = 34; key.distance = 20;
      for (const q of W.uPrint.value) q.w = -1e4; heard = hero.falls.n;
      ext.lineGlow.intensity = ext.haloLight.intensity = ext.flashLight.intensity = 0; U.uFlash.value.w = 0; U.uLampK.value = 0;
      S.pos.set(0, duneH(n, 0, 0), 0); S.facing = S.yaw = S.yawT = 0;
      back.y = duneH(n, back.x, back.z) + BALL_R - 0.5; ball.position.copy(back);
      d.stage(true); d.setPrompt('');
      fx.clear();
    } else {
      restore();
      apex.exit(S.from, S.pos); S.safe.copy(S.pos); S.facing = S.yaw = S.yawT = 0; S.walkT = 20; arrived = true;
      d.stage(false); fx.clear();
    }
    hero.root.position.copy(S.pos); hero.root.rotation.y = S.facing;
  }
  function restore() {
    for (const o of hidden) o.visible = true; hidden.length = 0;
    group.visible = false; FU.uWorld.value = 0; S.world = 0;
    hemi.color.copy(was.sky); hemi.groundColor.copy(was.gnd); hemi.intensity = was.hemi; scene.environmentIntensity = was.env; ext.sun.color.copy(was.sun); key.color.copy(was.key); rim.distance = was.rimD; key.distance = was.keyD;
  }

  // on foot, at a glass: near enough, and it takes you
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  function near() {
    if (S.world) return flat(S.pos, back) < 9 ? 3 : 0;
    return apex.near(S.pos, 7);
  }
  function touch() {
    const n = S.world ? 3 : apex.near(S.pos, 6);
    if (!n) { latch = false; return false; }
    if (S.world) C.copy(back); else apex.ball(n, C);
    const dist = flat(S.pos, C);
    if (dist > 4.4) latch = false;
    if (latch || dist > 2.7 || !S.grounded || (S.world && S.arrT < ARRIVE)) return false;
    S.mode = 'transit'; S.actT = 0; S.to = S.world ? 0 : n; if (!S.world) S.from = n;
    way.subVectors(C, S.pos).setY(0); if (way.lengthSq() < 0.05) way.copy(d.fwd(S.facing)); way.normalize();
    from.copy(camera.position); qFrom.copy(camera.quaternion); fov0 = camera.fov;
    d.stage(true); d.setPrompt(''); sfx.sweep();
    return true;
  }
  // the glass closes round the camera: it follows the body in, and the picture that hung upside down is all there is
  function transit(dt) {
    S.actT += dt; const t = S.actT, dist = flat(S.pos, C), sp = Math.min(1.5, dist * 2);
    S.pos.addScaledVector(way, sp * dt); S.pos.y = d.groundAt(t1.copy(S.pos).setY(S.pos.y + 0.8)) ?? S.pos.y; S.vel.copy(way).multiplyScalar(sp);
    const yaw = Math.atan2(-way.x, -way.z);
    S.facing = lerpAngle(S.facing, yaw, damp(6, dt)); S.yaw = S.yawT = yaw;
    hero.root.position.copy(S.pos); hero.root.rotation.y = S.facing; hero.animate(sp / HERO_K, dt, S.t, { ground: d.footGround });
    const e = sm(0, 1.45, t);
    eye.copy(C).addScaledVector(way, -2.35 + 0.5 * sm(1.2, 2.3, t)).setY(C.y - 0.35);
    camera.position.lerpVectors(from, eye, e);
    lookTo(t1.copy(way).setY(0.07), q1); camera.quaternion.slerpQuaternions(qFrom, q1, sm(0, 1.1, t));
    camera.fov = lerp(fov0, 34, e); camera.updateProjectionMatrix();
    const u = S.world ? ballU.uYaw : apex.yawU(S.from); u.value = lerpAngle(u.value, yaw, damp(5, dt));
    if (S.world) FU.uWorld.value = S.world; else FU.uDrag.value = 0.5 * sm(0.2, 1.5, t);
    setVeil(S.to ? HOME[S.to].veil : VEIL0, veil = Math.pow(sm(1.5, 2.2, t), 1.5));
    if (t >= 2.22) { arrive(S.to); sfx.exhale(); }
  }

  // the camera on a planet: far back, low, a long lens, the horizon low in the frame. It arrives wide and comes in slowly
  let near1 = 1, nearV = 0, liftV = 0;
  const blocked = () => { let need = 0; for (let i = 0; i < 14; i++) { const u = i / 20, y = duneH(S.world, lerp(camera.position.x, spring.x, u), lerp(camera.position.z, spring.z, u)) + lerp(1.05, 0.30, Math.min(u * 4, 1)); need = Math.max(need, (y - lerp(camera.position.y, spring.y, u)) / (1 - u)); } return Math.min(need, 7); }; // the last stretch does not count: a crest right behind you may hide your boots, not throw the camera
  function look(dt) {
    const h = HOME[S.world], a = 1 - sm(2.4, 8.5, S.arrT), cut = !S.camInit;
    t1.copy(S.pos).setY(S.pos.y + 1.25);
    if (cut) { spring.copy(t1); S.camInit = true; } else spring.lerp(t1, damp(4.5, dt));
    const cp = Math.cos(S.pitch), sinp = Math.sin(S.pitch), r = d.right(S.yaw);
    way.set(-Math.sin(S.yaw) * cp, sinp, -Math.cos(S.yaw) * cp);
    // the ground may not come between. With a crest behind you the camera comes closer before it climbs: the horizon stays low
    let q = 1, need = 0;
    for (let k = 0; k < 7; k++) { camera.position.copy(spring).addScaledVector(way, -h.back * q).addScaledVector(r, 0.9); need = blocked(); if (need < 1.6) break; q *= 0.86; }
    if (cut) { near1 = q; nearV = 0; } else { const w = q < near1 ? 4.5 : 1.6; nearV += (w * w * (q - near1) - 2 * w * nearV) * dt; near1 += nearV * dt; }
    const dist = h.back * near1; camera.position.copy(spring).addScaledVector(way, -dist).addScaledVector(r, 0.9); need = blocked();
    if (cut) { lift = need; liftV = 0; } else { const w = need > lift ? 9 : 3; liftV += (w * w * (need - lift) - 2 * w * liftV) * dt; lift += liftV * dt; }
    camera.position.y += lift; camera.position.y = Math.max(camera.position.y, duneH(S.world, camera.position.x, camera.position.z) + 0.6);
    const e = Math.asin(clamp((spring.y - camera.position.y) / dist, -1, 1));
    let p = Math.max(e + h.tilt, Math.min(S.pitch + h.tilt * 0.4, e + 0.17)), yaw = S.yaw, fov = 36;
    if (a > 0) { // the frame you arrive on: it stands where it was set up, leaning in a little, and then comes down to you
      t1.set(h.side0, duneH(S.world, 0, 0) + h.eye0, h.far * (1 - 0.05 * sm(0, 5, S.arrT))); camera.position.lerp(t1, a);
      camera.position.y = Math.max(camera.position.y, duneH(S.world, camera.position.x, camera.position.z) + 0.75);
      p = lerp(p, h.pitch0, a); yaw = lerpAngle(yaw, 0, a); fov = lerp(fov, h.fov0, a);
    }
    lookTo(t1.set(-Math.sin(yaw) * Math.cos(p), Math.sin(p), -Math.cos(yaw) * Math.cos(p)), camera.quaternion);
    camera.fov = fov; camera.updateProjectionMatrix();
  }

  function light() { // the one light, and its shadow of you
    const h = HOME[S.world]; ext.sun.target.position.copy(S.pos); ext.sun.position.copy(S.pos).addScaledVector(h.sun, 60); ext.sun.target.updateMatrixWorld(); ext.sun.updateMatrixWorld();
    ext.sun.shadow.updateMatrices(ext.sun); // this frame's, not the last one's: the shadow stays at the feet
    if (ext.sun.shadow.map) { U.uShadow.value = ext.sun.shadow.map.depthTexture; U.uShadowM.value.copy(ext.sun.shadow.matrix); U.uShadowOn.value = 1; }
    // the glass you came by lights whoever is near it, cold; and the planet's own light draws the edge of the body, whatever it wears
    rim.intensity = 28; rim.position.copy(back).setY(back.y + 1.2); rim.target.position.copy(S.pos).setY(S.pos.y + 1); rim.target.updateMatrixWorld();
    key.intensity = h.edge * sm(8, 60, flat(S.pos, back)); key.position.copy(S.pos).addScaledVector(h.sun, 6).setY(S.pos.y + 4.2); key.target.position.copy(S.pos).setY(S.pos.y + 1.2); key.target.updateMatrixWorld();
    W.uFoot.value.copy(camera.position);
    W.uWalk.value.set(1 + 1.7 * (1 - Math.exp(-Math.max(-S.pos.z, 0) / 750)), S.pos.x * 0.00006, 0, 0);
    if (S.mode === 'world') ballU.uYaw.value = Math.atan2(-(back.x - camera.position.x), -(back.z - camera.position.z));
    ext.sun.intensity = h.body * lerp(0.45, 1, sm(8, 60, flat(S.pos, back)));
  }
  const LINES = { 1: 'It has been open all along', 2: 'No distance on record' };
  group.visible = false;
  return {
    group, HOME, back, near, touch, W,
    dust: (c) => (S.world ? HOME[S.world].dust : c),
    height: (x, z) => duneH(S.world, x, z),
    // everything goes up to the GPU behind the boot card
    warm() {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }); group.visible = true;
      // and with it whatever waits in a pool, hidden or out of the picture (the craters, the shock front, the shard): their first time is here, not in play
      const pool = []; scene.traverse((o) => { if (o.geometry && (!o.visible || o.frustumCulled)) { pool.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; } });
      renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null); group.visible = false; rt.dispose();
      for (const [o, v, c] of pool) { o.visible = v; o.frustumCulled = c; }
    },
    frame(dt) {
      if (S.mode === 'transit') transit(dt);
      else if (S.mode === 'world') {
        S.arrT += dt; if (S.arrT < ARRIVE) S.jumpQ = false;
        d.walkOut(dt);
        if (!arrived && S.arrT > ARRIVE) { arrived = true; d.stage(false); d.tx(LINES[S.world], 5); }
        look(dt); prints();
        touch();
      }
    },
    after(dt) { // both sides: the flood drains; on a planet, its light
      if (S.mode !== 'transit' && veil > 0) { veil = Math.max(0, veil - dt / 0.9); FU.uVeil.value.w = veil * veil; }
      if (S.world) light();
    },
    go(n) { S.from = n || S.from || 1; arrive(n); veil = 0; FU.uVeil.value.w = 0; },
    reset() { if (S.world || hidden.length) restore(); S.world = 0; veil = 0; FU.uVeil.value.w = 0; latch = false; },
  };
}
