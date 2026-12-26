import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { PYR } from './exterior.js';

// Effects outside: one pool of light particles, craters where heavy things land, the shock front, the summoning shard.
// Everything is built here once, at boot: nothing is created (or compiled) during play.

const PART_VERT = /* glsl */ `
attribute vec3 aCol; attribute float aSize; attribute float aAlpha;
uniform float uScale; varying vec3 vCol; varying float vA;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, .1), 0., 64.);
  vCol = aCol; vA = aAlpha * smoothstep(0., 1.5, gl_PointSize); // sub-pixel motes fade instead of flickering
}`;
const PART_FRAG = /* glsl */ `
varying vec3 vCol; varying float vA;
void main(){
  float r = length(gl_PointCoord - .5) * 2.;
  float c = 1. - smoothstep(0., .55, r);
  float a = c * c * 1.1 + (1. - smoothstep(.4, 1., r)) * .12;   // a hard point of light with a breath of halo
  if (a * vA < .003) discard;
  gl_FragColor = vec4(vCol * a * vA, 1.);
}`;

// a dent in the ground: a dark bowl, a lip that catches the light, cracks that glow for a breath and go dark
const CRATER_VERT = /* glsl */ `
varying vec2 vUv; void main(){ vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const CRATER_FRAG = /* glsl */ `
${NOISE}
uniform float uAge, uK, uSeed, uSkin; varying vec2 vUv;
void main(){
  float r = length(vUv) * 1.7;                  // the bowl has radius 1 inside a quad of 1.7
  float a = atan(vUv.y, vUv.x);
  float n = vnoise(vec3(vUv * 6., uSeed));
  float rr = r * (1. + (n - .5) * .25);         // a ragged edge
  float bowl = 1. - smoothstep(.55, 1., rr);
  float lip = smoothstep(.7, .92, rr) * (1. - smoothstep(.92, 1.22, rr));
  // cracks: radial, branching a little, running past the lip
  float k = a * (5. + floor(hash11(uSeed) * 4.)) / 6.2831 + vnoise(vec3(r * 3., a * 2., uSeed)) * .9;
  float crack = (1. - smoothstep(0., .045 + .02 * r, abs(fract(k) - .5) * (1. + r * 1.5))) * smoothstep(.35, .6, r) * (1. - smoothstep(1.1, 1.65 * (.6 + .4 * uK), r));
  float fine = vnoise(vec3(vUv * 40., uSeed)) * .5 + .5;
  vec3 col = vec3(0.);
  float alpha = bowl * (.55 + .3 * (1. - r)) * (.7 + .3 * fine);          // darkness of the hollow
  col += vec3(.55, .52, .6) * lip * (.25 + .25 * fine) * (.4 + .6 * uK); // the lip catches the star
  alpha = max(alpha, lip * .5);
  // on the structure (uSkin 1) the mark is in its own material, not in rock
  if (uSkin > .5) {
    crack *= .06;                               // metal and glass do not craze like rock
    // torn, never round: the edge runs out along the cracks. Only the side of the lip that faces the star shows any light
    float tear = vnoise(vec3(cos(a) * 1.6, sin(a) * 1.6, uSeed)) * .8 + vnoise(vec3(cos(a) * 5., sin(a) * 5., uSeed + 4.)) * .5;
    float q = r * (.62 + tear * .85), pit = 1. - smoothstep(.30, .78, q), rim = smoothstep(.52, .74, q) * (1. - smoothstep(.74, 1.0, q));
    float lit = .12 + .88 * smoothstep(-.1, .9, dot(vUv / max(length(vUv), .01), vec2(cos(uSeed), sin(uSeed)))) * fine;
${PYR === 'b' ? /* glsl */ `    // crystal: shells of fracture round a crushed heart, a thread of copper laid bare
    float shell = pow(abs(fract(q * 3.2 + tear) - .5) * 2., 10.) * smoothstep(1.55, .6, q) * smoothstep(.3, .6, q);
    float gr = step(.90, hash13(vec3(floor(vUv * 44.), uSeed))) * smoothstep(.45, .1, length(fract(vUv * 44.) - .5)) * smoothstep(1.15, .3, q);
    col = vec3(.20, .22, .26) * (rim * .35 + shell * .45) * lit + vec3(.30, .125, .06) * pow(pit, 3.) * fine * .18 + vec3(.80, .74, .66) * gr * lit * .8;
    alpha = max(max(pit * .8, (rim * .5 + shell * .5) * lit), gr);` : /* glsl */ `    // bronze: a dark pit, a bright burr on one side, and the blue the heat left, soaking away
    float soak = smoothstep(1.6, .7, q) * smoothstep(.5, .8, q);
    vec3 tint = (.5 + .5 * cos(6.2832 * mix(.40, .20, clamp((q - .7) / .9, 0., 1.)) / vec3(.65, .53, .45))) * vec3(.075, .056, .046);
    col = mix(tint * soak, vec3(.46, .35, .26) * lit, rim * lit) + vec3(.030, .021, .016) * pit * fine;
    alpha = max(max(pit * .88, rim * lit * .9), soak * .42);`}
  }
  float heat = exp(-uAge * 1.4) * uK;
  col += vec3(1., .32, .2) * crack * heat * 4.;  // hot for a breath
  alpha = max(alpha, crack * (.45 + heat));
  alpha *= 1. - smoothstep(14., 22., uAge);      // the ground forgets
  gl_FragColor = vec4(col, alpha * smoothstep(0., .06, uAge + .06));
}`;

// the shock front: a thin bright wall of displaced air racing out, broken up, fading as it grows
const SHOCK_FRAG = /* glsl */ `
${NOISE}
uniform float uT, uK; varying vec2 vUv;
void main(){
  float r = length(vUv);
  float a = atan(vUv.y, vUv.x);
  float front = .35 + .65 * (1. - pow(1. - clamp(uT / .9, 0., 1.), 3.));
  float w = .025 + .06 * uT;
  float n = vnoise(vec3(a * 5., r * 8., uT * 3.));
  float ring = exp(-pow((r - front) / w, 2.)) * (.6 + .6 * n);
  float wake = smoothstep(front, front - .35, r) * smoothstep(front - .6, front - .2, r) * .25 * n;
  float fade = pow(1. - clamp(uT / 1.1, 0., 1.), 2.);
  gl_FragColor = vec4(vec3(1.1, 1.05, 1.2) * (ring + wake) * fade * (.25 + .5 * uK), 1.);
}`;

export function makeFX(scene) {
  // ── particles ──
  const N = 6000;
  const P = new Float32Array(N * 3), C = new Float32Array(N * 3), Z = new Float32Array(N), A = new Float32Array(N);
  const V = new Float32Array(N * 3), S0 = new Float32Array(N * 3), T = new Float32Array(N * 3), O = new Float32Array(N * 3);
  const age = new Float32Array(N), life = new Float32Array(N), grav = new Float32Array(N), drag = new Float32Array(N), size0 = new Float32Array(N);
  const mode = new Uint8Array(N); // 0 free, 1 ballistic, 2 home to own target, 3 home to the shared attractor
  const g = new THREE.BufferGeometry();
  const attr = (arr, n) => { const a = new THREE.BufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); return a; };
  g.setAttribute('position', attr(P, 3)); g.setAttribute('aCol', attr(C, 3)); g.setAttribute('aSize', attr(Z, 1)); g.setAttribute('aAlpha', attr(A, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  const pu = { uScale: { value: 800 } };
  const points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: pu, vertexShader: PART_VERT, fragmentShader: PART_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  points.frustumCulled = false;
  points.renderOrder = 5;
  scene.add(points);
  let head = 0, alive = 0;
  const attractor = new THREE.Vector3();
  const rnd = () => Math.random() * 2 - 1;

  // o: { at (Vector3 or fn(i) → Vector3), n, vel, spread, life, lifeJ, size, color [r,g,b] (HDR), grav, drag,
  //      to (Vector3 or fn(i) → Vector3) → home to it; home: true → home to the shared attractor; arc: curve size; swirl }
  const tv = new THREE.Vector3();
  function emit(o) {
    const n = o.n ?? 1;
    for (let j = 0; j < n; j++) {
      const i = head; head = (head + 1) % N;
      const at = typeof o.at === 'function' ? o.at(j) : o.at;
      const i3 = i * 3;
      P[i3] = S0[i3] = at.x; P[i3 + 1] = S0[i3 + 1] = at.y; P[i3 + 2] = S0[i3 + 2] = at.z;
      const sp = o.spread ?? 1;
      V[i3] = (o.vel?.x ?? 0) + rnd() * sp; V[i3 + 1] = (o.vel?.y ?? 0) + rnd() * sp * (o.flat ? 0.15 : 1); V[i3 + 2] = (o.vel?.z ?? 0) + rnd() * sp;
      if (o.up) V[i3 + 1] = Math.abs(V[i3 + 1]) * o.up;
      age[i] = 0; life[i] = (o.life ?? 1) * (1 + rnd() * (o.lifeJ ?? 0.3));
      grav[i] = o.grav ?? 0; drag[i] = o.drag ?? 0;
      size0[i] = (o.size ?? 0.1) * (0.6 + Math.random() * 0.8);
      const c = o.color ?? [1, 1, 1], cj = o.colorJ ?? 0.15;
      const m = 1 + rnd() * cj;
      C[i3] = c[0] * m; C[i3 + 1] = c[1] * m; C[i3 + 2] = c[2] * m;
      if (o.to) {
        const to = typeof o.to === 'function' ? o.to(j) : o.to;
        T[i3] = to.x; T[i3 + 1] = to.y; T[i3 + 2] = to.z; mode[i] = 2;
      } else if (o.home) mode[i] = 3; else mode[i] = 1;
      // the curve's belly: how far the path swings out from the straight line
      const arc = o.arc ?? 0;
      O[i3] = rnd() * arc; O[i3 + 1] = Math.abs(rnd()) * arc * 0.7; O[i3 + 2] = rnd() * arc;
      alive = N;
    }
  }

  function updateParticles(dt, camera, bufferH) {
    pu.uScale.value = bufferH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    if (!alive) return;
    let live = 0;
    for (let i = 0; i < N; i++) {
      if (!mode[i]) continue;
      age[i] += dt;
      const u = age[i] / life[i];
      const i3 = i * 3;
      if (u >= 1) { mode[i] = 0; A[i] = 0; Z[i] = 0; continue; }
      live++;
      if (mode[i] === 1) {
        V[i3 + 1] -= grav[i] * dt;
        const d = Math.exp(-drag[i] * dt);
        V[i3] *= d; V[i3 + 1] *= d; V[i3 + 2] *= d;
        P[i3] += V[i3] * dt; P[i3 + 1] += V[i3 + 1] * dt; P[i3 + 2] += V[i3 + 2] * dt;
        A[i] = Math.min(1, u * 12) * (1 - u) * (1 - u);
        Z[i] = size0[i] * (1 + u * 0.6);
      } else {
        // homing: a curve from where it started, swung out by its own arc and its first push, landing exactly on time
        const e = u * u * (3 - 2 * u);
        const tx = mode[i] === 3 ? attractor.x : T[i3], ty = mode[i] === 3 ? attractor.y : T[i3 + 1], tz = mode[i] === 3 ? attractor.z : T[i3 + 2];
        const cx = S0[i3] + V[i3] * 0.5 + O[i3], cy = S0[i3 + 1] + V[i3 + 1] * 0.5 + O[i3 + 1], cz = S0[i3 + 2] + V[i3 + 2] * 0.5 + O[i3 + 2];
        const a = (1 - e) * (1 - e), b = 2 * (1 - e) * e, c = e * e;
        P[i3] = a * S0[i3] + b * cx + c * tx; P[i3 + 1] = a * S0[i3 + 1] + b * cy + c * ty; P[i3 + 2] = a * S0[i3 + 2] + b * cz + c * tz;
        A[i] = Math.min(1, u * 8) * (1 - Math.pow(u, 6));
        Z[i] = size0[i] * (1.2 - 0.7 * e);
      }
    }
    alive = live;
    for (const k of ['position', 'aCol', 'aSize', 'aAlpha']) g.attributes[k].needsUpdate = true;
  }

  // ── craters ──
  const craters = [];
  const cGeo = new THREE.PlaneGeometry(1.7 * 2, 1.7 * 2);
  for (let i = 0; i < 26; i++) { // the guns use them too
    const m = new THREE.Mesh(cGeo, new THREE.ShaderMaterial({
      uniforms: { uAge: { value: 99 }, uK: { value: 0 }, uSeed: { value: i * 7.13 }, uSkin: { value: 0 } }, vertexShader: CRATER_VERT, fragmentShader: CRATER_FRAG,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    m.visible = false; m.renderOrder = 2;
    scene.add(m);
    craters.push(m);
  }
  let nextCrater = 0;
  const _n = new THREE.Vector3(), _q = new THREE.Quaternion(), Z_AXIS = new THREE.Vector3(0, 0, 1);
  function crater(at, normal, radius, k) {
    const m = craters[nextCrater]; nextCrater = (nextCrater + 1) % craters.length;
    m.position.copy(at).addScaledVector(normal, 0.03);
    m.quaternion.setFromUnitVectors(Z_AXIS, _n.copy(normal).normalize());
    m.rotateZ(Math.random() * 6.28);
    m.scale.setScalar(radius);
    m.material.uniforms.uAge.value = 0; m.material.uniforms.uK.value = k; m.material.uniforms.uSeed.value = Math.random() * 100; m.material.uniforms.uSkin.value = at.y > 100 ? 1 : 0;   // the floor is still stone
    m.visible = true;
  }

  // ── the shock front ──
  const shockU = { uT: { value: 9 }, uK: { value: 0 } };
  const shock = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: shockU, vertexShader: CRATER_VERT, fragmentShader: SHOCK_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  shock.visible = false; shock.renderOrder = 3;
  scene.add(shock);
  let shockSize = 4;
  function wave(at, normal, size, k) {
    shock.position.copy(at).addScaledVector(normal, 0.08);
    shock.quaternion.setFromUnitVectors(Z_AXIS, _n.copy(normal).normalize());
    shockSize = size; shockU.uT.value = 0; shockU.uK.value = k; shock.visible = true;
    shock.scale.setScalar(size);
  }

  // ── the shard thrown to call the ship ──
  const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.4, 2.8) }));
  shard.scale.set(1, 1.8, 1);
  shard.visible = false;
  scene.add(shard);

  return {
    points, attractor, emit, crater, wave, shard,
    update(dt, camera, bufferH) {
      updateParticles(dt, camera, bufferH);
      for (const m of craters) if (m.visible) { m.material.uniforms.uAge.value += dt; if (m.material.uniforms.uAge.value > 22) m.visible = false; }
      if (shock.visible) { shockU.uT.value += dt; if (shockU.uT.value > 1.1) shock.visible = false; }
    },
    unmark() { for (const m of craters) m.visible = false; }, // the stone they were in is gone
    get marks() { return craters.filter((m) => m.visible).length; },
    clear() {
      mode.fill(0); A.fill(0); Z.fill(0); alive = 0; g.attributes.aAlpha.needsUpdate = true;
      for (const m of craters) m.visible = false;
      shock.visible = false; shard.visible = false;
    },
  };
}
