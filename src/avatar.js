import * as THREE from 'three';
import { makeCape } from './cape.js';

// The avatar: a faceted mannequin (rigid parts, origins on the joints). Three layers drive it:
// 1. motion capture — a hidden Mixamo skeleton plays idle / walk / run; each part copies its bone's rotation
//    relative to the shared T-pose (both rigs are exported in T-pose, facing -Z);
// 2. the gait — cadence and stance follow laws of speed (not the clip's), every foot is locked to a point of the
//    ground for its stance and flies a low arc to the next one; the capture keeps the spine and the arms;
// 3. a procedural body on top — jump, landing, climbing, the dyno and the throw are poses solved with
//    two-bone IK (aim + hinge, so every limb's roll is set), hands and feet oriented explicitly,
//    and springs on the upper body for the weight that follows a move.

// part names lose their dots in three.js (hand.L → handL)
const MAP = {
  pelvis: 'Hips', belly: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head',
  shoulderL: 'LeftShoulder', arm_upperL: 'LeftArm', arm_lowerL: 'LeftForeArm', handL: 'LeftHand',
  shoulderR: 'RightShoulder', arm_upperR: 'RightArm', arm_lowerR: 'RightForeArm', handR: 'RightHand',
  leg_upperL: 'LeftUpLeg', leg_lowerL: 'LeftLeg', footL: 'LeftFoot',
  leg_upperR: 'RightUpLeg', leg_lowerR: 'RightLeg', footR: 'RightFoot',
};

let ASSETS = null;
// look: the chosen subject (src/subjects/<id>.js, see roster.js)
export function setHumanoidAssets(avatarGltf, motionGltf, look = { skin: 'white', dome: true }) { ASSETS = { avatarGltf, motionGltf, look }; }

// ── dissolve: the body comes apart from the extremities inward, along noise, with a thin lit edge ──
// one uniform shared by every patched material (both skins, the visor). aRest = the vertex in the rest pose,
// so the noise sticks to the body while it moves.
const DISSOLVE = { value: 0 };
const D_HEAD = /* glsl */`
uniform float uDissolve;
varying vec3 vRest;
float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dHash(i), dHash(i + vec3(1, 0, 0)), f.x), mix(dHash(i + vec3(0, 1, 0)), dHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(dHash(i + vec3(0, 0, 1)), dHash(i + vec3(1, 0, 1)), f.x), mix(dHash(i + vec3(0, 1, 1)), dHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;
const D_CUT = /* glsl */`
float dEdge = 0.0;
if (uDissolve > 0.0) {
  // 0 at the hands and feet, 1 in the chest: the core goes last
  float core = 1.0 - clamp(length((vRest - vec3(0.0, 1.15, 0.0)) * vec3(1.05, 0.9, 1.3)), 0.0, 1.0);
  float n = dNoise(vRest * 11.0) * 0.65 + dNoise(vRest * 31.0) * 0.35;
  float f = core * 0.6 + n * 0.4;
  float th = uDissolve * 1.12 - 0.06;
  if (f < th) discard;
  dEdge = 1.0 - smoothstep(0.0, 0.022, f - th);
}
`;
const D_GLOW = /* glsl */`
if (dEdge > 0.0) gl_FragColor.rgb += mix(vec3(1.1, 0.14, 0.08), vec3(1.7, 1.8, 2.0), dEdge * dEdge * dEdge) * dEdge * 0.9;
`;
function dissolvable(m) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uDissolve = DISSOLVE;
    s.vertexShader = 'attribute vec3 aRest;\nvarying vec3 vRest;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest;');
    s.fragmentShader = D_HEAD + s.fragmentShader
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + D_CUT)
      .replace('#include <dithering_fragment>', D_GLOW + '#include <dithering_fragment>');
  };
  m.customProgramCacheKey = () => 'void-dissolve';
  return m;
}

// ── the suit ── one material: the vertex colour says what each point is made of (blender/avatar.py).
// uKind 0 = bone (canvas, chalk enamel), 1 = obsidian (tar cloth, black glass). uWet: the portal's light finds the skin.
const SUIT_HEAD = /* glsl */`
varying vec3 vMat; uniform float uKind;
float sN(vec3 p){ return dNoise(p); }
float mCloth, mRub, mShell, mSkin, mAO, mLamp, mChip, mWeave, mDirt;
`;
const SUIT_COLOR = /* glsl */`
{
  mAO = vMat.g; mLamp = vMat.b;
  mShell = smoothstep(.72, .9, vMat.r); mSkin = smoothstep(.12, .2, vMat.r) * (1. - smoothstep(.3, .4, vMat.r)); mRub = smoothstep(.36, .46, vMat.r) * (1. - smoothstep(.6, .72, vMat.r)); mCloth = 1. - max(max(mShell, mSkin), mRub);
  float big = sN(vRest * 6.) , mid = sN(vRest * 23.), fine = sN(vRest * 90.);
  vec3 q = vRest * 420.; mWeave = .5 + .25 * (sin(q.x + q.z * .3) + sin(q.y));                    // a coarse canvas
  float low = smoothstep(.55, .0, vRest.y);                                                         // it has walked a long way
  mDirt = clamp(smoothstep(.42, .75, big * .6 + mid * .4) * .7 + low * .8 + (1. - mAO) * .55, 0., 1.);
  mChip = mShell * smoothstep(.60, .635, fine * .56 + mid * .30 + low * .10 + (1. - mAO) * .10);
  vec3 cloth = mix(vec3(.50, .475, .42), vec3(.022, .022, .026), uKind) * (.80 + .4 * mWeave * (1. - uKind * .4));
  vec3 rub = mix(vec3(.030, .029, .028), vec3(.012), uKind);
  vec3 shell = mix(vec3(.66, .635, .58), vec3(.018, .018, .022), uKind);
  vec3 skin = mix(vec3(.60, .56, .50), vec3(.016, .014, .016), uKind);
  shell = mix(shell, mix(vec3(.075, .068, .06), vec3(.16, .15, .14), uKind), mChip);
  vec3 c = cloth * mCloth + rub * mRub + shell * mShell + skin * mSkin;
  c = mix(c, c * mix(vec3(.42, .36, .29), vec3(1.9, 1.7, 1.4), uKind) , mDirt * (1. - mSkin * .7) * .75);
  diffuseColor.rgb = c * (.35 + .65 * mAO);
}`;
function suit(kind) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uDissolve = DISSOLVE; s.uniforms.uKind = { value: kind };
    s.vertexShader = 'attribute vec3 aRest;\nattribute vec3 aMat;\nvarying vec3 vRest;\nvarying vec3 vMat;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest; vMat = aMat;');
    s.fragmentShader = D_HEAD + SUIT_HEAD + s.fragmentShader
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + D_CUT)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + SUIT_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mCloth * mix(.95, .82, uKind) + mRub * .52 + mShell * mix(.42, .20, uKind) + mSkin * mix(.58, .17, uKind); roughnessFactor = clamp(roughnessFactor + mDirt * .22 + mChip * .2, .08, 1.);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ // weave, pores, dents: bumps from the same rest-pose noise, faded with distance
  float fd = 1. - smoothstep(.0015, .008, length(fwidth(vRest)));
  float hb = sN(vRest * 70.) * .0022 * (mCloth + mSkin * .35) + mWeave * .0006 * mCloth * fd + sN(vRest * 14.) * .006 * mCloth - mChip * .0012;
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (dFdx(hb) * r1 + dFdy(hb) * r2));
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.5, .13, .07) * mLamp;')
      .replace('#include <dithering_fragment>', D_GLOW + '#include <dithering_fragment>');
  };
  m.customProgramCacheKey = () => 'void-suit';
  return m;
}
const SKIN = { white: () => suit(0), black: () => suit(1) };
// the dome: old glass. You see it at its edge, and where the light catches; the face is behind it.
const domeMaterial = () => {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x0a0c0d, roughness: 0.06, metalness: 0, specularIntensity: 0.35, transparent: true, depthWrite: false, envMapIntensity: 1.6, side: THREE.FrontSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uDissolve = DISSOLVE;
    s.vertexShader = 'attribute vec3 aRest;\nvarying vec3 vRest;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest;');
    s.fragmentShader = D_HEAD + s.fragmentShader
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + D_CUT)
      .replace('#include <opaque_fragment>', `float fz = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.);
float smear = smoothstep(.45, .8, dNoise(vRest * vec3(14., 5., 14.))) * .05;
diffuseColor.a = clamp(.10 + fz * .85 + smear + dot(outgoingLight, vec3(.33)) * .9, 0., 1.);
#include <opaque_fragment>`)
      .replace('#include <dithering_fragment>', D_GLOW + '#include <dithering_fragment>');
  };
  m.customProgramCacheKey = () => 'void-dome';
  return m;
};
export const skinMaterial = (kind) => SKIN[kind]();

