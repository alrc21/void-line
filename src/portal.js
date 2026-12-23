// The opening. A black throat cut in the stone; at the far end, one thin horizontal line of light. Nothing in it is lit
// except by light that does not keep still: beads on rings, seen the way a long exposure sees them — a white core
// dragged sideways, the red end of it on one side and the blue on the other. Every few seconds the line at the end
// flares and a front of it runs up the throat and out: it shoves whatever is walking in. Close to a body the rings
// leave the walls and wind themselves round it (the halo).
import * as THREE from 'three';
import { NOISE, SKY, FOG } from './glsl.js';

export const PULSE = { period: 4.4, run: 1.15 };

// one bead of light: x runs along the drag (-1..1), y across. Shared by the rings, the halo, the shots and the doors.
export const BEAD_GLSL = /* glsl */ `
vec3 bead(vec2 q, float sharp){
  float w = exp(-q.y * q.y * sharp);
  float core = exp(-q.x * q.x * 26.), a = q.x + q.y * .16;
  vec3 c = mix(vec3(1., .50, .22), vec3(.62, .80, 1.), smoothstep(.45, -.45, q.y)) * core * 1.5 + core * core * w * 1.1;
  c += vec3(.10, .34, 1.) * exp(-pow((a - .34) * 3.6, 2.)) * 1.25;
  c += vec3(1., .40, .07) * exp(-pow((a + .30) * 4.2, 2.)) * 1.05;
  c += vec3(.95, .10, .03) * exp(-pow((a + .60) * 4., 2.)) * .62;
  return c * w;
}`;

