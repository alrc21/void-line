// The ordinary guns: two thin barrels, a needle of light from each in turn. They mark the stone and break what drifts.
// They cannot hurt the structure: only F does that (collapse.js).
import * as THREE from 'three';
import { U, CENTER, PLATFORM, rayStructure, isGone } from './exterior.js';

const N = 28, SPEED = 820, RANGE = 2200, LEN = 170;
const VERT = /* glsl */ `
attribute vec4 aT; attribute vec4 aH; uniform vec3 uCamPos; uniform float uPxW; varying vec2 vQ; varying float vK;
void main(){
  float u = position.x; vec3 w = mix(aT.xyz, aH.xyz, u), d = normalize(aH.xyz - aT.xyz + 1e-5), v = uCamPos - w;
  float r = max(.055, length(v) * uPxW * 1.5);
  w += normalize(cross(d, v) + 1e-5) * position.y * r * 3.;
  vQ = vec2(u, position.y * 3.); vK = aT.w;
  gl_Position = vK > 0. ? projectionMatrix * viewMatrix * vec4(w, 1.) : vec4(0., 0., 2., 1.);
}`;
const FRAG = /* glsl */ `
varying vec2 vQ; varying float vK;
void main(){
  // white where it is now, blue just ahead of it, the red end of the light left behind
  // a needle: drawn to a point at both ends, so it stays a line when you look along it
  float u = vQ.x, y = vQ.y / max(.04, smoothstep(0., .8, u) * smoothstep(1., .82, u)), core = exp(-y * y * 2.6), halo = exp(-y * y * .5);
  float head = smoothstep(.55, .9, u);
  vec3 c = vec3(1., .96, .9) * head * core * 7.;
  c += vec3(.12, .36, 1.) * smoothstep(.75, .97, u) * halo * 1.6;
  c += mix(vec3(.9, .10, .03), vec3(1., .46, .12), smoothstep(.2, .8, u)) * u * u * (1. - head) * core * 2.4;
  gl_FragColor = vec4(c * vK, 1.);
}`;

export function makeShots({ scene, ext, fx, floorAlive, onHit }) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const T = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), H = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
  T.setUsage(THREE.DynamicDrawUsage); H.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aT', T); g.setAttribute('aH', H); g.instanceCount = N;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uCamPos: U.uCamPos, uPxW: ext.portal.u.uPxW }, vertexShader: VERT, fragmentShader: FRAG, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide }));
  m.frustumCulled = false; m.renderOrder = 6;
  scene.add(m);
  const list = Array.from({ length: N }, () => ({ on: false, o: new THREE.Vector3(), d: new THREE.Vector3(), s: 0, max: 0, n: new THREE.Vector3(), stone: false, fade: 0 }));
  let next = 0, live = 0;
  const p = new THREE.Vector3(), v = new THREE.Vector3(), lp = new THREE.Vector3(), hn = new THREE.Vector3();
  let gone = false;
  const SPARK = [3.6, 1.9, 0.8], GRIT = [0.10, 0.095, 0.085];

  function strike(at, n, d, stone, slab) {
    const far = at.distanceTo(U.uCamPos.value), r = THREE.MathUtils.clamp(far * 0.009, 0.9, 7);
    if (stone) fx.crater(at, n, r, 1);
    fx.emit({ at, n: 26, vel: v.copy(n).multiplyScalar(9), spread: 11, grav: 9, drag: 0.9, life: 0.9, size: 0.05 + r * 0.035, color: SPARK, colorJ: 0.5 });
    fx.emit({ at, n: 12, vel: v.copy(n).multiplyScalar(3), spread: 3, drag: 1.8, life: 1.9, size: 0.35 + r * 0.25, color: GRIT });
    ext.flash(at, 0.5 + r * 0.25, 1, 0.55, 0.25);
    onHit(far, slab);
  }
  function ground(from, d, n) { // the structure or the floor, whichever comes first; -1: nothing
    let t = isGone() ? -1 : rayStructure(lp.copy(from).sub(CENTER), d, RANGE, n);
    if (floorAlive() && d.y < 0) { const tf = -from.y / d.y; if (tf > 0 && (t < 0 || tf < t) && p.copy(from).addScaledVector(d, tf).distanceTo(PLATFORM.center) < PLATFORM.R * 0.85) { t = tf; n.set(0, 1, 0); } }
    return t;
  }
  return {
    fire(from, dir) {
      const s = list[next]; next = (next + 1) % N;
      s.on = true; s.s = 0; s.fade = 0; s.o.copy(from); s.d.copy(dir).normalize(); s.stone = false; s.max = RANGE;
      const t = ground(from, s.d, s.n);
      if (t > 0) { s.max = t; s.stone = true; }
    },
    // how far along the sight the first thing is, past the ship itself
    aim(from, dir, near) {
      const t = ground(from, dir, hn), far = t > near ? t : 1100, h = ext.slabs.pull ? null : ext.slabs.ray(from, dir, near, far, hn);
      return Math.max(h ? h.t : far, near + 12);
    },
    update(dt) {
      // the structure is unmade: what was on its way there, and every mark left in it, goes too
      if (isGone() !== gone) { gone = isGone(); if (gone) { this.clear(); fx.unmark(); } }
      live = 0;
      list.forEach((s, i) => {
        if (!s.on) { T.setW(i, 0); return; }
        live++;
        const s0 = s.s; s.s += SPEED * dt;
        if (!s.fade) {
          const h = ext.slabs.pull ? null : ext.slabs.ray(s.o, s.d, s0, Math.min(s.s, s.max), hn), hit = h && h.s, best = h ? h.t : Math.min(s.s, s.max);
          if (hit || s.s >= s.max) {
            p.copy(s.o).addScaledVector(s.d, best); s.s = best; s.fade = 0.001;
            if (hit) { strike(p, hn, s.d, false, hit); ext.slabs.hit(hit, s.d, 1); }
            else if (s.stone) strike(p, s.n, s.d, true, null);
          }
        } else s.s = s0;                                     // it stopped: the tail runs in after it
        if (s.fade) { s.fade += dt; if (s.fade > LEN / SPEED) { s.on = false; T.setW(i, 0); return; } }
        const head = s.s, tail = Math.max(0, head - Math.max(0.2, LEN * (s.fade ? 1 - s.fade * SPEED / LEN : 1)));
        p.copy(s.o).addScaledVector(s.d, tail); T.setXYZW(i, p.x, p.y, p.z, Math.min(1, s.s / 12) * (1 - THREE.MathUtils.smoothstep(s.s, RANGE * 0.6, RANGE)));
        p.copy(s.o).addScaledVector(s.d, head); H.setXYZW(i, p.x, p.y, p.z, i);
      });
      m.visible = live > 0;
      T.needsUpdate = H.needsUpdate = true;
    },
    clear() { for (const s of list) s.on = false; },
    get live() { return live; },
  };
}
