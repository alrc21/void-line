import * as THREE from 'three';
import { makeHumanoid } from './avatar.js';

// The interior renders a tiny G-buffer (light, red, white) and a full-screen pass
// redraws it as a ballpoint drawing: paper, blue hatching, red figures.

const NL = 7;
const LIGHTS = { uLights: { value: Array.from({ length: NL }, () => new THREE.Vector4(0, -999, 0, 1)) }, uLightI: { value: new Array(NL).fill(0) } };

const INK_VERT = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying vec3 vL; varying vec3 vLN;
void main(){ vL = position; vLN = normal; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const INK_FRAG = /* glsl */ `
uniform vec4 uLights[${NL}]; uniform float uLightI[${NL}];
uniform float uRed; uniform float uWhite; uniform float uAmb; uniform float uHard; uniform float uLines; uniform vec2 uFadeY;
varying vec3 vW; varying vec3 vN; varying vec3 vL; varying vec3 vLN;
// the lines she drew inside the folded body (Curled model space, 1.2 tall, its back toward -z):
// the spine down the middle of the back and the inner edges of the two shoulder blades. Out in alpha.
float bodyLines(){
  float back = smoothstep(-.05, -.3, normalize(vLN).z);
  float sp = vL.x + sin(vL.y * 31.) * .005;
  float spine = (1. - smoothstep(.5, 1.6, abs(sp) / fwidth(sp))) * smoothstep(.34, .42, vL.y) * smoothstep(.99, .93, vL.y);
  float s = clamp((vL.y - .74) / .16, 0., 1.);
  float sb = abs(vL.x) - mix(.12, .075, s) - .014 * sin(s * 3.1416);
  float blade = (1. - smoothstep(.5, 1.6, abs(sb) / fwidth(sb))) * smoothstep(.73, .77, vL.y) * smoothstep(.92, .87, vL.y);
  return max(spine, blade) * back;
}
void main(){
  vec3 N = normalize(vN);
  float lit = uAmb;
  for (int i = 0; i < ${NL}; i++){
    vec3 d = uLights[i].xyz - vW; float dist = length(d);
    float att = pow(clamp(1. - dist / uLights[i].w, 0., 1.), 1.7);
    float nl = dot(N, d / max(dist, 1e-3));
    lit += att * mix(.3 + .7 * max(nl, 0.), smoothstep(-.15, .5, nl), uHard) * uLightI[i]; // hard: lit or not, no wrap
  }
  float red = uRed, white = uWhite;
  if (uFadeY.y > uFadeY.x){ float f = smoothstep(uFadeY.x, uFadeY.y, vL.y); red *= 1. - f; white *= 1. - f; lit = mix(lit, uWhite > .5 ? .12 : 1., f); }
  gl_FragColor = vec4(clamp(lit, 0., 1.), red, white, uHard > 0. ? .5 + .5 * (uLines > 0. ? bodyLines() : 0.) : 0.);
}`;

export function inkMaterial({ red = 0, white = 0, amb = 0.04, hard = 0, lines = 0, fade = [0, 0], side = THREE.FrontSide } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...LIGHTS, uRed: { value: red }, uWhite: { value: white }, uAmb: { value: amb }, uHard: { value: hard }, uLines: { value: lines }, uFadeY: { value: new THREE.Vector2(...fade) } },
    vertexShader: INK_VERT, fragmentShader: INK_FRAG, side,
  });
}