const BEAD_VERT = (collapse) => /* glsl */ `
${NOISE}${collapse}
uniform float uTime, uFront, uPulse, uGrip, uDeep, uK, uYaw, uPxW, uDie, uFray, uClose; uniform vec4 uBody; uniform vec3 uHead; uniform vec3 uCamPos;
attribute vec4 aB;      // ring depth 0..1 (or row 0..1), angle, seed, kind (0 throat, 1 mouth, 2 halo)
varying vec2 vQ; varying float vI, vD, vB, vH;
const float C0 = 244.659, L = 74., H = 16., W = 8.;
vec3 sec(float d, float lat, float h){ float s = C0 - d; return vec3((s + lat) * .70710678, 88. + h, (s - lat) * .70710678); }
// the triangular section in polar form about its centroid, its corners eased, turning into a circle as it goes in
float triR(float a, float hh, float ww){
  vec2 dir = vec2(cos(a), sin(a)); float cy = hh * .36, r = 1e4;
  if (dir.y < 0.) r = min(r, -cy / dir.y);
  vec2 n = normalize(vec2(hh, ww)); float k = dot(n, vec2(abs(dir.x), dir.y)); if (k > 0.) r = min(r, dot(n, vec2(0., hh - cy)) / k);
  return min(r, hh * .56);
}
void main(){
  vec3 C, T; float len, wid, I = 1.;
  float seed = aB.z, spin; vD = 1.; vB = step(2.5, aB.w); vH = (hash11(aB.x * 173.) - .5) * 1.1;
  if (aB.w < .5) {                                                       // ── the throat
    float d = 2. + aB.x * 70.; float s = 1. - .6 * clamp(d / L, 0., 1.);
    float id = floor(aB.x * 39. + .5);
    spin = (hash11(id * 7.1) - .5) * (.35 + 1.9 * uDeep) * uTime + hash11(id) * 6.28;
    float a = aB.y + spin;
    float r = mix(triR(a, H * s, W * s), H * s * .33, smoothstep(.25, .8, aB.x)) - .35;
    float lat = cos(a) * r, h = H * s * .36 + sin(a) * r;
    float a2 = a + .02, r2 = mix(triR(a2, H * s, W * s), H * s * .33, smoothstep(.25, .8, aB.x)) - .35;
    C = sec(d, lat, max(h, .06)); T = normalize(sec(d, cos(a2) * r2, max(H * s * .36 + sin(a2) * r2, .06)) - C + 1e-5);
    float fr = exp(-pow((d - uFront) / 4.2, 2.)) * uPulse, wake = smoothstep(uFront - 1., uFront + 22., d) * smoothstep(uFront + 46., uFront + 10., d) * uPulse;
    float idle = pow(vnoise(vec3(id * 3.1, a * 1.3, uTime * .5)), 5.) * 2.2;
    float alive = step(.34 - .3 * uDeep, hash13(vec3(id, floor(aB.y * 9.), floor(uTime * 1.6 + seed * 3.))));
    I = (.10 + idle * .8 + fr * 7. + wake * 1.6 + uDeep * .6) * alive * (.35 + .9 * seed);
    float drag = step(.80, seed);
    len = (.075 + .05 * seed + (fr * 1.6 + wake * .5 + uDeep * .8) * (.15 + drag) + drag * .22) * (.6 + s); wid = .034 + .022 * seed;
  } else if (aB.w < 1.5) {                                               // ── the mouth: the edge is not drawn, it is counted
    float side = aB.x < .5 ? -1. : 1., v = fract(aB.x * 2.);
    float h = v * H, lat = side * W * (1. - v);
    C = sec(.6187 * h - .22, lat, h); T = normalize(sec(.6187 * (h + .1) - .22, side * W * (1. - v - .1 / H), h + .1) - C);
    float n = vnoise(vec3(v * 9. + side * 4., uTime * .7, 2.)), hot = uPulse * exp(-pow(uFront / 7., 2.));
    I = (.16 + 1.5 * pow(n, 3.) + 5. * hot) * step(.12, hash11(floor(aB.y) + side)) * 1.2;
    len = .07 + .07 * seed + (pow(n, 4.) * .9 + hot) * step(.7, seed); wid = .042;
  } else {                                                               // ── the halo: rows of it, wound round a body
    float row = aB.x, hh = row * 2.75 - .05, band = step(2.5, aB.w);
    float body = mix(.42, .175, smoothstep(1.60, 1.76, hh)) + .10 * smoothstep(.5, .0, hh) - .07 * smoothstep(2.02, 2.17, hh);
    float g = clamp(uGrip * 1.7 - hash11(row * 91.) * .7, 0., 1.); g = g * g * (3. - 2. * g);
    float slip = vnoise(vec3(row * 14., uTime * .9, 1.)) - .5;
    float r = body + .035 + (1. - band) * .02 * slip + (1. - g) * 2.6 + .008 * sin(uTime * 3. + row * 40.);
    spin = uTime * (.5 + 1.5 * uGrip) * (.7 + .6 * hash11(row * 37.));
    float a = aB.y + spin + row * 2.;
    vec3 rt = vec3(cos(uYaw), 0., -sin(uYaw)), fw = vec3(-sin(uYaw), 0., -cos(uYaw));
    float tilt = .022 * sin(a - .6) * (.6 + band);
    // about the head it follows the head (hh 1.93 is the height of the eyes)
    C = mix(uBody.xyz + vec3(0., hh, 0.), uHead + vec3(0., hh - 1.93, 0.), smoothstep(1.35, 1.7, hh)) + fw * .02 + rt * cos(a) * r + fw * sin(a) * r * 1.12 + vec3(0., tilt, 0.);
    T = normalize(-rt * sin(a) + fw * cos(a) * 1.12);
    if (band > .5) {                                                     // the one that burns: across the eyes, its spectrum stood on end
      I = g * (.42 + .22 * vnoise(vec3(a * 3., uTime * 5., 2.))) * (.93 + .07 * sin(uTime * 31.));
      len = 6.2832 * r / 72.; wid = .040;
    } else {
      // the exposure slips behind the head: there a few of them are long, and lie along the way it came
      float tail = smoothstep(.35, 1., -sin(a)), streak = step(.80, seed) * tail;
      float rowOn = pow(vnoise(vec3(row * 31., uTime * 1.1, 4.)), 2.);
      vD = streak;
      I = g * mix((.05 + 1.5 * rowOn) * step(.10, seed) * (.5 + .8 * fract(seed * 7.)), .05 + 1.25 * pow(vnoise(vec3(row * 38., uTime * 1.7, 9.)), 3.), streak);
      T = normalize(mix(T, fw, streak));
      float n = fract(seed * 13.7);
      len = mix(.0072, .05 + .13 * n, streak); wid = mix(.0052, .0085 + .004 * n, streak);
      C -= fw * streak * (.02 + .20 * n * (1. + smoothstep(1.75, 1.5, hh)));
    }
  }
  float obj = aB.w > 1.5 ? 1. : 0.;
  if (obj < .5) I *= 1. - uClose;                                  // at the end the walls give all they have to the head
  vec4 w = obj > .5 ? vec4(C, 1.) : modelMatrix * vec4(C, 1.);
  if (uHole.w > 0. && obj < .5) { vec3 n = vec3(0.); float heat; pull(w.xyz, n, w.xyz, vec3(.5), heat); }
  vec3 V = normalize(uCamPos - w.xyz); float dist = distance(uCamPos, w.xyz);
  float px = dist * uPxW;                                                // metres to a pixel out there
  float w0 = wid * len; wid = max(wid, px * .85); len = max(len, px * 1.6);
  if (obj > .5) I *= w0 / (wid * len);                                  // far off, the same light over more film: dimmer
  vec3 side = normalize(cross(T, V) + 1e-5);
  // what is dragged is dragged on the film, sideways: the tail leans to the picture's horizontal
  w.xyz += T * position.x * len + side * position.y * wid;
  vQ = position.xy; vI = I * uK * uDie;
  gl_Position = projectionMatrix * viewMatrix * w;
  if (vI < .004) gl_Position = vec4(0., 0., 2., 1.);
}`;
const BEAD_FRAG = /* glsl */ `
${BEAD_GLSL}
varying vec2 vQ; varying float vI, vD, vB, vH;
void main(){
  vec3 c; float x = vQ.x, y = vQ.y;
  if (vB > .5) {                       // red, blue, white, amber, red: counted at the edges, one line in the middle
    float even = exp(-x * x * 2.) * .8, dot1 = exp(-x * x * 9.);
    c = vec3(1., .10, .04) * (exp(-pow((y - .70) * 6., 2.)) + exp(-pow((y + .74) * 6., 2.))) * dot1 * 1.25;
    c += vec3(.06, .26, .95) * exp(-pow((y - .34) * 5., 2.)) * even * 1.5;
    c += vec3(1., .97, .95) * exp(-pow((y - .06) * 8.5, 2.)) * (even * .35 + dot1 * 1.0);
    c += vec3(1., .42, .05) * exp(-pow((y + .34) * 4.6, 2.)) * (even * .8 + dot1 * .5) * 1.1;
  } else {
    float r2 = dot(vQ, vQ), k = exp(-r2 * 5.);        // a dot: warm above, cold below, hardly white
    vec3 d = mix(vec3(.10, .38, 1.), vec3(1., .30, .05), smoothstep(-.35, .35, y + vH)) * k * 1.5 + vec3(1., .9, .8) * exp(-r2 * 26.) * .3;
    c = mix(d, bead(vQ, 4.2), vD);
  }
  gl_FragColor = vec4(c * vI * 1.5, 1.);
}`;

