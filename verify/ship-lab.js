// One hull alone. ?ship=<roster id>&yaw=&pitch=&dist=&fov=&x=&y=&z=&state=rest|landed|boost|kneel|wreck|mat|damage&k=&t=&live
// &studio: neutral grey backdrop and a soft overhead light, to put beside a reference. &bare: glass, mech1 and every optional part of the spec taken away (a hull may have none)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeShip, SHIP_K } from '../src/ship.js';
import { SHIPS, pick } from '../src/roster.js';
const q = new URLSearchParams(location.search), num = (k, d) => (q.has(k) ? +q.get(k) : d), state = q.get('state') ?? 'landed', HOVER = 3.1 * SHIP_K, D = Math.PI / 180, studio = q.has('studio');
const { glb, maps, spec } = (await pick(SHIPS, 'ship').load()).default;
const r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true }); r.setPixelRatio(devicePixelRatio); r.setSize(innerWidth, innerHeight); document.body.append(r.domElement);
r.toneMapping = studio ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping; r.toneMappingExposure = studio ? 1 : 0.95; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(num('fov', 32), innerWidth / innerHeight, 0.1, 400), haze = new THREE.Color(0x8d99a1);
const pm = new THREE.PMREMGenerator(r);
if (studio) { // the backdrop of the references: warm grey above, cool and lighter below; what the paint reflects is a bright overcast sky over a dim floor
  const c = document.createElement('canvas'); c.width = 4; c.height = 512; const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 512);
  for (const [a, b] of [[0, '#6b6e69'], [0.3, '#777973'], [0.55, '#8b8d8c'], [0.72, '#a3a9b1'], [1, '#9aa2ad']]) l.addColorStop(a, b); g.fillStyle = l; g.fillRect(0, 0, 4, 512); sc.background = new THREE.CanvasTexture(c); sc.background.colorSpace = THREE.SRGBColorSpace;
  const es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
      void main(){ vec3 v = normalize(d); float up = smoothstep(-.15, .9, v.y), c = n(v.xz * 1.7 / (abs(v.y) + .4) + 3.) * .8 + n(v.xz * 4. / (abs(v.y) + .4)) * .2; vec3 k = mix(vec3(.13, .135, .14), vec3(.62, .72, .84), up); k += vec3(2.6, 2.65, 2.7) * smoothstep(.40, .78, c) * smoothstep(.12, .55, v.y); gl_FragColor = vec4(k, 1.); }` })));
  sc.environment = pm.fromScene(es, 0.01).texture;
} else { sc.background = haze; sc.fog = new THREE.Fog(haze, 22, 120); sc.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; }
sc.environmentIntensity = num('env', studio ? 0.72 : 0.55);
const sun = new THREE.Vector3(num('sx', -0.55), num('sy', studio ? 1.6 : 0.62), num('sz', studio ? 0.1 : -0.35)).normalize(), key = new THREE.DirectionalLight(0xfff3e4, num('key', studio ? 1.7 : 3.6));
key.position.copy(sun).multiplyScalar(30); key.castShadow = true; key.shadow.mapSize.set(4096, 4096); Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 5, far: 60 }); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; if (studio) key.shadow.radius = 6;
const rim = new THREE.DirectionalLight(0xbfd4ff, num('rim', studio ? 0.5 : 1.6)); rim.position.set(20, 8, 24); sc.add(key, rim);
const floor = new THREE.Mesh(new THREE.CircleGeometry(200, 48).rotateX(-Math.PI / 2), studio ? new THREE.ShadowMaterial({ opacity: 0.45, color: 0x2a2822 }) : new THREE.MeshStandardMaterial({ color: 0x5f666b, roughness: 0.92 })); floor.receiveShadow = true; floor.position.y = -HOVER;
const man = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 1.61, 6, 16), new THREE.MeshStandardMaterial({ color: 0x222427, roughness: 0.7 })); man.position.set(num('mx', 3.4), -HOVER + 1.075, num('mz', -3.2)); man.castShadow = true;
const air = ['rest', 'boost', 'wreck', 'damage'].includes(state); if (!air) sc.add(floor); else sc.fog = null; if (!air && !studio) sc.add(man);
const U = { uCamPos: { value: new THREE.Vector3() }, uSunDir: { value: sun }, uTime: { value: 0 } };
const gltf = await new Promise((res, rej) => { const b = atob(glb.slice(glb.indexOf(',') + 1)), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); new GLTFLoader().parse(u.buffer, '', res, rej); });
if (q.has('bare')) { const s = gltf.scene, x = s.userData; for (const n of ['glass', 'mech1']) s.getObjectByName(n)?.removeFromParent(); x.spec = { mid: x.spec.mid, main: x.spec.main, cab: x.spec.cab, scorch: x.spec.scorch, torch: x.spec.torch, drives: [{ ...x.spec.drives[0], on: undefined }] }; delete x.pist; }
const ship = makeShip(U, { gltf, renderer: r, maps, spec: q.has('bare') ? undefined : spec }); sc.add(ship.root, ship.legsGroup); await ship.ready;
const at = new THREE.Vector3(num('x', 0), num('y', -2.4), num('z', 0)), yaw = num('yaw', 35) * D, pitch = num('pitch', 8) * D, dist = num('dist', 15);  // yaw 0 = looking at the nose, 90 = its right side, 180 = from behind, −90 = its left
cam.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(at); cam.lookAt(at); U.uCamPos.value.copy(cam.position);
let t = 0; const T = num('t', 2), K = num('k', 1), ground = () => (air ? null : -HOVER), wv = new THREE.Vector3(0, 0, -30), wn = new THREE.Vector3(0.2, 0.5, 1).normalize();
const step = (dt) => {
  t += dt; U.uTime.value = t; ship.crystalU.uGlow.value = num('glow', air ? 1 : 0.7);
  if (state === 'wreck' && t > 1 && !ship.wrecked) ship.wreck({ vel: new THREE.Vector3(0, 0, num('v', -6)), n: wn, k: K });
  if (state === 'damage') ship.damage(t > 0.5 ? K : 0);
  if (state === 'mat') ship.materialize(K);
  ship.pilot(num('pilot', air ? 1 : 0)); ship.merge(num('merge', 0));
  return ship.animate(dt, t, air ? 0 : 1, ground, { boost: state === 'boost' ? Math.min(t / 0.85, 1) * K : 0, thrust: num('thrust', 0), kneel: state === 'kneel' ? K : 0 });
};
const wreckAt = state === 'wreck' ? 1 : 0; for (let i = 0; i < Math.round((T + wreckAt) * 60); i++) step(1 / 60);
const comp = new EffectComposer(r, new THREE.WebGLRenderTarget(innerWidth * devicePixelRatio, innerHeight * devicePixelRatio, { type: THREE.HalfFloatType, samples: 4 })); comp.addPass(new RenderPass(sc, cam)); comp.addPass(new OutputPass());
comp.render(); window.__lab = { ship, r, sc, cam, step, THREE, comp }; window.__done = true;
if (q.has('live')) r.setAnimationLoop(() => { step(1 / 60); comp.render(); });