const HATCH = /* glsl */ `
precision highp float;
#define CREASE .0045
uniform sampler2D tInk; uniform sampler2D tDepth;
uniform float uDark; uniform vec2 uRes; uniform float uDpr, uBoil, uNear, uFar, uReveal, uFlood;
uniform vec2 uFocus, uPan;
uniform vec3 cPaper, cBlue, cDeep, cRed, cRedDeep;
varying vec2 vUv;
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }

// One family of ballpoint strokes. p in css px, u runs along the stroke.
float strokes(vec2 uv, float spacing, float tone, float seed){
  float u = uv.x, v = uv.y;
  float k = floor(v / spacing);
  float wob = (n21(vec2(u * .006 + seed, k * 1.7 + uBoil * .21)) - .5) * spacing * .6;
  float fv = v - (k + .5) * spacing - wob;
  float off = h21(vec2(k, seed + 1.)) * 300.;
  float segLen = mix(45., 240., h21(vec2(k, seed)));
  float s = floor((u + off) / segLen);
  float fu = fract((u + off) / segLen);
  float rnd = h21(vec2(k * 1.31 + s, seed + floor(uBoil) * .013));
  float present = step(rnd, tone * 1.25 - .05) * step(h21(vec2(s + seed, k)), uReveal * 1.02);
  float taper = smoothstep(0., .1, fu) * smoothstep(1., .8, fu);
  float w = mix(.3, .95, tone) * (.7 + .6 * h21(vec2(k, s + seed)));
  float a = 1. - smoothstep(w, w + .85, abs(fv));
  return a * present * taper * (.55 + .45 * n21(vec2(u * .03, k * 3.)));
}
vec2 rot(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, -s * p.x + c * p.y); }
float lin(float d){ return uNear * uFar / (uFar - d * (uFar - uNear)); }

void main(){
  vec2 px = gl_FragCoord.xy / uDpr;
  vec2 pp = px - uPan;
  vec4 ink = texture2D(tInk, vUv);
  float L = ink.r, red = ink.g, white = ink.b;
  float T = clamp(1. - L, 0., 1.);
  vec2 q = vUv - .5; q.x *= uRes.x / uRes.y;
  T = clamp(T + smoothstep(.25, .9, length(q)) * .45, 0., 1.);

  vec3 col = cPaper * (.955 + .045 * n21(px * .9)) * (.985 + .015 * n21(px * .02));

  // edges (depth + mask) → ink contour
  vec2 e = uDpr / uRes;
  float d0 = texture2D(tDepth, vUv).r;
  float z0 = lin(d0);
  float zx = lin(texture2D(tDepth, vUv + vec2(e.x, 0.)).r), zy = lin(texture2D(tDepth, vUv + vec2(0., e.y)).r);
  float zx2 = lin(texture2D(tDepth, vUv - vec2(e.x, 0.)).r), zy2 = lin(texture2D(tDepth, vUv - vec2(0., e.y)).r);
  float dz = abs(zx + zx2 - 2. * z0) + abs(zy + zy2 - 2. * z0);
  float dmax = max(max(texture2D(tDepth, vUv + vec2(e.x, 0.)).r, texture2D(tDepth, vUv - vec2(e.x, 0.)).r), max(texture2D(tDepth, vUv + vec2(0., e.y)).r, texture2D(tDepth, vUv - vec2(0., e.y)).r));
  float edge = smoothstep(.04, .12, dz / z0) * step(max(d0, dmax), .9999) * smoothstep(90., 30., z0);
  vec4 ix = texture2D(tInk, vUv + vec2(e.x, 0.)), iy = texture2D(tInk, vUv + vec2(0., e.y));
  float rx = ix.g, ry = iy.g, wx = ix.b, wy = iy.b;
  edge = max(edge, smoothstep(.2, .6, abs(rx - red) + abs(ry - red) + abs(wx - white) + abs(wy - white))); // red and white shapes both get a contour
  edge *= step(h21(floor(px / 3.) + floor(uBoil)), .93 + uReveal * .07) * uReveal;

  if (white > .5){
    col = mix(col, vec3(1.), .4);
  } else if (white > .2){
    // a tear in the page: behind it is outside. Black, and in the black the counted light of the throat
    col = vec3(.018, .018, .022);
    vec2 dq = px / vec2(17., 11.); float row = floor(dq.y), dx = dq.x + (h21(vec2(row, 3.)) - .5) * uBoil * .22 + h21(vec2(row, 8.)) * 9.;
    vec2 f = vec2(fract(dx) - .5, fract(dq.y) - .5); float id = h21(vec2(floor(dx), row));
    float hot = step(.45, id) * (.25 + .75 * n21(vec2(row * .7, uBoil * .3)));
    col += hot * exp(-f.y * f.y * 60.) * (vec3(1., .9, .8) * exp(-f.x * f.x * 90.) + vec3(.1, .35, 1.) * exp(-pow((f.x - .2) * 7., 2.)) + vec3(1., .36, .06) * exp(-pow((f.x + .2) * 7., 2.)));
  } else if (red > .02){
    float r = red;
    // hard-keyed bodies (alpha .5..1, the rest of it = their drawn lines): lit = near-bare red, shadow = dense
    // cross-hatch. Everything else red (the hands, the marks) keeps the soft mapping: hard = 0 is the old code.
    float hard = step(.25, ink.a);
    float Tr = mix(T, smoothstep(.3, .85, T), hard), lo = mix(.55, .2, hard);
    col = mix(col, cRed, (.62 + .1 * n21(px * .04)) * r * min(uReveal * 1.4, 1.));
    float a1 = strokes(rot(pp, .5), 3.2, lo + Tr * (1. - lo), 11.);
    float a2 = strokes(rot(pp, 2.2), 3.4, smoothstep(.15, .7, Tr), 12.);
    float a3 = strokes(rot(pp, 1.25), 2.8, smoothstep(.45, 1., Tr), 13.);
    float a4 = strokes(rot(pp, -.4), 2.6, smoothstep(.65, 1., Tr) * hard, 14.);
    col *= mix(vec3(1.), mix(vec3(1.), cRed, .9), a1 * r);
    col *= mix(vec3(1.), cRedDeep, max(a2, a3) * .85 * r);
    col *= mix(vec3(1.), cRedDeep * .45, a4 * .85 * r);
    if (hard > 0.) {
      // creases (arm against body, folds): valleys of 1/z on a wide stencil (flat on planes, so no grazing-angle
      // ink), the 1px depth edges at a far lower threshold than the page, and the lines drawn on the body itself
      vec2 e3 = e * 3.5;
      float w0 = 1. / z0;
      float lap = (1. / lin(texture2D(tDepth, vUv + vec2(e3.x, 0.)).r) + 1. / lin(texture2D(tDepth, vUv - vec2(e3.x, 0.)).r)
                 + 1. / lin(texture2D(tDepth, vUv + vec2(0., e3.y)).r) + 1. / lin(texture2D(tDepth, vUv - vec2(0., e3.y)).r) - 4. * w0) / w0;
      float crease = max(max(smoothstep(CREASE, CREASE * 2.2, lap), smoothstep(.012, .035, dz / z0)), ink.a * 2. - 1.);
      edge = max(edge, crease * r * step(h21(floor(px / 3.) + floor(uBoil) + 7.), .9) * uReveal);
    }
  } else {
    // radial strokes around the focus (the drawings radiate from the figure)
    vec2 fd = px - uFocus;
    float rr = length(fd);
    float bandR = 40. * exp2(floor(log2(max(rr, 40.) / 40.)));
    vec2 polar = vec2(rr, atan(fd.y, fd.x) * bandR);
    float a0 = strokes(polar, 5.2, T, 1.);
    float a1 = strokes(rot(pp, .33), 5.6, smoothstep(.3, .62, T), 2.);
    float a2 = strokes(rot(pp, 1.92), 5.0, smoothstep(.5, .82, T), 3.);
    float a3 = strokes(rot(pp, 1.13), 4.4, smoothstep(.68, .98, T), 4.);
    vec2 cell = floor(pp / 46.);
    float a4 = strokes(rot(pp, h21(cell) * 6.28), 4., smoothstep(.9, 1., T), 5. + h21(cell));
    col *= mix(vec3(1.), cBlue, a0 * .86);
    col *= mix(vec3(1.), cBlue, a1 * .82);
    col *= mix(vec3(1.), cBlue, a2 * .8);
    col *= mix(vec3(1.), cDeep, a3 * .7);
    col *= mix(vec3(1.), cDeep, a4 * .75);
  }
  col = mix(col, cDeep * .9, edge * .85);
  // the end: red ink floods the page, then black ink buries it (uFlood 0→1 red, 1→2 black)
  if (uFlood > 0.) {
    float fr = clamp(uFlood, 0., 1.), fk = clamp(uFlood - 1., 0., 1.);
    float r = strokes(rot(pp, .62) / 2.6, 3., fr, 21.);
    r = max(r, strokes(rot(pp, 2.4) / 2.1, 3., smoothstep(.15, .75, fr), 22.));
    r = max(r, strokes(rot(pp, 1.3) / 3.6, 3., smoothstep(.4, .95, fr), 23.));
    r = max(r, smoothstep(.8, 1., fr));
    col = mix(col, mix(cRed, cRedDeep, n21(px * .012) * .6), r);
    float k = strokes(rot(pp, -.4) / 3., 3., fk, 31.);
    k = max(k, strokes(rot(pp, 1.9) / 2.4, 3., smoothstep(.15, .75, fk), 32.));
    k = max(k, strokes(rot(pp, .9) / 4., 3., smoothstep(.4, .95, fk), 33.));
    k = max(k, smoothstep(.8, 1., fk));
    col = mix(col, vec3(.02, .02, .027), k);
  }
  col = mix(col, vec3(.018, .018, .022), uDark);
  gl_FragColor = vec4(col, 1.);
}`;