// ── small math, no allocation ──
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
// pose-to-pose keys: the value at p, each span eased
function key(p, K, A) {
  if (p <= K[0]) return A[0];
  for (let i = 1; i < K.length; i++) if (p <= K[i]) return mix(A[i - 1], A[i], sstep(K[i - 1], K[i], p));
  return A[A.length - 1];
}
// the throw, in three waves: hips first, then the chest, then the arm whips through (release at 0.45)
const TH = {
  kp: [0, 0.2, 0.37, 0.45, 0.6, 1], pelYaw: [0, -0.16, -0.3, 0.22, 0.3, 0], pelY: [0, -0.03, -0.07, -0.05, -0.08, 0],
  kc: [0, 0.2, 0.4, 0.48, 0.64, 1], chYaw: [0, -0.22, -0.46, 0.28, 0.42, 0], chPitch: [0, 0.06, 0.14, -0.06, -0.32, 0], chRoll: [0, 0.05, 0.12, -0.06, -0.1, 0],
  // right wrist, chest frame (x mirrored by side): hanging → cocked behind the shoulder → out in front and up → across to the left hip
  ka: [0, 0.2, 0.39, 0.45, 0.62, 1],
  rx: [0.26, 0.36, 0.36, 0.2, -0.08, 0.26], ry: [-0.24, 0.08, 0.3, 0.4, -0.18, -0.24], rz: [0.02, 0.18, 0.26, -0.4, -0.3, 0.02],
  // left arm points the way, then folds in to drive the turn
  lx: [0.26, 0.48, 0.52, 0.34, 0.3, 0.26], ly: [-0.24, 0.12, 0.16, -0.06, -0.16, -0.24], lz: [0.02, -0.3, -0.26, 0.12, 0.06, 0.02],
};
const WALL = -0.25; // a climbed wall's plane in body space (main keeps the body 0.3 m off the face)