const WALL_VERT = (collapse) => /* glsl */ `
${collapse}
attribute vec3 aG; varying vec3 vG; varying vec3 vW;
void main(){ vG = aG; vec4 w = modelMatrix * vec4(position, 1.);
  if (uHole.w > 0.) { vec3 n = vec3(0.); float heat; pull(w.xyz, n, w.xyz, vec3(.5), heat); }
  vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const WALL_FRAG = /* glsl */ `
${NOISE}${SKY}${FOG}
uniform float uTime, uDie, uFront, uPulse, uDeep, uLineK, uClose; uniform vec4 uBody; uniform float uGrip;
varying vec3 vG; varying vec3 vW;
void main(){
  float u = vG.x, v = vG.y, kind = vG.z, d = v * 74.;         // u across the surface, v into the depth; 0 wall 1 floor 3 end 4 rib
  vec3 V = normalize(uCamPos - vW);
  vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(N, V) < 0.) N = -N;
  vec3 col;
  if (kind > 2.5 && kind < 3.5) {
    // the end: dark, and the line. u: -1..1 across, v: height over its own middle (m)
    float y = vG.y, fl = .85 + .15 * sin(uTime * 23.) * sin(uTime * 7.3), open = .035 + uLineK * .05 + uPulse * smoothstep(60., 78., uFront) * .22;
    float l = exp(-pow(y / open, 2.)) , g = exp(-abs(y) / (.35 + 1.4 * uLineK));
    float ends = smoothstep(1., .72, abs(u));
    col = (vec3(1., .96, .9) * 9. * l + vec3(1., .33, .08) * g * .34 * smoothstep(-.3, .3, y) + vec3(.10, .32, 1.) * g * .34 * smoothstep(.3, -.3, y)) * ends * fl * (.7 + uLineK);
  } else {
    float n = vnoise(vW * 1.7), n2 = vnoise(vW * 7.);
    N = normalize(N + (vec3(vnoise(vW * 3.1 + 3.), vnoise(vW * 3.1 + 7.), vnoise(vW * 3.1 + 11.)) - .5) * (kind > .5 && kind < 1.5 ? .10 : .5));
    float wet = kind > .5 && kind < 1.5 ? .5 + .5 * smoothstep(.4, .6, vnoise(vW * .55)) : .16 + .25 * smoothstep(.5, .7, n);
    vec3 alb = vec3(.040, .037, .034) * (.5 + n) * (.75 + .5 * n2);
    // the front of light: which side of the drag you are on decides its colour
    float ahead = d - uFront;
    float fr = exp(-pow(ahead / 5., 2.)) * uPulse, wake = smoothstep(-2., 6., ahead) * exp(-max(ahead, 0.) / 26.) * uPulse;
    float by = .12 + .88 * smoothstep(1.5, 13., distance(uCamPos, vW)); fr *= by; wake *= by;   // it passes the eye without blinding it
    vec3 warm = vec3(1., .36, .09), cold = vec3(.10, .33, 1.);
    vec3 fc = mix(cold, warm, smoothstep(-5., 5., ahead + 6. * (vnoise(vec3(d * .3, u * 5., uTime)) - .5)));
    float graze = pow(1. - max(dot(N, V), 0.), 3.);
    float beads = pow(vnoise(vec3(u * 90., d * .55, floor(uTime * 9.))), 6.) * 5.;       // the rings, broken up in the wet
    col = alb * (fc * (fr * 26. + wake * 5.) * (1. - .8 * uClose) + mix(cold, warm, .5 + .5 * sin(d * .4 + uTime)) * uDeep * 1.3 * (1. - .85 * uClose));
    col += fc * wet * (graze + .06) * (fr * 5. + wake * 1.2) * (.35 + beads) * (1. - .8 * uClose);
    col += mix(cold, warm, step(.5, vnoise(vec3(u * 40., d, 3.)))) * wet * graze * beads * (.02 + uDeep * .22) * (1. - .8 * uClose);
    // the line at the end lies along the floor toward you
    float axis = exp(-pow((u - .5) * (5. - 2. * v), 2.));
    col += vec3(1., .86, .70) * wet * axis * (kind > .5 && kind < 1.5 ? 1. : .2) * (.10 + .9 * uLineK) * pow(v, 1.4) * (.3 + 1.4 * vnoise(vec3(vW.xz * 2.3, 1.)));
    // the halo lights what is near
    vec3 tb = uBody.xyz + vec3(0., 1.6, 0.) - vW; float db = dot(tb, tb);
    col += (alb * 30. + wet * graze * .6) * mix(cold, warm, .5 + .5 * sin(atan(tb.z, tb.x) + uTime * 3.)) * uGrip * .5 * (1. - .9 * uClose) / (1. + db * .35) * max(dot(N, normalize(tb)), .15);
    // daylight, such as it is, reaches a few metres in
    col += alb * hazeBase(normalize(vec3(.7, .15, .7))) * 5. * exp(-d / 9.);
    if (kind > 3.5) col *= 1.15; 
  }
  gl_FragColor = vec4(applyFog(col * uDie, vW) * (1. - .86 * uClose), 1.);
}`;

export function makePortal(U, GATE, COLLAPSE_GLSL, scene) {
  const { y, H, W, L, c0, sMin, slope } = GATE;
  const at = (d, lat, h) => { const s = c0 - d; return [(s + lat) * Math.SQRT1_2, y + h, (s - lat) * Math.SQRT1_2]; };
  const sec = (d) => 1 - (1 - sMin) * Math.min(Math.max(d / L, 0), 1);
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
        return [at(d, lat0 * s, h0 * s), [u, d / L, kind]];
      };
      const [a, ga] = pt(i, j), [b, gb] = pt(i + 1, j), [c, gc] = pt(i + 1, j + 1), [d, gd] = pt(i, j + 1);
      quad(a, d, c, b, ga, gd, gc, gb);
    }
  }
  // ribs: twelve triangular frames, none quite square to the next
  for (let i = 0; i < 12; i++) {
    const d0 = 13.5 + i * 5.1, dp = 0.55 + ((i * 37) % 7) * 0.08, inn = 0.5 + ((i * 53) % 5) * 0.09, cant = (((i * 29) % 11) / 11 - 0.5) * 0.5;
    for (let e = 1; e < 3; e++) {
      const p0 = corners[e], p1 = corners[(e + 1) % 3];
      const v = (p, d, k) => { const s = sec(d), q = 1 - (k * inn) / (4.6 * s); return at(d + cant * (p[1] / H), p[0] * s * q, p[1] * s * q); };
      const g = [0.5, d0 / L, 4];
      quad(v(p0, d0, 1), v(p1, d0, 1), v(p1, d0 + dp, 1), v(p0, d0 + dp, 1), g, g, g, g); // the face that looks in
      quad(v(p0, d0, 0), v(p1, d0, 0), v(p1, d0, 1), v(p0, d0, 1), g, g, g, g);           // the one that looks at you
      quad(v(p0, d0 + dp, 1), v(p1, d0 + dp, 1), v(p1, d0 + dp, 0), v(p0, d0 + dp, 0), g, g, g, g);
    }
  }
  // the end: a dark wall and the line across it, at the height of the eyes
  { const s = sec(L), w = W * s * 1.02, m = 1.95, h = H * s;
    const c = [[-w, 0], [w, 0], [w, h], [-w, h]].map(([a, b]) => [at(L - 0.05, a, b), [a / w * 1.35, b - m, 3]]);
    quad(c[0][0], c[1][0], c[2][0], c[3][0], c[0][1], c[1][1], c[2][1], c[3][1]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aG', new THREE.Float32BufferAttribute(G, 3));
  const u = { uFront: { value: 999 }, uPulse: { value: 0 }, uGrip: { value: 0 }, uDeep: { value: 0 }, uLineK: { value: 0 }, uK: { value: 1 }, uYaw: { value: 0 }, uPxW: { value: 0.001 }, uDie: { value: 1 }, uFray: { value: 0 }, uClose: { value: 0 }, uHead: { value: new THREE.Vector3(0, -9999, 0) }, uBody: { value: new THREE.Vector4(0, -9999, 0, 0) } };
  const walls = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, ...u }, vertexShader: WALL_VERT(COLLAPSE_GLSL), fragmentShader: WALL_FRAG, side: THREE.DoubleSide }));
  walls.frustumCulled = false;

  // the beads
  const B = [];
  let sd = 3; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const RINGS = 40, PER = 132;
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < PER; j++) B.push(i / (RINGS - 1), (j / PER) * Math.PI * 2, rnd(), 0);
  for (let i = 0; i < 240; i++) B.push(((i % 120) + rnd() * 0.2) / 240 + (i < 120 ? 0 : 0.5), i, rnd(), 1);
  const beadGeo = (arr) => {
    const q = new THREE.InstancedBufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    q.setIndex([0, 1, 2, 0, 2, 3]);
    q.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(arr), 4));
    q.instanceCount = arr.length / 4;
    return q;
  };
  const beadMat = () => new THREE.ShaderMaterial({ uniforms: { ...U, ...u }, vertexShader: BEAD_VERT(COLLAPSE_GLSL), fragmentShader: BEAD_FRAG, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });
  const beads = new THREE.Mesh(beadGeo(B), beadMat());
  beads.frustumCulled = false; beads.renderOrder = 4;
  walls.add(beads);
  const HB = [];
  // sparse down the body, close together about the head; and the band: 72 of them, across the eyes (1.93 m)
  const rows = [...Array.from({ length: 13 }, (_, i) => 0.08 + i * 0.118), ...Array.from({ length: 21 }, (_, i) => 1.62 + i * 0.0265)];
  for (const h of rows) if (Math.abs(h - 1.93) > 0.035) for (let j = 0; j < 58; j++) HB.push((h + 0.05) / 2.75, (j / 58) * Math.PI * 2, rnd(), 2);
  for (let j = 0; j < 72; j++) HB.push((1.93 + 0.05) / 2.75, (j / 72) * Math.PI * 2, rnd(), 3);
  const halo = new THREE.Mesh(beadGeo(HB), beads.material);
  halo.frustumCulled = false; halo.renderOrder = 4;
  scene.add(halo);

  let calm = 0, clock = 0;
  return {
    mesh: walls, halo, u, beat: 0,       // beat > 0: the fronts come this many seconds apart (the last of the way in)
    breathe() { clock = 0; },            // a front starts now
    calm(sec_) { calm = sec_; },        // it holds its breath after it has let you out
    // → the front's depth in metres (999 = none running) and its strength
    update(t, dt, camera, bufH) {
      calm = Math.max(0, calm - dt);
      clock = (clock + dt * (this.beat ? PULSE.period / this.beat : 1)) % PULSE.period;
      const ph = clock / PULSE.run / (this.beat ? 2.4 : 1);
      const on = ph < 1.35 && calm <= 0;
      u.uFront.value = on ? L * (1 - ph) + 6 * (1 - ph) : 999;
      u.uPulse.value = on ? Math.min(1, ph * 8) * (1 - THREE.MathUtils.smoothstep(ph, 1, 1.35)) : 0;
      u.uPxW.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / bufH;
      halo.visible = u.uGrip.value > 0.001;
    },
  };
}
