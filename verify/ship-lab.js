// The ship alone in grey-blue haze. ?yaw=&pitch=&dist=&fov=&y=&state=rest|landed|boost|kneel|wreck|mat|damage&k=&t=&live
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeShip, SHIP_K } from '../src/ship.js';
import glb from '../src/models/ship.glb?inline';
const q = new URLSearchParams(location.search), num = (k, d) => (q.has(k) ? +q.get(k) : d), state = q.get('state') ?? 'landed', HOVER = 3.1 * SHIP_K, D = Math.PI / 180;
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setPixelRatio(devicePixelRatio); r.setSize(innerWidth, innerHeight); document.body.append(r.domElement);
r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(num('fov', 32), innerWidth / innerHeight, 0.1, 400), haze = new THREE.Color(0x8d99a1);
sc.background = haze; sc.fog = new THREE.Fog(haze, 22, 120);
const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; sc.environmentIntensity = num('env', 0.55);
const sun = new THREE.Vector3(num('sx', -0.55), num('sy', 0.62), num('sz', -0.35)).normalize(), key = new THREE.DirectionalLight(0xfff3e4, num('key', 3.6));
key.position.copy(sun).multiplyScalar(30); key.castShadow = true; key.shadow.mapSize.set(4096, 4096); Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 5, far: 60 }); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
const rim = new THREE.DirectionalLight(0xbfd4ff, num('rim', 1.6)); rim.position.set(20, 8, 24); sc.add(key, rim);
const floor = new THREE.Mesh(new THREE.CircleGeometry(200, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5f666b, roughness: 0.92 })); floor.receiveShadow = true; floor.position.y = -HOVER;
const man = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 1.61, 6, 16), new THREE.MeshStandardMaterial({ color: 0x222427, roughness: 0.7 })); man.position.set(num('mx', 3.4), -HOVER + 1.075, num('mz', -3.2)); man.castShadow = true;
const air = ['rest', 'boost', 'wreck', 'damage'].includes(state); if (!air) sc.add(floor, man); else sc.fog = null;
const U = { uCamPos: { value: new THREE.Vector3() }, uSunDir: { value: sun }, uTime: { value: 0 } };
const gltf = await new Promise((res, rej) => { const b = atob(glb.slice(glb.indexOf(',') + 1)), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); new GLTFLoader().parse(u.buffer, '', res, rej); });
const ship = makeShip(U, { gltf, renderer: r }); sc.add(ship.root, ship.legsGroup); await ship.ready;
const at = new THREE.Vector3(num('x', 0), num('y', -2.4), num('z', 0)), yaw = num('yaw', 35) * D, pitch = num('pitch', 8) * D, dist = num('dist', 15);  // yaw 0 = looking at the nose; 180 = from behind
cam.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(at); cam.lookAt(at); U.uCamPos.value.copy(cam.position);
let t = 0; const T = num('t', 2), K = num('k', 1), ground = () => (air ? null : -HOVER), wv = new THREE.Vector3(0, 0, -30), wn = new THREE.Vector3(0.2, 0.5, 1).normalize();
const step = (dt) => {
  t += dt; U.uTime.value = t; ship.crystalU.uGlow.value = num('glow', air ? 1 : 0.7);
  if (state === 'wreck' && t > 1 && !ship.wrecked) ship.wreck({ vel: new THREE.Vector3(0, 0, num('v', -6)), n: wn, k: K });
  if (state === 'damage') ship.damage(t > 0.5 ? K : 0);
  if (state === 'mat') ship.materialize(K);
  ship.pilot(num('pilot', air ? 1 : 0)); ship.merge(num('merge', 0));
  ship.animate(dt, t, air ? 0 : 1, ground, { boost: state === 'boost' ? Math.min(t / 0.85, 1) * K : 0, thrust: num('thrust', 0), kneel: state === 'kneel' ? K : 0 });
};
const wreckAt = state === 'wreck' ? 1 : 0; for (let i = 0; i < Math.round((T + wreckAt) * 60); i++) step(1 / 60);
r.render(sc, cam); window.__lab = { ship, r, sc, cam, step, THREE }; window.__done = true;
if (q.has('live')) r.setAnimationLoop(() => { step(1 / 60); r.render(sc, cam); });