// tokens are sRGB and this pass writes straight to the screen: store the raw values, no conversion
const hex = (h) => new THREE.Color().setHex(parseInt(h.slice(1), 16), THREE.LinearSRGBColorSpace);

export function buildInterior(renderer, figures) {
  const scene = new THREE.Scene();
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { depthTexture: new THREE.DepthTexture(size.x, size.y), samples: 0 });
  const camera = new THREE.PerspectiveCamera(55, size.x / size.y, 0.3, 900);

  const matFloor = inkMaterial({ amb: 0.03 });
  const matWhite = inkMaterial({ white: 1, amb: 1 });
  const matRed = inkMaterial({ red: 1, amb: 0.08 });
  const matBody = inkMaterial({ red: 1, amb: 0.04, hard: 1, lines: 1 }); // the curled figures: + spine and shoulder blades

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(500, 700), matFloor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = -120;
  scene.add(floor);

  const strip = (x, z, w, l, alongX = false) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(alongX ? l : w, 0.03, alongX ? w : l), matWhite);
    m.position.set(x, 0.015, z);
    scene.add(m);
    return m;
  };
  strip(0, -103, 0.2, 226);           // THE LINE you walk on
  strip(0, -138, 0.22, 140, true);     // III — the cross
  strip(0, -214, 0.22, 70, true);      // end — the second cross

  const src = {};
  figures.scene.traverse(o => { if (o.isMesh) src[o.name] = o.geometry; });
  const fig = (geo, mat, s, pos, ry = 0, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.scale.setScalar(s);
    m.position.copy(pos);
    m.rotation.set(rx, ry, rz, 'YXZ');
    scene.add(m);
    return m;
  };

  // I — ALONE: the folded body, its back to you
  const alone = fig(src.Curled, matBody, 5.8, new THREE.Vector3(-7, 0, -42), Math.atan2(-5.8, -9)); // back to mark 0: from there it is a heart
  // II — THE LINE: a small body drawing a vertical line down out of the dark
  const drawer = fig(src.Curled, matBody, 2.2, new THREE.Vector3(7.5, 0, -88), -Math.PI / 2 - 0.4);
  const vline = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1, 0.26), matWhite);
  vline.geometry.translate(0, -0.5, 0);
  vline.position.set(9.6, 70, -90);
  vline.scale.y = 0.001;
  scene.add(vline);
  const toPath = strip(4.8, -90, 0.26, 9.6, true);
  toPath.scale.x = 0.001;
  // III — CONTACT: a hand comes down to the cross
  const matHand = inkMaterial({ red: 1, amb: 0.1, fade: [1.0, 2.3] });
  const contact = fig(src.Hand, matHand, 20, new THREE.Vector3(1.2, 17, -140), 0.25, -0.12);
  // IV — HELD: the body again, held by a white hand
  const held = fig(src.Curled, matBody, 7, new THREE.Vector3(8, 0, -186), 1.49);
  const holding = fig(src.Hand, inkMaterial({ white: 1, amb: 1, fade: [0.45, 1.1] }), 9.5, new THREE.Vector3(9.4, 11.9, -186.2), 1.49, -0.35);
  // END — the hand that comes for you
  const last = fig(src.Hand, inkMaterial({ red: 1, amb: 0.1, fade: [1.0, 2.3] }), 14, new THREE.Vector3(0, 140, -214), Math.PI, -0.05);

  // you are drawn in white: the paper showing through, so you never merge with their red
  const player = makeHumanoid(matWhite, matWhite);
  scene.add(player.root);

  // lights: [x,y,z,radius], intensity
  const L = LIGHTS.uLights.value, I = LIGHTS.uLightI.value;
  const setL = (i, x, y, z, r, k) => { L[i].set(x, y, z, r); I[i] = k; };
  setL(0, -8, 16, -44, 46, 1.25);   // I
  setL(1, 7, 10, -90, 26, 0.0);     // II grows as the line is drawn
  setL(2, 0, 9, -138, 30, 0.55);    // III
  setL(3, 8, 18, -186, 44, 1.35);   // IV
  setL(4, 0, 6, -214, 26, 0.0);     // end
  setL(6, 0, 12, 4, 30, 0.9);       // arrival

  // the drawing pass
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: {
      tInk: { value: target.texture }, tDepth: { value: target.depthTexture },
      uRes: { value: new THREE.Vector2(size.x, size.y) }, uDpr: { value: renderer.getPixelRatio() },
      uBoil: { value: 0 }, uNear: { value: camera.near }, uFar: { value: camera.far },
      uReveal: { value: 0 }, uFlood: { value: 0 }, uDark: { value: 0 }, uFocus: { value: new THREE.Vector2() }, uPan: { value: new THREE.Vector2() },
      cPaper: { value: hex('#F2EFE7') }, cBlue: { value: hex('#2B2FA8') }, cDeep: { value: hex('#14176B') },
      cRed: { value: hex('#E5483B') }, cRedDeep: { value: hex('#A3231C') },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: HATCH, depthTest: false, depthWrite: false,
  }));
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const hu = quad.material.uniforms;

  const chapters = [
    { z: -22, focus: alone, id: 'I' },
    { z: -68, focus: drawer, id: 'II' },
    { z: -118, focus: contact, id: 'III', at: new THREE.Vector3(0, 4, -138) },
    { z: -165, focus: held, id: 'IV' },
  ];
  // where each drawing was composed from: a small white triangle on the floor. Stand on it and the view
  // settles into the framing it was drawn for; from anywhere else it is a sculpture you can walk round.
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const marks = [
    { pos: V(-1.2, 0, -33), look: V(-7.6, 2.8, -41.6), y: 6 }, // up where it was drawn from: the head sinks between the shoulders
    { pos: V(1, 0, -84), look: V(8.2, 4.5, -89) },
    { pos: V(0.4, 0, -124), look: V(1, 14, -140) },
    { pos: V(-0.6, 0, -173), look: V(8.2, 5.2, -186.5) },
  ];
  const tri = new THREE.Shape([new THREE.Vector2(0, 0.62), new THREE.Vector2(-0.54, -0.31), new THREE.Vector2(0.54, -0.31)]);
  tri.holes.push(new THREE.Path([new THREE.Vector2(0, 0.44), new THREE.Vector2(-0.38, -0.22), new THREE.Vector2(0.38, -0.22)]));
  const triGeo = new THREE.ShapeGeometry(tri);
  for (const m of marks) {
    const t = new THREE.Mesh(triGeo, matRed); // red on paper: it has to read on the lit floor
    t.rotation.x = -Math.PI / 2;
    t.rotation.z = Math.atan2(m.look.x - m.pos.x, -(m.look.z - m.pos.z)) ;
    t.position.copy(m.pos).setY(0.02);
    scene.add(t);
    m.eye = m.pos.clone().setY(m.y ?? 1.62);
  }
  const tmp = new THREE.Vector3();

  // the ways out: the opening you came in by, still open behind you; and the one you cut yourself (E), wherever you are.
  // A torn triangle, drawn round three times in red by someone in a hurry.
  const matVoid = inkMaterial({ white: 0.34, amb: 0, side: THREE.DoubleSide }), matRedD = inkMaterial({ red: 1, amb: 0.5, side: THREE.DoubleSide });
  const makeDoor = (seed, h, w) => {
    const g = new THREE.Group(), R = (i) => { const x = Math.sin(seed * 91.7 + i * 47.3) * 43758.5; return x - Math.floor(x) - 0.5; };
    const C = [[-w, -0.05], [w, 0.02], [0.12, h]], edge = [];
    for (let e = 0; e < 3; e++) for (let i = 0; i < 11; i++) { const [a, b] = [C[e], C[(e + 1) % 3]], t = i / 11, j = i ? 0.13 : 0; edge.push([a[0] + (b[0] - a[0]) * t + R(e * 20 + i) * j, Math.max(e ? 0.02 : -0.04, a[1] + (b[1] - a[1]) * t + R(e * 20 + i + 99) * j)]); }
    g.add(new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(edge.map(([x, y]) => new THREE.Vector2(x, y)))), matVoid));
    for (let k = 0; k < 3; k++) for (let e = 0; e < 3; e++) {
      const a = C[e], b = C[(e + 1) % 3], o = 0.10 + k * 0.10, ax = a[0] * (1 + o / 3) + R(k * 9 + e) * 0.35, ay = a[1] * (1 + o / 6) + (a[1] > 1 ? 0.25 + k * 0.12 : 0.02), bx = b[0] * (1 + o / 3) + R(k * 9 + e + 50) * 0.35, by = b[1] * (1 + o / 6) + (b[1] > 1 ? 0.25 + k * 0.12 : 0.02);
      const L = Math.hypot(bx - ax, by - ay), m = new THREE.Mesh(new THREE.BoxGeometry(L * 1.05, 0.05 + 0.03 * ((k + e) % 2), 0.04), matRedD);
      m.position.set((ax + bx) / 2, (ay + by) / 2, 0.03 + k * 0.01); m.rotation.z = Math.atan2(by - ay, bx - ax); g.add(m);
    }
    scene.add(g);
    return g;
  };
  const way0 = makeDoor(1, 5.6, 2.9), way1 = makeDoor(7, 4.3, 2.0);
  way0.position.set(0, 0, 8.6);
  way1.scale.setScalar(1e-4); let cutK = 0, cutOn = false;

  return {
    dark: 0,
    door(on, at, yaw) { cutOn = on; cutK = 0; if (on) { way1.position.copy(at).setY(0); way1.rotation.y = yaw; } },
    // through one of them? → where it is
    wayOut(p) {
      if (p.z > 7.2 && Math.abs(p.x) < 2.6) return way0.position;
      return cutOn && cutK > 0.8 && Math.hypot(p.x - way1.position.x, p.z - way1.position.z) < 1.0 ? way1.position : null;
    },
    scene, camera, player, chapters, last, contact, marks,
    lights: { setL, L, I },
    bounds: { x: 34, zMax: 8, zMin: -218 },
    setSize(w, h, dpr) {
      target.setSize(w, h);
      hu.uRes.value.set(w, h);
      hu.uDpr.value = dpr;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    // progress: { line: 0..1 } drives chapter II growth
    update(t, dt, state) {
      hu.uBoil.value = Math.floor(t * 6);
      hu.uReveal.value = state.reveal;
      hu.uFlood.value = state.flood; hu.uDark.value = this.dark;
      if (cutOn) cutK = Math.min(1, cutK + 1 / 55);
      { const e = 1 - Math.pow(1 - cutK, 3); way1.scale.set(Math.max(e * e, 1e-4), Math.max(Math.min(1, e * 1.4), 1e-4), 1); if (!cutOn) way1.scale.setScalar(1e-4); }
      const p = player.root.position;
      // chapter II: the line draws itself down as you approach
      const g = THREE.MathUtils.clamp((-60 - p.z) / 26, 0, 1);
      vline.scale.y = Math.max(0.001, g * 70);
      toPath.scale.x = Math.max(0.001, THREE.MathUtils.clamp((g - 0.8) * 5, 0, 1));
      I[1] = g * 1.1;
      // contact hand breathes, the last one descends when called
      contact.position.y = 17 + Math.sin(t * 0.35) * 0.35;
      last.position.y = THREE.MathUtils.lerp(140, 8.4, state.descent);
      I[4] = state.descent * 1.4;
      setL(5, p.x, 3, p.z, 9, 0.5);    // the small light you carry
      // where the strokes radiate from
      const ch = [...chapters].reverse().find(c => p.z < c.z + 14) ?? null;
      const focusWorld = state.descent > 0 ? last.position : ch ? (ch.at ?? tmp.copy(ch.focus.position).setY(5)) : p;
      const v = focusWorld.clone().project(camera);
      const css = [target.width / hu.uDpr.value, target.height / hu.uDpr.value];
      if (v.z < 1) hu.uFocus.value.set((v.x * 0.5 + 0.5) * css[0], (v.y * 0.5 + 0.5) * css[1]);
      else hu.uFocus.value.set(css[0] / 2, css[1] / 2);
      const k = css[1] / THREE.MathUtils.degToRad(camera.fov);
      hu.uPan.value.set(state.yaw * k, -state.pitch * k);
    },
    warm() { // compile every program now (into the same target it renders to), not on first sight
      renderer.setRenderTarget(target); renderer.compile(scene, camera);
      renderer.setRenderTarget(null); renderer.compile(quadScene, quadCam);
    },
    raw() { renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera); }, // film capture: the scene before the ink pass
    render() {
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCam);
    },
  };
}