export function makeHumanoid(mat, visorMat) {
  // mat given: every mesh wears it (the drawing inside). Otherwise the subject's own look: the v5 suit (look.skin),
  // or the PBR materials its glb came with, each patched once so the body can come apart.
  const { avatarGltf, motionGltf, look } = ASSETS;
  mat ??= look.skin ? SKIN[look.skin]() : null;
  const own = (o) => { const m = o.material; if (!m.userData.voidOwn) { m.userData.voidOwn = true; dissolvable(m); look.tune?.(m, o); } return m; };
  const root = new THREE.Group();
  const body = avatarGltf.scene.clone(true);
  root.add(body);
  const seg = {};
  body.traverse((o) => {
    if (o.isMesh) { o.material = mat ?? own(o); seg[o.name] = o; }
  });
  for (const o of Object.values(seg)) { // the colour attribute is ours, not a tint
    const g = o.geometry; o.castShadow = o.receiveShadow = true;
    if (look.skin && g.attributes.color) { g.setAttribute('aMat', g.attributes.color); g.deleteAttribute('color'); }
  }
  // the dome over the head, seated in the collar (the v5 suit only; kept under its old name: main.js leaves its material alone)
  let visor = null;
  if (look.dome) {
    const hb = (seg.head.geometry.boundingBox ?? (seg.head.geometry.computeBoundingBox(), seg.head.geometry.boundingBox));
    visor = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28, 0, Math.PI * 2, 0, Math.PI * 0.78), visorMat ?? domeMaterial());
    visor.geometry.scale(0.152, 0.192, 0.160);
    visor.position.set((hb.min.x + hb.max.x) / 2, hb.max.y - 0.155, (hb.min.z + hb.max.z) / 2 + 0.004);
    visor.renderOrder = 3;
    seg.head.add(visor);
  }

  // the driver rig, turned to face -Z like the body
  const driverRoot = new THREE.Group();
  driverRoot.rotation.y = Math.PI;
  const driver = motionGltf.scene.clone(true);
  driverRoot.add(driver);
  const byName = {};
  driver.traverse((o) => { byName[o.name.replace(/[^A-Za-z0-9]/g, '').replace(/^mixamorig/, '')] = o; });
  const bone = {};
  for (const [part, b] of Object.entries(MAP)) bone[part] = byName[b];
  const missing = Object.keys(MAP).filter((k) => !bone[k]);
  if (missing.length) throw new Error(`avatar: no bone for ${missing} in ${Object.keys(byName).slice(0, 8)}`);
  driverRoot.updateMatrixWorld(true);

  // rest: each bone's world rotation in T-pose, each part's rest rotation and joint in body space
  const order = [];
  body.updateMatrixWorld(true);
  const bodyInv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  body.traverse((o) => { if (o.isMesh && MAP[o.name]) order.push(o); });
  const N = order.length, I = {};
  order.forEach((o, i) => { I[o.name] = i; });
  const pIdx = order.map((o) => (o.parent && I[o.parent.name] !== undefined ? I[o.parent.name] : -1));
  const restQ = [], restPos = [], bqInv = [], J0 = [], bones = [];
  for (const o of order) {
    const m = new THREE.Matrix4().multiplyMatrices(bodyInv, o.matrixWorld);
    restQ.push(new THREE.Quaternion().setFromRotationMatrix(m));
    restPos.push(o.position.clone());
    bones.push(bone[o.name]);
    bqInv.push(bone[o.name].getWorldQuaternion(new THREE.Quaternion()).invert());
    J0.push(new THREE.Vector3().setFromMatrixPosition(m));
  }
  const J = (n) => J0[I[n]];
  // the rest pose in body space on the (shared) geometry, once: the dissolve's noise field. Every mesh, the extras a subject hangs on its parts too
  const bakeRest = (o) => {
    const g = o.geometry;
    if (g.attributes.aRest) return;
    const m = new THREE.Matrix4().multiplyMatrices(bodyInv, o.matrixWorld), v = new THREE.Vector3();
    const p = g.attributes.position, a = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(a, i * 3);
    g.setAttribute('aRest', new THREE.BufferAttribute(a, 3));
  };
  body.traverse((o) => { if (o.isMesh) bakeRest(o); });

  const hips = bone.pelvis;
  const hipRest = hips.getWorldPosition(new THREE.Vector3());
  const scale = seg.pelvis.getWorldPosition(new THREE.Vector3()).y / hipRest.y;

  const mixer = new THREE.AnimationMixer(driver);
  const clip = (n) => motionGltf.animations.find((a) => a.name === n);
  const idleDur = clip('idle').duration;
  const act = {};
  for (const n of ['idle', 'walk', 'run']) {
    act[n] = mixer.clipAction(clip(n));
    act[n].play();
    act[n].setEffectiveWeight(n === 'idle' ? 1 : 0);
  }

  // measure each locomotion clip: where the left foot is furthest forward (phase 0) and its ground speed
  const footBone = byName.LeftFoot;
  const _v = new THREE.Vector3();
  const gait = {};
  for (const n of ['walk', 'run']) {
    const c = clip(n);
    let best = -1e9, bestT = 0, mn = 1e9, mx = -1e9;
    for (const k of Object.keys(act)) act[k].setEffectiveWeight(k === n ? 1 : 0);
    for (let i = 0; i < 64; i++) {
      const t = (i / 64) * c.duration;
      act[n].time = t;
      mixer.update(0);
      driverRoot.updateMatrixWorld(true);
      const fz = -(footBone.getWorldPosition(_v).z - hips.getWorldPosition(new THREE.Vector3()).z); // forward = -Z
      if (fz > best) { best = fz; bestT = t; }
      mn = Math.min(mn, fz); mx = Math.max(mx, fz);
    }
    // one cycle = two steps; a step covers the foot's fore-aft range
    gait[n] = { off: bestT / c.duration, speed: ((mx - mn) * 2 * scale) / c.duration, dur: c.duration };
  }
  for (const k of Object.keys(act)) act[k].setEffectiveWeight(k === 'idle' ? 1 : 0);

  // ── the procedural body ──
  const mLoc = [], fLoc = [], fAbs = [], jp = [], eul = [];
  for (let i = 0; i < N; i++) { mLoc.push(new THREE.Quaternion()); fLoc.push(new THREE.Quaternion()); fAbs.push(new THREE.Quaternion()); jp.push(new THREE.Vector3()); eul.push(new THREE.Vector3()); }
  const SPINE = ['pelvis', 'belly', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR'].map((n) => I[n]);
  const iPel = I.pelvis, iBelly = I.belly, iChest = I.chest, iNeck = I.neck, iHead = I.head, iShL = I.shoulderL, iShR = I.shoulderR;
  const sideL = Math.sign(J('arm_lowerL').x - J('arm_upperL').x) || -1; // the left arm points -X in T-pose
  const sL = sideL, sR = -sideL;
  const ID = new THREE.Quaternion();
  const basisInv = (x, yHint) => {
    const X = x.clone().normalize(), Y = yHint.clone().addScaledVector(X, -yHint.dot(X)).normalize(), Z = X.clone().cross(Y);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)).invert();
  };
  // a limb: upper, lower, end; bend = the side the middle joint goes when it folds (elbows back, knees forward)
  const limb = (s, up, lo, end, bend, endFwd, endN, relax) => ({
    s, iu: I[up], il: I[lo], ie: I[end], l1: J(up).distanceTo(J(lo)), l2: J(lo).distanceTo(J(end)),
    R0u: basisInv(J(lo).clone().sub(J(up)), bend), R0l: basisInv(J(end).clone().sub(J(lo)), bend), R0e: basisInv(endFwd, endN),
    bend: bend.clone(), relax, w: 0, len: 0, T: new THREE.Vector3(), P: new THREE.Vector3(), tw: 0, ew: 0, eq: new THREE.Quaternion(), rw: 0,
  });
  const rz = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
  const back = new THREE.Vector3(0, 0, 1), fore = new THREE.Vector3(0, 0, -1), down = new THREE.Vector3(0, -1, 0);
  // hands at rest: fingers along the arm, palms down; relaxed = a soft fold toward the palm
  const armL = limb(sL, 'arm_upperL', 'arm_lowerL', 'handL', back, new THREE.Vector3(sL, 0, 0), down, rz(-sL * 0.38));
  const armR = limb(sR, 'arm_upperR', 'arm_lowerR', 'handR', back, new THREE.Vector3(sR, 0, 0), down, rz(-sR * 0.38));
  const legL = limb(sL, 'leg_upperL', 'leg_lowerL', 'footL', fore, fore, down, new THREE.Quaternion());
  const legR = limb(sR, 'leg_upperR', 'leg_lowerR', 'footR', fore, fore, down, new THREE.Quaternion());
  const LIMBS = [armL, armR, legL, legR], ARMS = [armL, armR], LEGS = [legL, legR];

  const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _m = new THREE.Matrix4();
  const pelOff = new THREE.Vector3(), _qh = new THREE.Quaternion();

  // a target for a limb's end joint (wrist / ankle): (x,y,z) in frame f (-1 = body space; else that part's frame, around its joint),
  // the middle joint pushed toward the pole (body space), the forearm turned by tw. x is given for the right side and mirrored.
  function reach(L, w, f, x, y, z, px, py, pz, tw = 0) {
    if (w <= 1e-4) return;
    _a.set(x * L.s, y, z);
    if (f >= 0) _a.applyQuaternion(fAbs[f]).add(jp[f]);
    L.T.addScaledVector(_a, w);
    // the reach (distance from the limb's root) blends on its own: averaged targets would fold the limb
    const pu = pIdx[L.iu];
    L.len += w * _b.copy(restPos[L.iu]).applyQuaternion(fAbs[pu]).add(jp[pu]).distanceTo(_a);
    L.P.x += px * L.s * w; L.P.y += py * w; L.P.z += pz * w;
    L.tw += tw * w; L.w += w;
  }
  // the end's orientation from two directions in body space (x mirrored): fingers/toes, palm/sole
  function orient(L, w, ax, ay, az, bx, by, bz) {
    if (w <= 1e-4) return;
    _a.set(ax * L.s, ay, az).normalize(); _b.set(bx * L.s, by, bz); _b.addScaledVector(_a, -_b.dot(_a)).normalize(); _c.crossVectors(_a, _b);
    _q.setFromRotationMatrix(_m.makeBasis(_a, _b, _c)).multiply(L.R0e);
    L.ew += w;
    if (L.ew === w) L.eq.copy(_q); else L.eq.slerp(_q, w / L.ew);
  }
  const relaxEnd = (L, w) => { L.rw += w; };

  // two-bone IK, then a blend with the capture; writes fAbs/fLoc/jp for the three parts
  const _A = new THREE.Vector3(), _T = new THREE.Vector3(), _E = new THREE.Vector3(), _P = new THREE.Vector3();
  const qU = new THREE.Quaternion(), qL = new THREE.Quaternion(), qE = new THREE.Quaternion();
  function solveLimb(L) {
    const pu = pIdx[L.iu];
    _A.copy(restPos[L.iu]).applyQuaternion(fAbs[pu]).add(jp[pu]);
    jp[L.iu].copy(_A);
    const w = Math.min(1, L.w);
    // the capture's chain, riding on whatever the spine became
    fAbs[L.iu].multiplyQuaternions(fAbs[pu], mLoc[L.iu]);
    fAbs[L.il].multiplyQuaternions(fAbs[L.iu], mLoc[L.il]);
    fAbs[L.ie].multiplyQuaternions(fAbs[L.il], mLoc[L.ie]);
    if (w > 1e-3) {
      _T.copy(L.T).divideScalar(L.w);
      _P.copy(L.P).divideScalar(L.w);
      const tw = L.tw / L.w;
      _d.copy(_T).sub(_A);
      _d.normalize();
      let dist = L.len / L.w;
      dist = Math.min(Math.max(dist, Math.abs(L.l1 - L.l2) + 0.02), (L.l1 + L.l2) * 0.999);
      _P.addScaledVector(_d, -_P.dot(_d));
      if (_P.lengthSq() < 1e-6) _P.copy(L.bend).addScaledVector(_d, -L.bend.dot(_d));
      _P.normalize();
      const a = (L.l1 * L.l1 + dist * dist - L.l2 * L.l2) / (2 * dist), h = Math.sqrt(Math.max(0, L.l1 * L.l1 - a * a));
      _E.copy(_A).addScaledVector(_d, a).addScaledVector(_P, h);
      _n.crossVectors(_d, _P).normalize();
      _a.copy(_E).sub(_A).normalize();                           // upper
      _b.crossVectors(_n, _a);
      qU.setFromRotationMatrix(_m.makeBasis(_a, _b, _n)).multiply(L.R0u);
      _a.copy(_A).addScaledVector(_d, dist).sub(_E).normalize(); // lower
      _b.crossVectors(_n, _a);
      qL.setFromRotationMatrix(_m.makeBasis(_a, _b, _n)).multiply(L.R0l);
      if (tw) qL.premultiply(_q.setFromAxisAngle(_a, tw * L.s));
      qE.multiplyQuaternions(qL, L.relax);
      if (L.ew > 0) qE.slerp(L.eq, L.ew / (L.ew + L.rw));
      fAbs[L.iu].slerp(qU, w);
      fAbs[L.il].slerp(qL, w);
      fAbs[L.ie].slerp(qE, w);
    }
    fLoc[L.iu].copy(fAbs[pu]).invert().multiply(fAbs[L.iu]);
    fLoc[L.il].copy(fAbs[L.iu]).invert().multiply(fAbs[L.il]);
    fLoc[L.ie].copy(fAbs[L.il]).invert().multiply(fAbs[L.ie]);
    L.w = 0; L.len = 0; L.T.set(0, 0, 0); L.P.set(0, 0, 0); L.tw = 0; L.ew = 0; L.rw = 0;
  }

  // springs on the upper body: the weight that follows. [Hz, damping ratio]; implicit, stable at any dt
  const SPR = { belly: [7, 0.8], chest: [6, 0.7], neck: [5, 0.8], head: [4, 0.75], shoulderL: [7, 0.7], shoulderR: [7, 0.7],
    arm_upperL: [6.5, 0.6], arm_upperR: [6.5, 0.6], arm_lowerL: [7, 0.5], arm_lowerR: [7, 0.5], handL: [5.5, 0.42], handR: [5.5, 0.42] };
  const spring = order.map((o) => (SPR[o.name] ? { f: SPR[o.name][0], z: SPR[o.name][1], q: new THREE.Quaternion(), v: new THREE.Vector3() } : null));
  let springInit = false;
  function springStep(s, target, dt, stiff) {
    const w0 = 2 * Math.PI * s.f * stiff, K = w0 * w0, D = 2 * s.z * w0;
    _q.copy(s.q).invert().premultiply(target); // target * q⁻¹
    if (_q.w < 0) { _q.x = -_q.x; _q.y = -_q.y; _q.z = -_q.z; _q.w = -_q.w; }
    const sn = Math.sqrt(Math.max(0, 1 - _q.w * _q.w)), k = sn < 1e-6 ? 2 : (2 * Math.acos(Math.min(1, _q.w))) / sn;
    _a.set(_q.x * k, _q.y * k, _q.z * k);
    s.v.addScaledVector(_a, dt * K).divideScalar(1 + dt * D + dt * dt * K);
    const vl = s.v.length();
    if (vl * dt > 1e-7) s.q.premultiply(_q.setFromAxisAngle(_b.copy(s.v).divideScalar(vl), vl * dt));
    s.q.normalize();
  }

  // climbing grips: each hand and foot holds a point on the wall (a world height) for half a cycle, then reaches for the next
  const grip = (off, lo, hi) => ({ off, lo, hi, anch: false, aw: 0, y: (lo + hi) / 2, rel: 0, s0: 0, p: 0 });
  const G = { hL: grip(0, 1.3, 2.08), hR: grip(0.5, 1.3, 2.08), fL: grip(0.5, 0.1, 0.62), fR: grip(0, 0.1, 0.62) };
  const GRIPS = [G.hL, G.hR, G.fL, G.fR], HANDS = [G.hL, G.hR], FEET = [G.fL, G.fR];
  let cPrev = 0, cDir = 1, gripOn = false, dPrev = 0;
  function gripStep(g, c, rootY, k, flip) {
    const u = (c + g.off) % 1, anch = u < 0.5, s = (u - 0.5) * 2;
    if (anch !== g.anch) {
      if (anch) g.aw = rootY + g.y * k;
      else { g.rel = g.y; g.s0 = cDir > 0 ? 0 : 1; }
      g.anch = anch;
    } else if (!anch && flip) { g.rel = g.y; g.s0 = s; }
    if (anch) {
      const y = (g.aw - rootY) / k;
      g.y = Math.min(Math.max(y, g.lo), g.hi);
      if (y !== g.y) g.aw = rootY + g.y * k; // past the limb's reach the grip slides
      g.p = 0;
    } else {
      const p = clamp01(cDir > 0 ? (s - g.s0) / (1 - g.s0 + 1e-4) : (g.s0 - s) / (g.s0 + 1e-4));
      // a fast reach that slows into the catch
      g.y = mix(g.rel, cDir > 0 ? g.hi : g.lo, 1 - (1 - p) * (1 - p) * (1 - p));
      g.p = p;
    }
  }

  // ── the gait ── lengths in body metres, places in the world. phase runs 0..1 over two steps: the left foot lands at 0, the right at 0.5
  const H0 = J('footL').y, TOE = 0.165, HEEL = 0.06, LEG = legL.l1 + legL.l2; // the boot is rigid: it rolls over its heel and its toe
  const lin = (x, K, V) => { if (x <= K[0]) return V[0]; for (let i = 1; i < K.length; i++) if (x <= K[i]) return mix(V[i - 1], V[i], (x - K[i - 1]) / (K[i] - K[i - 1])); return V[V.length - 1]; };
  // by speed (m/s, scale taken out): steps a minute, and the part of the cycle a foot stays down
  const G_SP = [0, 0.7, 1.3, 2.0, 2.8, 4.35, 6], G_SPM = [70, 90, 106, 128, 143, 160, 172], G_DUTY = [0.72, 0.65, 0.62, 0.50, 0.38, 0.275, 0.24];
  // p = the ankle's shadow on the ground when the foot is flat; q = where it left; pit = the foot's pitch (+ = heel up)
  const mkFoot = (L, off, hz) => ({ L, off, hz, on: true, s: 1, d0: 0.6, rate: 2, p: new THREE.Vector3(), q: new THREE.Vector3(), yaw: 0, yq: 0, over: false, sl: 0, slq: 0, pit: 0, pq: 0, lift: 0, a: new THREE.Vector3(), t: new THREE.Vector3(), n: new THREE.Vector3() });
  const FT = [mkFoot(legL, 0, -0.04), mkFoot(legR, 0.5, 0.05)];
  const falls = { n: 0, at: new THREE.Vector3(), v: 0, brake: 0, side: 1 }; // the last footfall, for the sound, the dust and the camera
  const V = new THREE.Vector3(), AC = new THREE.Vector3(), last = new THREE.Vector3(), _g = new THREE.Vector3(), _t = new THREE.Vector3(), _bq = new THREE.Quaternion();
  let seen = false, fresh = true, going = false, yawV = 0, drop = 0, rel = 0, rise = 0, up = 0, kr = 0, kw = 0, hill = 0, ground = null, af = 0, ar = 0;
  const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const under = (x, z) => { const y = root.position.y, g = ground ? ground(x, y, z) : null; return g === null || Math.abs(g - y) > 1.3 ? y : g; };
  // where a foot goes: under the body as it will be in tr seconds, ahead along the way it moves; braking reaches further out, a turn plants outside it
  function footfall(F, tr, stance, out) {
    const k = root.scale.y || 1, P = root.position, v = Math.hypot(V.x, V.z), yaw = root.rotation.y + clampR(yawV * tr, 0.7);
    const dx = v > 0.15 ? V.x / v : -Math.sin(yaw), dz = v > 0.15 ? V.z / v : -Math.cos(yaw), along = AC.x * dx + AC.z * dz;
    let ahead = v * stance * mix(0.37, 0.29, kr) - along * 0.028;
    ahead = clampR(ahead, 0.42 * k) * (1 - 0.35 * Math.max(0, hill));
    const h = tr * tr * 0.5, rx = Math.cos(yaw), rz = -Math.sin(yaw), side = mix(0.115, mix(0.075, 0.05, kr), kw) * F.L.s * k - clampR((AC.x * rx + AC.z * rz) * 0.016, 0.07 * k) * kw, fz = F.hz * k * (1 - kw);
    const lat = (dx * rx + dz * rz) * ahead, cut = clampR(lat, 0.07 * k) - lat; // the way it moves and the way it faces part in a turn: the legs do not splay after it
    out.set(P.x + V.x * tr + AC.x * h + dx * ahead + rx * (side + cut) + Math.sin(yaw) * fz, 0, P.z + V.z * tr + AC.z * h + dz * ahead + rz * (side + cut) + Math.cos(yaw) * fz);
    out.y = under(out.x, out.z);
    return yaw - F.L.s * mix(0.13, 0.05, kw); // toes a little out
  }
  const clampR = (x, m) => (x < -m ? -m : x > m ? m : x);
  function slopeAt(p, yaw) { // the ground's pitch along the foot; an edge is not a slope
    if (!ground) return 0;
    const k = root.scale.y || 1, d = 0.2 * k, up = under(p.x - Math.sin(yaw) * d, p.z - Math.cos(yaw) * d) - p.y;
    return Math.abs(up) > d * 1.4 ? 0 : Math.atan2(up, d);
  }
  function plant(F, loud) {
    F.on = true; F.s = 1; F.lift = 0; F.over = false;
    if (loud) { falls.n++; falls.at.copy(F.p); falls.v = Math.hypot(V.x, V.z); falls.brake = falls.v > 0.2 ? -(AC.x * V.x + AC.z * V.z) / falls.v : 0; falls.side = F.L.s; }
  }
  function lift(F, d) { F.on = false; F.s = 0; F.d0 = d; F.q.copy(F.p); F.yq = F.yaw; F.slq = F.sl; F.pq = F.pit; }
  // the boot's ankle, toe and sole directions in body space, from its place, pitch and lift
  function place(F, pit) {
    const k = root.scale.y || 1, sl = F.sl, cy = Math.cos(F.yaw), sy = Math.sin(F.yaw), c = Math.cos(pit), s = Math.sin(pit), cs = Math.cos(sl), ss = Math.sin(sl);
    // f = along the ground, u = off it; toe = f cos - u sin, up = u cos + f sin
    const fx = -sy * cs, fy = ss, fz = -cy * cs, ux = sy * ss, uy = cs, uz = cy * ss;
    F.t.set(fx * c - ux * s, fy * c - uy * s, fz * c - uz * s);
    F.n.set(-ux * c - fx * s, -uy * c - fy * s, -uz * c - fz * s);
    const pv = pit > 0 ? TOE : -HEEL;
    F.a.set(fx * pv, fy * pv + F.lift, fz * pv).addScaledVector(F.t, -pv).addScaledVector(F.n, -H0).multiplyScalar(k).add(F.p).sub(root.position).divideScalar(k);
    F.a.applyQuaternion(_bq); F.t.applyQuaternion(_bq); F.n.applyQuaternion(_bq);
  }
  // one frame of the feet; sp = the speed the caller gives, V = what the root really did
  function gaitStep(dt, sp, own) {
    const P = root.position, k = root.scale.y || 1, yaw = root.rotation.y;
    _g.copy(P).sub(last); last.copy(P);
    if (!seen || Math.hypot(_g.x, _g.z) > 1.2 || Math.abs(_g.y) > 1.6) { seen = true; fresh = true; V.set(0, 0, 0); AC.set(0, 0, 0); rise = up = 0; yawV = 0; lastYaw = yaw; }
    else if (dt > 1e-4) {
      _t.copy(V); const a = Math.min(1, dt * 30);
      V.x += (_g.x / dt - V.x) * a; V.z += (_g.z / dt - V.z) * a;
      const b = Math.min(1, dt * 9); AC.x += ((V.x - _t.x) / dt - AC.x) * b; AC.z += ((V.z - _t.z) / dt - AC.z) * b;
      const al = Math.hypot(AC.x, AC.z); if (al > 8) { AC.x *= 8 / al; AC.z *= 8 / al; }
      yawV += (wrapA(yaw - lastYaw) / dt - yawV) * Math.min(1, dt * 14); lastYaw = yaw;
      // a step up is climbed by the legs, not by the floor: the body follows the ground's height (and keeps up with a steady slope)
      if (own) rise = up = 0; else { up += (_g.y / dt - up) * Math.min(1, dt * 5); rise -= (_g.y - up * dt) / k; rise *= Math.exp(-dt * 9); rise = clampR(rise, 0.45); }
      const hv = Math.hypot(V.x, V.z); hill += ((own || hv < 0.3 ? 0 : clampR(up / hv, 1)) - hill) * Math.min(1, dt * 6); // the slope along the way: + climbs
    }
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    af = (-AC.x * sy - AC.z * cy) / k; ar = (AC.x * cy - AC.z * sy) / k;
    // pushing off or braking, the steps come quicker than the speed alone would ask
    const spm = lin(sp + Math.min(Math.hypot(af, ar), 5) * 0.24 * kw, G_SP, G_SPM) * (1 + 0.3 * Math.abs(hill)), duty = lin(sp, G_SP, G_DUTY) * (1 + (hill > 0 ? 0.25 : 0.12) * hill), T = 120 / spm;
    if (own) { fresh = true; phase = (phase + dt / T * 0.5) % 1; return; } // off the ground: the poses have the legs
    const move = going ? sp > 0.12 : sp > 0.16;
    if (fresh) {
      // back on the ground: moving, the left foot has just come down and the right is on its way; still, both are where the landing put them
      fresh = false; going = move;
      const L = FT[0], R = FT[1];
      if (move) { phase = 0.01; L.yaw = footfall(L, 0, duty * T, L.p); L.sl = slopeAt(L.p, L.yaw); L.pit = 0; plant(L, false);
        R.yaw = footfall(R, 0, 0, R.p); R.p.addScaledVector(V, -0.5 * duty * T); R.pit = 0.6; lift(R, 0.35); }
      else for (const F of FT) { F.yaw = footfall(F, 0, 0, F.p); F.sl = slopeAt(F.p, F.yaw); F.pit = 0; plant(F, false); }
    }
    if (move && !going) {
      // setting off: a foot already in the air carries on; else the one further back goes first
      const back = (F) => (F.p.x - P.x) * -sy + (F.p.z - P.z) * -cy, i = !FT[0].on ? 0 : !FT[1].on ? 1 : back(FT[0]) < back(FT[1]) ? 0 : 1, F = FT[i];
      if (F.on) lift(F, duty);
      F.d0 = duty; phase = (duty + F.s * (1 - duty) - F.off + 1) % 1;
    }
    going = move;
    if (move) phase = (phase + dt / T) % 1;
    for (const F of FT) {
      const lp = (phase + F.off) % 1;
      if (move) {
        // its time is up, or the body has left it behind: the toe lets go
        if (F.on && ((lp > duty && lp < 0.97) || (F.over && lp > 0.2 && lp < 0.97))) lift(F, Math.min(duty, lp));
        else if (!F.on && lp < 0.5 && lp < F.d0) { F.yaw = footfall(F, -lp * T, duty * T, _g); F.p.copy(_g); plant(F, true); } // where it was already reaching for, whatever part of a frame has gone by
        if (!F.on) { F.s = clamp01((lp - F.d0) / (1 - F.d0)); F.rate = 1 / ((1 - F.d0) * T); }
      } else if (!F.on) { F.s = Math.min(1, F.s + dt * Math.max(F.rate, 1.9)); if (F.s >= 1) plant(F, true); }
      if (!F.on) {
        const yT = footfall(F, move ? (1 - F.s) * (1 - F.d0) * T : 0, duty * T, _g), s = F.s, e = s * s * (3 - 2 * s);
        // on the run the foot is thrown through; late, it comes down on a place that no longer moves
        F.p.lerpVectors(F.q, _g, e);
        F.yaw = F.yq + wrapA(yT - F.yq) * e; F.sl = mix(F.slq, slopeAt(_g, yT), e);
        const far = clamp01(F.q.distanceTo(_g) / (0.5 * k)), top = mix(0.05, 0.125, kr) * mix(0.5, 1, far) * Math.max(0.4, 1 + 0.6 * Math.min(0, hill)) + Math.max(0, (_g.y - F.q.y) / k) * 0.12;
        const t = (s - 0.4) / 0.6; F.lift = top * (s < 0.4 ? Math.sin(s * 3.927) : 1 - Math.pow(t, 3.2)); // up at once, down late: it does not drag, and it comes down on the spot
        const pk = Math.max(F.pq, mix(0.72, 1.12, kr) * kw * far * Math.max(0.1, 1 + 0.8 * Math.min(0, hill))), toe = -(mix(0.17, 0.06, kr) + 0.3 * Math.max(0, -hill)) * kw * far; // toe up into the heel strike
        F.pit = s < 0.22 ? mix(F.pq, pk, sstep(0, 0.22, s)) : mix(pk, toe, sstep(0.18, mix(0.78, 0.86, kr), s));
      } else {
        if (!ground) F.p.y = P.y;
        const u = move ? lp / duty : 0, toe = F.pit < 0 ? F.pit * Math.exp(-dt * 26) : 0;
        F.pit = Math.max(toe, move ? mix(0.62, 0.9, kr) * kw * (1 + 0.5 * Math.min(0, hill)) * sstep(0.52, 1.04, u) : F.pit * Math.exp(-dt * 7));
        if (F.pit <= 0) F.pit = toe;
      }
    }
    if (!move && FT[0].on && FT[1].on) { // standing: a foot left behind, or turned away from the body, is brought back; one at a time
      let worst = null, wd = 0.1;
      for (const F of FT) { const y = footfall(F, 0, 0, _g), d = Math.hypot(_g.x - F.p.x, _g.z - F.p.z) / k + Math.max(0, Math.abs(wrapA(y - F.yaw)) - 0.25) * 0.35; if (d > wd) { wd = d; worst = F; } }
      if (worst) { lift(worst, 0.6); worst.rate = 2; }
    }
  }

  const cape = seg.cape ? makeCape(seg.cape, root, seg) : null; // cloth, if the subject wears it
  let phase = 0, sp = 0, leanP = 0, leanR = 0, brk = 0, lastYaw = 0;
  const w = { idle: 1, walk: 0, run: 0 };
  let jumpK = 0, lead = legL, trail = legR; // a jump on the run: the standing leg pushes long behind, the other knee drives up
  let A = 0, C = 0, Cr = 0, vyS = 0, LANDK = 0;
  let samp = null;

  return {
    root, visor, gait, cape,
    get phase() { return phase; }, // 0..1 over two steps: feet land at 0 and 0.5
    get hill() { return hill; }, // tan of the slope it is walking, + up
    falls, // .n goes up on every footfall, on the frame it lands; .at where, .v the speed, .brake how hard it slows
    // speed in m/s (already divided by the hero's scale); t = time; o = the contract's options (all optional)
    animate(speed, dt, t, o = {}) {
      dt = Math.min(dt, 0.05);
      // airborne, the stride is held (main passes 0 in the air): a landing on the run rolls on instead of planting
      if ((o.air ?? 0) > 0.5 && (o.climb ?? 0) === 0) speed = Math.max(speed, sp);
      // ── the feet, then the capture at their pace ──
      sp += (speed - sp) * Math.min(1, dt * 14);
      ground = o.ground ?? null;
      const own = (o.air ?? 0) > 0.5 || (o.climb ?? 0) > 0.5;
      kw += (sstep(0.08, 0.9, sp) - kw) * Math.min(1, dt * 10); kr += (sstep(1.7, 3.3, sp) - kr) * Math.min(1, dt * 8);
      gaitStep(dt, sp, own);
      w.idle = 1 - kw; w.walk = kw * (1 - kr); w.run = kw * kr;
      act.walk.time = ((phase + gait.walk.off) % 1) * gait.walk.dur;
      act.run.time = ((phase + gait.run.off) % 1) * gait.run.dur;
      act.idle.time = (t * 0.9) % idleDur;
      for (const k in w) act[k].setEffectiveWeight(w[k]);
      mixer.update(0);
      driverRoot.updateMatrixWorld(true);
      for (let i = 0; i < N; i++) bones[i].getWorldQuaternion(fAbs[i]).multiply(bqInv[i]).multiply(restQ[i]); // capture, body space
      for (let i = N - 1; i >= 0; i--) {
        const p = pIdx[i];
        if (p < 0) mLoc[i].copy(fAbs[i]); else mLoc[i].copy(fAbs[p]).invert().multiply(fAbs[i]);
      }

      // ── inputs: air / climb / crouch are states (smoothed here); prep / land / dyno / throw / climbPhase are progress ──
      const air = o.air ?? 0, vy = o.vy ?? 0, prep = o.prep ?? 0, land = o.land ?? 0, climb = o.climb ?? 0;
      const dyno = o.dyno ?? 0, thr = o.throw ?? 0;
      if (land > 0) LANDK = o.landK ?? LANDK;
      if (air <= 0.5) { jumpK = sstep(1.8, 4, sp); const b = FT[0].on !== FT[1].on ? FT[1].on : FT[1].a.z > FT[0].a.z; lead = b ? legL : legR; trail = b ? legR : legL; }
      A += (air - A) * Math.min(1, dt * (air > A ? 22 : 12));
      C += (climb - C) * Math.min(1, dt * 9);
      Cr += ((land > 0 ? 0 : o.crouch ?? 0) - Cr) * Math.min(1, dt * 12); // main's impact crouch would stack on the landing
      vyS += (vy - vyS) * Math.min(1, dt * 14);
      const P = Math.sin(clamp01(prep) * Math.PI / 2);
      // airborne: rising (explosive extension), the apex (floating), falling (reaching for the ground)
      const up = sstep(1.5, 6.5, vyS) * A, fall = sstep(1, 6, -vyS) * A, apex = Math.max(0, A - up - fall);
      // landing: seconds since touchdown; the compression, or (hard) the kneel and the slow rise
      const hard = sstep(0.45, 0.8, LANDK), dur = LANDK > 0.6 ? 1.1 : 0.6, ts = (1 - land) * dur;
      const wl = land > 0 ? 1 - sstep(0.7, 1, ts / dur) : 0;
      const comp = land > 0 ? sstep(0, 0.1, ts) * (1 - sstep(0.12, dur * 0.95, ts)) * (0.35 + 0.65 * LANDK) : 0;
      const kneel = land > 0 ? sstep(0, 0.14, ts) * (1 - sstep(0.46, 1.02, ts)) : 0;
      const ws = wl * (1 - hard), wh = wl * hard;
      // landing on the run: the legs roll on into the stride (planted feet would slide); the body still takes the hit
      const roll = 1 - sstep(0.6, 2.4, sp);
      const dW = C * (dyno > 0 && dyno < 1 ? sstep(0, 0.04, dyno) * (1 - sstep(0.84, 1, dyno)) : 0), cW = C - dW;
      const tW = thr > 0 && thr < 1 ? sstep(0, 0.1, thr) * (1 - sstep(0.78, 1, thr)) : 0;
      const fl = Math.min(1, A + wl * (0.5 + 0.5 * roll) + C + P + Cr * 0.8); // poses that own the spine: the capture's sway goes
      const free = 1 - fl;

      // the whole body leans about its feet: into the push, back against the brake, into the turn
      leanP += (clampR(af * (af < 0 ? 0.03 : 0.034), 0.19) - leanP) * Math.min(1, dt * 7);
      leanR += (clampR(ar * 0.045, 0.3) - leanR) * Math.min(1, dt * 6);
      brk += (clamp01(-af / 4.2) * sstep(0.3, 1.6, sp) - brk) * Math.min(1, dt * 7); // the brake throws the trunk back
      const bodyPitch = -(leanP + kw * clampR(hill, 0.7) * (hill > 0 ? 0.34 : 0.26)) * free; // into the hill; back, going down
      body.rotation.set(bodyPitch, 0, -leanR * free);
      _bq.setFromAxisAngle(_a.set(0, 1, 0), root.rotation.y).multiply(body.quaternion).invert(); // world → body

      // ── spine (local euler offsets per segment: x pitch (+ = back), y yaw (+ = left), z roll) ──
      for (const i of SPINE) eul[i].set(0, 0, 0);
      pelOff.set(0, 0, 0);
      // locomotion. The pelvis is lowest where the weight is taken (walking, both feet down; running, mid-stance) and the leg drives it back up;
      // it rides over the standing leg, drops the other side, and turns with the stride; the shoulders answer it; the trunk leans with the speed
      const cyc2 = Math.cos(phase * Math.PI * 2), over = Math.sin((phase - 0.05) * Math.PI * 2), mv = kw * free;
      const low = Math.cos((phase - mix(0.06, 0.165, kr)) * Math.PI * 4 - 0.35 * Math.sin((phase - mix(0.06, 0.165, kr)) * Math.PI * 4) * kr);
      pelOff.y -= (mix(0.021, 0.062, kr) + mix(0.019, 0.036, kr) * low) * mv + 0.012 * free * (1 - 0.8 * w.walk);
      pelOff.x += sL * mix(0.026, 0.012, kr) * over * mv;
      pelOff.z -= mix(0.012, 0.008, kr) * Math.sin((phase - 0.06) * Math.PI * 4) * mv;
      eul[iPel].z += sL * mix(0.05, 0.06, kr) * over * mv; eul[iChest].z -= sL * mix(0.045, 0.05, kr) * over * mv;
      eul[iPel].y -= mix(0.03, 0.09, kr) * cyc2 * mv; eul[iChest].y += mix(0.09, 0.2, kr) * cyc2 * mv;
      const trunk = (mix(0.15, 0.13, kr) - 0.05 * kr * low) * mv, bk = brk * free;
      eul[iPel].x += -trunk * 0.4 + bk * 0.06; eul[iBelly].x += -trunk * 0.3 + bk * 0.1; eul[iChest].x += -trunk * 0.3 + bk * 0.1;
      // standing: breath, and the weight going from one leg to the other
      { const q = free * w.idle, b = Math.sin(t * 1.3), s = Math.sin(t * 0.41) * 0.7 + Math.sin(t * 0.23 + 1) * 0.5;
        eul[iChest].x += b * 0.013 * q; eul[iShL].z -= sL * b * 0.012 * q; eul[iShR].z -= sR * b * 0.012 * q; eul[iHead].x -= b * 0.008 * q;
        pelOff.x += 0.016 * s * q; eul[iPel].z += 0.016 * s * q; eul[iChest].z -= 0.02 * s * q; eul[iPel].y += 0.012 * s * q; }
      // anticipation: sink, hips back, chest over the knees, arms swung back (they will throw the body up)
      if (P > 0) {
        pelOff.y -= 0.22 * P; pelOff.z += 0.07 * P;
        eul[iPel].x -= 0.3 * P; eul[iBelly].x -= 0.12 * P; eul[iChest].x -= 0.1 * P; eul[iHead].x += 0.38 * P;
      }
      if (up > 0) { eul[iPel].x += 0.04 * up; eul[iChest].x += 0.12 * up; eul[iHead].x += 0.12 * up; eul[iShL].z += sL * 0.25 * up; eul[iShR].z += sR * 0.25 * up; }
      if (apex > 0) { eul[iPel].x -= 0.06 * apex; eul[iChest].x += 0.1 * apex; eul[iHead].x += 0.05 * apex; }
      if (fall > 0) { eul[iPel].x -= 0.04 * fall; eul[iChest].x -= 0.1 * fall; eul[iHead].x -= 0.22 * fall; }
      // soft landing / crouch: knees take it, the chest folds a little, eyes stay up
      const cs = Math.max(comp * ws, Cr * 0.8);
      if (cs > 0) {
        pelOff.y -= 0.3 * cs * (0.35 + 0.65 * roll); pelOff.z += 0.06 * cs;
        eul[iPel].x -= 0.28 * cs; eul[iBelly].x -= 0.12 * cs; eul[iChest].x -= 0.12 * cs; eul[iHead].x += 0.3 * cs;
      }
      // hard landing: one knee to the ground, a hand to the floor, the other arm open behind; the head rises first
      if (wh > 0) {
        const kk = kneel * wh, look = sstep(0.28, 0.62, ts) * kk;
        pelOff.y -= 0.52 * kk; pelOff.z += 0.06 * kk;
        eul[iPel].x -= 0.3 * kk; eul[iBelly].x -= 0.22 * kk; eul[iChest].x -= 0.24 * kk; eul[iChest].y += 0.1 * kk;
        eul[iHead].x += 0.15 * kk + 0.45 * look; eul[iNeck].x += 0.15 * look;
        const pre = wh * (1 - sstep(0, 0.1, ts)); // before the kneel lands, the falling pose carries on
        eul[iChest].x -= 0.1 * pre; eul[iHead].x -= 0.2 * pre;
      }
      // climbing: chest to the wall, the shoulders rock with the reach, the head looks for the next hold
      if (cW > 0) {
        const c = o.climbPhase ?? 0, cc = Math.cos(c * Math.PI * 2), ss = Math.sin(c * Math.PI * 2);
        pelOff.z -= 0.06 * cW; pelOff.x += sL * 0.03 * ss * cW;
        eul[iPel].x += 0.06 * cW; eul[iPel].z += 0.05 * ss * cW;
        eul[iChest].x -= 0.04 * cW; eul[iChest].z += sL * 0.1 * cc * cW; eul[iChest].y -= sL * 0.08 * cc * cW;
        eul[iHead].x += 0.32 * cW; eul[iHead].y += sL * 0.12 * cc * cW;
        eul[iShL].z += sL * 0.18 * clamp01(0.5 + 0.5 * cc) * cW; eul[iShR].z += sR * 0.18 * clamp01(0.5 - 0.5 * cc) * cW;
      }
      // the dyno: coil (sink, knees up, chest in), then everything goes up
      const coil = dyno < 0.25 ? sstep(0, 0.22, dyno) : 1 - sstep(0.25, 0.32, dyno);
      const fly = dyno >= 0.25 ? sstep(0.25, 0.33, dyno) * (1 - sstep(0.8, 0.92, dyno)) : 0;
      if (dW > 0) {
        pelOff.z += 0.04 * coil * dW; pelOff.y -= 0.1 * coil * dW;
        eul[iPel].x -= 0.1 * coil * dW; eul[iChest].x += (-0.18 * coil + 0.14 * fly) * dW; eul[iHead].x += (0.35 + 0.15 * fly) * dW;
        eul[iShL].z += sL * 0.3 * fly * dW; eul[iShR].z += sR * 0.3 * fly * dW;
      }
      // the throw: hips, then chest, then the arm
      if (tW > 0) {
        const py = key(thr, TH.kp, TH.pelYaw), cy = key(thr, TH.kc, TH.chYaw);
        eul[iPel].y += py * tW; pelOff.y += key(thr, TH.kp, TH.pelY) * tW;
        eul[iBelly].y += cy * 0.35 * tW; eul[iChest].y += cy * 0.65 * tW;
        eul[iChest].x += key(thr, TH.kc, TH.chPitch) * tW; eul[iChest].z += key(thr, TH.kc, TH.chRoll) * tW;
        eul[iHead].y -= (py + cy) * 0.8 * tW; // the eyes stay on the target
        eul[iShR].z += sR * 0.25 * sstep(0.2, 0.42, thr) * (1 - sstep(0.47, 0.6, thr)) * tW;
      }
      // standing, the capture's own sway
      hips.getWorldPosition(_v).sub(hipRest).multiplyScalar(scale);
      pelOff.x += _v.x * free * w.idle; pelOff.y += _v.y * free * w.idle + rise;
      for (const i of SPINE) {
        const p = pIdx[i];
        _e.set(eul[i].x, eul[i].y, eul[i].z);
        fLoc[i].slerpQuaternions(mLoc[i], ID, i === iShL || i === iShR || i === iHead || i === iNeck ? fl * 0.6 : fl).premultiply(_q.setFromEuler(_e));
        if (p < 0) { fAbs[i].copy(fLoc[i]); jp[i].copy(restPos[i]).add(pelOff); }
        else {
          fAbs[i].multiplyQuaternions(fAbs[p], fLoc[i]); jp[i].copy(restPos[i]).applyQuaternion(fAbs[p]).add(jp[p]);
          if (i === iHead && mv > 0.01) { // the head stays level and looks where it goes, whatever works under it
            _q.copy(body.quaternion).invert().multiply(_qh.setFromAxisAngle(_a.set(1, 0, 0), -0.05 * mv));
            fAbs[i].slerp(_q, 0.8 * mv); fLoc[i].copy(fAbs[p]).invert().multiply(fAbs[i]);
          }
        }
      }
      // the legs carry it: a planted foot the leg cannot reach first lifts its heel, then brings the pelvis down
      const legs = clamp01(1 - A - C - wh);
      let need = 0;
      for (const F of FT) {
        const L = F.L;
        _P.copy(restPos[L.iu]).applyQuaternion(fAbs[iPel]).add(jp[iPel]);
        place(F, F.pit);
        const due = F.on ? 1 : sstep(0.45, 0.95, F.s); // a foot about to land already asks for its height: the body falls into the step
        if (due <= 0) continue;
        const max = LEG * mix(0.991, 0.985, kr);
        if (F.on && going && F.a.z - _P.z > 0.06 && F.a.distanceTo(_P) > max) {
          let lo = Math.max(F.pit, 0), hi = 0.88; // past that the ankle comes down again
          for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; place(F, m); if (F.a.distanceTo(_P) > max) lo = m; else hi = m; }
          F.pit = hi; place(F, hi);
        }
        const hx = Math.hypot(F.a.x - _P.x, F.a.z - _P.z), v = _P.y - F.a.y - Math.sqrt(Math.max(max * max - hx * hx, 0.09));
        F.over = v > 0.075 && (F.a.z - _P.z) > 0.1;
        if (v * due > need) need = v * due;
      }
      need = Math.min(need, 0.16 + 0.22 * Math.abs(hill)) * legs;
      if (need > drop) { drop += (need - drop) * Math.min(1, dt * 28); rel = 0; } else { rel = Math.min(rel + dt * 70, 13); drop = need + (drop - need) * Math.exp(-dt * rel); } // it rises again from rest, pushed
      if (drop > 1e-4) { pelOff.y -= drop; for (const i of SPINE) jp[i].y -= drop; }

      // a heavy runner carries the arms lower and longer than the capture's tight pump
      // and a walker lets them hang: the elbow stays soft, the swing comes from the shoulder
      { const k = 0.5 * w.walk + 0.34 * w.run; if (k > 0.01) { mLoc[armL.il].slerp(ID, k); mLoc[armR.il].slerp(ID, k); } }
      { const a = mix(0.27, 0.3, kr) * Math.cos((phase - 0.03) * Math.PI * 2) * mv, r = 0.05 * w.walk * mv; _a.set(1, 0, 0); mLoc[armR.iu].premultiply(_q.setFromAxisAngle(_a, a + r)); mLoc[armL.iu].premultiply(_q.setFromAxisAngle(_a, r - a)); }
      // ── limbs (targets for the right side; reach/orient mirror x) ──
      // anticipation: arms back and low, feet planted
      if (P > 0) {
        for (const L of ARMS) { reach(L, P, iChest, 0.27, -0.34, 0.3, 0.4, 0.2, 1); relaxEnd(L, P); }
      }
      if (A > 0) {
        // rising: arms driven up and forward, legs long behind the push, toes pointed
        for (const L of ARMS) { reach(L, up, iChest, 0.25, 0.34, -0.4, 0.5, -0.7, 0.5, 0.2); orient(L, up, 0.15, 0.7, -0.7, -0.8, -0.3, -0.1); }
        reach(lead, up, -1, 0.1, mix(0.28, 0.5, jumpK), mix(-0.12, -0.2, jumpK), 0, 0.3, -1); orient(lead, up, 0, mix(-0.75, -0.35, jumpK), mix(-0.45, -0.9, jumpK), 0, mix(-0.45, -0.9, jumpK), mix(0.75, 0.35, jumpK));
        reach(trail, up, -1, 0.1, mix(0.13, 0.17, jumpK), mix(0.14, 0.34, jumpK), 0, 0, -1); orient(trail, up, 0, -0.9, 0.25, 0, 0.25, 0.9);
        // the apex: arms open wide, palms down, one knee drawn up — it hangs there
        reach(armL, apex, iChest, 0.5, -0.08, -0.32, 0.2, -0.7, 1, 0.9); orient(armL, apex, 1, -0.1, -0.6, 0, -1, 0);
        reach(armR, apex, iChest, 0.55, -0.18, -0.2, 0.2, -0.7, 1, 0.9); orient(armR, apex, 1, -0.2, -0.4, 0, -1, 0);
        reach(lead, apex, -1, 0.11, 0.46, -0.08, 0, 0.6, -1); orient(lead, apex, 0, -0.6, -0.8, 0, -0.8, 0.6);
        reach(trail, apex, -1, 0.1, 0.2, 0.12, 0, 0, -1); orient(trail, apex, 0, -0.85, 0.1, 0, 0.1, 0.85);
        // falling: legs reach for the ground, slightly split, arms out and up for balance
        reach(armL, fall, iChest, 0.46, 0.16, -0.32, 0.2, -0.7, 1, 0.8); orient(armL, fall, 1, 0.15, -0.6, 0, -1, 0);
        reach(armR, fall, iChest, 0.5, 0.26, -0.2, 0.2, -0.7, 1, 0.8); orient(armR, fall, 1, 0.25, -0.45, 0, -1, 0);
        reach(legL, fall, -1, 0.13, 0.15, -0.12, 0.2, 0, -1); orient(legL, fall, 0, -0.35, -1, 0, -1, 0.35);
        reach(legR, fall, -1, 0.13, 0.17, 0.08, 0.2, 0, -1); orient(legR, fall, 0, -0.45, -1, 0, -1, 0.45);
      }
      // soft landing / crouch: feet planted, arms come down and forward to meet it
      const wsl = Math.max(ws, Cr * 0.8);
      if (wsl > 0) {
        const k = Math.max(comp * (1 - hard), Cr * 0.8);
        for (const L of ARMS) { reach(L, wsl, iChest, mix(0.52, 0.34, k), mix(0.3, -0.2, k), mix(-0.04, -0.26, k), 0, -0.4, 1, 0.6); relaxEnd(L, wsl); }
      }
      // hard landing: right knee down, left foot forward, right hand to the floor, left arm open behind
      if (wh > 0) {
        const k = kneel;
        reach(legR, wh, -1, 0.13, mix(0.125, 0.1, k), mix(0.06, 0.3, k), 0.1, -0.2 * k, -1); orient(legR, wh, 0, -1 + k * 0.1, mix(-1, 0.35, k), 0, -1 + k * 0.7, mix(0, 1, k));
        reach(legL, wh, -1, 0.15, 0.125, mix(-0.08, -0.36, k), 0.35, 0.3, -1); orient(legL, wh, 0.15, 0, -1, 0, -1, 0);
        reach(armR, wh, -1, mix(0.45, 0.26, k), mix(1.4, 0.13, k), mix(-0.05, -0.34, k), 0.5, 0.2, 0.8); orient(armR, wh * k, 0.15, -0.55, -1, 0, -1, 0.5); relaxEnd(armR, wh * (1 - k));
        reach(armL, wh, iChest, mix(0.5, 0.4, k), mix(0.3, -0.22, k), mix(-0.04, 0.42, k), 0.2, -0.6, 1, 0.9); orient(armL, wh, 0.6, -0.4, 0.8, 0, -0.6, -0.4);
      }
      // climbing: four grips, two at a time; hands claw the face, feet push it
      if (C > 0) {
        const c = o.climbPhase ?? 0, k = root.scale.y || 1, ry = root.position.y;
        let dc = c - cPrev; if (dc > 0.5) dc -= 1; if (dc < -0.5) dc += 1;
        let flip = false;
        if (Math.abs(dc) > 1e-5) { const d = Math.sign(dc); flip = d !== cDir; cDir = d; }
        if (!gripOn) {
          for (const g of GRIPS) { const u = (c + g.off) % 1; g.anch = u < 0.5; g.y = g.anch ? mix(g.hi, g.lo, u * 2) : mix(g.lo, g.hi, (u - 0.5) * 2); g.aw = ry + g.y * k; g.rel = g.lo; g.s0 = 0; }
          gripOn = true;
        }
        // the dyno's catch: both hands high on new holds, feet back on the wall
        if (dyno >= 0.8 && dPrev < 0.8) for (const g of GRIPS) { g.y = HANDS.includes(g) ? g.hi : (g.lo + g.hi) / 2; g.aw = ry + g.y * k; g.rel = g.y; g.s0 = (((c + g.off) % 1) - 0.5) * 2; }
        for (const g of GRIPS) gripStep(g, c, ry, k, flip);
        cPrev = c;
        for (let j = 0; j < 2; j++) {
          const L = ARMS[j], g = HANDS[j], lift = g.anch ? 0 : Math.sin(g.p * Math.PI) * 0.14;
          reach(L, cW, -1, 0.25 + lift * 0.3, g.y, WALL + 0.05 + lift, 0.9, -0.5, 0.35);
          orient(L, cW, 0.15, 1, -0.1 + lift, 0, 0.1, -1);
          const F = LEGS[j], gf = FEET[j], lf = gf.anch ? 0 : Math.sin(gf.p * Math.PI) * 0.12;
          reach(F, cW, -1, 0.17, gf.y, WALL + 0.17 + lf, 0.7, 0.2, -1);
          orient(F, cW, 0, -0.15, -1, 0, -1, 0.15);
        }
      } else gripOn = false;
      dPrev = dyno;
      if (dW > 0) {
        // coil: hands low on the holds, knees up to the chest; flight: arms straight up, legs long; catch: hands high, feet find the wall
        const catchK = sstep(0.8, 0.9, dyno);
        // the right hand leads the flight; the left knee trails a little
        for (let j = 0; j < 2; j++) {
          const L = ARMS[j], lead = j === 1 ? 0.08 : -0.04;
          reach(L, dW, -1, mix(0.24, 0.17, fly), mix(mix(1.28, 2.3 + lead, fly), 2.08, catchK), WALL + 0.05 + 0.06 * fly, 0.9, -0.6, 0.3);
          orient(L, dW, 0.1, 1, -0.1, 0, 0.1, -1);
          const F = LEGS[j], trail = j === 0 ? 1 : 0;
          reach(F, dW, -1, mix(0.2, 0.1, fly), mix(mix(0.62, 0.12 + 0.14 * trail, fly), 0.38, catchK), WALL + mix(0.17, 0.32 + 0.1 * trail, fly), 0.6, 0.2, -1);
          orient(F, dW, 0, mix(-0.15, -1, fly), mix(-1, -0.2, fly), 0, mix(-1, 0.2, fly), mix(0.15, 1, fly));
        }
      }
      // the throw
      if (tW > 0) {
        const lift = sstep(0.15, 0.4, thr) * (1 - sstep(0.44, 0.55, thr));
        reach(armR, tW, iChest, key(thr, TH.ka, TH.rx), key(thr, TH.ka, TH.ry), key(thr, TH.ka, TH.rz), 0.6, mix(-0.5, 0.5, lift), 1, 0.4);
        relaxEnd(armR, tW);
        reach(armL, tW, iChest, key(thr, TH.ka, TH.lx), key(thr, TH.ka, TH.ly), key(thr, TH.ka, TH.lz), 0.6, -0.5, 1, 0.5);
        relaxEnd(armL, tW);
      }
      // the feet have whatever the poses leave them
      for (const F of FT) {
        const L = F.L, g = Math.max(0, 1 - L.w);
        if (g < 1e-3) continue;
        if (!F.on) { // in flight a long reach is eased, so the knee never snaps straight
          _P.copy(restPos[L.iu]).applyQuaternion(fAbs[iPel]).add(jp[iPel]); _T.copy(F.a).sub(_P);
          const d = _T.length(), a = LEG * 0.93; if (d > a) F.a.copy(_P).addScaledVector(_T, mix((a + LEG * 0.06 * (1 - Math.exp(-(d - a) / (LEG * 0.06)))) / d, 1, Math.max(1 - sstep(0, 0.3, F.s), sstep(0.6, 1, F.s))));
        }
        reach(L, g, -1, F.a.x * L.s, F.a.y, F.a.z, F.t.x * L.s * 0.6 + 0.1 + 0.25 * cs, 0, -1);
        orient(L, g, F.t.x * L.s, F.t.y, F.t.z, F.n.x * L.s, F.n.y, F.n.z);
      }
      for (const L of LIMBS) solveLimb(L);

      // ── output: springs on the upper body (stiffer on a wall, where the hands hold) ──
      const stiff = 1 + 2.2 * C + 1.2 * wh + 1.3 * tW;
      for (let i = 0; i < N; i++) {
        const s = spring[i];
        if (!s) { order[i].quaternion.copy(fLoc[i]); continue; }
        if (!springInit) { s.q.copy(fLoc[i]); s.v.set(0, 0, 0); }
        springStep(s, fLoc[i], dt, stiff);
        order[i].quaternion.copy(s.q);
      }
      springInit = true;
      seg.pelvis.position.copy(restPos[iPel]).add(pelOff);
      cape?.step(dt, ground ? under : null);
    },
    // 0 solid → 1 gone (one uniform: both skins and the visor)
    dissolve(k) { DISSOLVE.value = k; },
    // world position of a hand's palm
    headWorld(out = new THREE.Vector3()) { root.updateWorldMatrix(true, false); return root.localToWorld(out.copy(jp[iHead])); }, // the joint, under the skull
    handWorld(side, out = new THREE.Vector3()) {
      const h = seg['hand' + side];
      h.updateWorldMatrix(true, false);
      return out.set((side === 'L' ? sL : sR) * 0.08, -0.01, -0.03).applyMatrix4(h.matrixWorld);
    },
    // fill out[] with world points on the body's surface, stable per index (the dissolve's particle sources)
    sample(out) {
      if (!samp || samp.n < out.length) {
        // parts weighted by surface; a seeded random triangle and barycentric point per index
        let seed = 7;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        const area = order.map((o) => { const b = o.geometry.boundingBox ?? (o.geometry.computeBoundingBox(), o.geometry.boundingBox); b.getSize(_a); return _a.x * _a.y + _a.y * _a.z + _a.x * _a.z; });
        const tot = area.reduce((a, b) => a + b, 0);
        samp = { n: out.length, part: new Uint8Array(out.length), pt: new Float32Array(out.length * 3) };
        for (let i = 0; i < out.length; i++) {
          let r = rnd() * tot, pi = 0;
          while (pi < N - 1 && (r -= area[pi]) > 0) pi++;
          const g = order[pi].geometry, pos = g.attributes.position, idx = g.index;
          const tri = Math.floor(rnd() * ((idx ? idx.count : pos.count) / 3)) * 3;
          const ia = idx ? idx.getX(tri) : tri, ib = idx ? idx.getX(tri + 1) : tri + 1, ic = idx ? idx.getX(tri + 2) : tri + 2;
          let u = rnd(), v = rnd();
          if (u + v > 1) { u = 1 - u; v = 1 - v; }
          for (let k = 0; k < 3; k++) samp.pt[i * 3 + k] = pos.getComponent(ia, k) * (1 - u - v) + pos.getComponent(ib, k) * u + pos.getComponent(ic, k) * v;
          samp.part[i] = pi;
        }
      }
      root.updateWorldMatrix(true, true);
      for (let i = 0; i < out.length; i++) out[i].fromArray(samp.pt, i * 3).applyMatrix4(order[samp.part[i]].matrixWorld);
      return out;
    },
  };
}
