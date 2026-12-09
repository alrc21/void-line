import './tokens.css';
import './ui.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import glyph from '../brand/glyph.svg?raw';
import structureUrl from './models/structure.glb?inline'; // inlined: the artifact host does not serve .glb
import figuresUrl from './models/figures.glb?inline';
import avatarUrl from './models/avatar.glb?inline';
import motionUrl from './models/motion.glb?inline';
import { buildExterior, buildPost, U, PLATFORM, GATE, gateFrame, inGate, topAt, structureRadius, pushOutOfStructure } from './exterior.js';
import { makeShip, SHIP_K } from './actors.js';
import { makeHumanoid, setHumanoidAssets, skinMaterial } from './avatar.js';
import { buildInterior } from './interior.js';
import { makeAudio } from './audio.js';
import { makeCollapse } from './collapse.js';
import { makeFX } from './fx.js';

const $ = (s) => document.querySelector(s);
const body = document.body;
document.querySelectorAll('.glyph').forEach((el) => { el.innerHTML = glyph; });
const SHOT = new URLSearchParams(location.search).get('shot'); // local verification only

const CHAPTERS = [
  ['File 1 of 4', 'Alone', 'Before the structure there was one. It folded into itself to stay warm. Nothing answered.'],
  ['File 2 of 4', 'The line', 'It drew a line across the dark. Not to leave. So it could be found.'],
  ['File 3 of 4', 'Contact', 'Something reached back.'],
  ['File 4 of 4', 'Held', 'They built the structure around that moment, so it would never end.'],
];
const SPAWN = new THREE.Vector3(0, 0, 1600);
const HOVER = 3.1 * SHIP_K;   // the ship's top face above the ground when it stands
const SHIP_SPAWN = new THREE.Vector3(13, HOVER, 1585);
const GRAV = 17;      // on foot: heavy. The apex of a jump hangs a moment (see walkOut)
const HERO_K = 1.2;   // the subject stands a head taller than a man
const STEP = 0.6;     // what you walk up without thinking

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const fwd = (yaw) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
const right = (yaw) => new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
const damp = (k, dt) => 1 - Math.exp(-k * dt);

// ── renderer ───────────────────────────────────────────────────────────────
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, 1.5); // frozen: never adaptive
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 40000);

const loader = new GLTFLoader();
const progress = [0, 0, 0, 0];
const setLoad = () => {
  const p = progress.reduce((a, b) => a + b, 0) / progress.length;
  $('#load').textContent = `${Math.round(p * 100)}%`;
  $('#enter').style.setProperty('--p', p);
};
// Models are inlined as base64: decode and parse here, never fetch() — the artifact sandbox may block data: fetches.
const load = (dataUrl, i) => new Promise((res, rej) => {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const buf = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) buf[k] = bin.charCodeAt(k);
  progress[i] = 1;
  setLoad();
  loader.parse(buf.buffer, '', res, rej);
});

init().catch((e) => { $('#load').textContent = 'Signal lost'; console.error(e); });

async function init() {
  const [structGltf, figGltf, avatarGltf, motionGltf] = await Promise.all([load(structureUrl, 0), load(figuresUrl, 1), load(avatarUrl, 2), load(motionUrl, 3)]);
  setHumanoidAssets(avatarGltf, motionGltf);

  const ext = buildExterior(structGltf, renderer);
  const { composer, final } = buildPost(renderer, ext.scene, camera);
  const skins = { white: skinMaterial('white'), black: skinMaterial('black') };
  const hero = makeHumanoid(skins.white);
  hero.root.scale.setScalar(HERO_K);
  ext.scene.add(hero.root);
  // light particles, craters, the shock front, the shard: all built now (see fx.js)
  const fx = makeFX(ext.scene);
  const bufH = renderer.getDrawingBufferSize(new THREE.Vector2());
  // the subject carries its own light, like a figure in a dark painting: a hard cold rim from behind
  // and a high key from over the camera's shoulder. Spots, short-ranged, so the structure keeps its own light.
  const rim = new THREE.SpotLight(0xb8c4ff, 0, 16, 0.55, 0.5, 1.2);
  const key = new THREE.SpotLight(0xf4eee6, 0, 20, 0.42, 0.65, 1.2);
  ext.scene.add(rim, rim.target, key, key.target);
  const ship = makeShip(U);
  ext.scene.add(ship.root, ship.legsGroup);
  const inside = buildInterior(renderer, figGltf);
  const db = renderer.getDrawingBufferSize(new THREE.Vector2());
  inside.setSize(db.x, db.y, DPR);
  let audio = null;
  const sfx = new Proxy({}, { get: (_, k) => (...a) => audio?.[k]?.(...a) });

  const S = {
    mode: 'boot', t: 0, paused: false, skin: 'white',
    yaw: 0, pitch: 0.06, yawT: 0, pitchT: 0.06,
    pos: SPAWN.clone(), vel: new THREE.Vector3(), vy: 0, grounded: true, fallT: 0, safe: SPAWN.clone(), facing: 0, step: 0,
    sh: { pos: SHIP_SPAWN.clone(), vel: new THREE.Vector3(), yaw: 0.5, land: 1, want: 1, boost: 0, kneel: 0, yawRate: 0, mat: 1, matV: 0, merge: 0, rx: 0, rz: 0, kick: new THREE.Vector2(), kickV: new THREE.Vector2(), crashCd: 0 },
    climb: false, wallN: new THREE.Vector3(), shake: 0, dip: 0, actT: 0, crouch: 0,
    prepT: -1, landT: 9, landK: 0, climbPh: 0, dynoT: -1, dynoQ: false, dynoUp: false, callT: -1, call: null,
    camInit: false,
    crumbleT: -1, introT: 0, walkT: 0, enterT: 0, enterBy: 'foot', reveal: 0, flood: 0, descent: 0, chapter: -1, endT: 0, fade: 0,
    told: new Set(), hint: false, hintT: 0,
  };
  window.__S = S;
  window.__gait = hero.gait;
  const setSkin = (k) => {
    S.skin = k;
    hero.root.traverse((o) => { if (o.isMesh && o !== hero.visor) o.material = skins[k]; });
    rim.intensity = k === 'black' ? 40 : 22;
    key.intensity = k === 'black' ? 14 : 6;
    document.querySelectorAll('[data-skin]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.skin === k));
  };
  document.querySelectorAll('[data-skin]').forEach((b) => { b.onclick = () => setSkin(b.dataset.skin); });
  setSkin('white');
  const heroLights = () => {
    rim.position.copy(S.pos).addScaledVector(fwd(S.yaw), 5).setY(S.pos.y + 4.5);
    rim.target.position.copy(S.pos).setY(S.pos.y + 1);
    key.position.copy(S.pos).addScaledVector(fwd(S.yaw), -4).addScaledVector(right(S.yaw), 3).setY(S.pos.y + 7);
    key.target.position.copy(S.pos).setY(S.pos.y + 1.2);
  };

  // ── transmissions (top centre) ─────────────────────────────────────────
  const txEl = $('#tx'), txText = $('#tx span');
  let txTimer = 0;
  const tx = (text, hold = 4.5) => {
    clearTimeout(txTimer);
    txEl.classList.remove('on');
    txTimer = setTimeout(() => {
      txText.textContent = text;
      txEl.classList.add('on');
      if (hold !== Infinity) txTimer = setTimeout(() => txEl.classList.remove('on'), hold * 1000);
    }, txEl.classList.contains('on') ? 700 : 0);
  };
  let timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const cancelLater = () => { timers.forEach(clearTimeout); timers = []; };
  const once = (key, fn) => { if (!S.told.has(key)) { S.told.add(key); fn(); } };
  const setPrompt = (html) => { const p = $('#prompt'); if (p.dataset.h !== html) { p.dataset.h = html; p.innerHTML = html; } };
  const setHelp = (text) => { $('#help').textContent = text; };

  // ── input ──────────────────────────────────────────────────────────────
  const keys = new Set();
  let locked = false, freeLook = false, dragging = false;
  const playing = () => ['intro', 'walk', 'ship', 'inside', 'board', 'leave', 'collapse'].includes(S.mode);
  const k = (...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);
  // any key or click moves on: from the boot card, through the intro, out of the pause
  const skipIntro = () => { if (S.mode === 'intro' && S.introT > 1.2) S.introT = Math.max(S.introT, 7.4); };
  const resume = () => { setPause(false); requestLock(); }; // unpause first: a refused re-lock must never leave you stuck
  addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (S.mode === 'boot' && !$('#enter').disabled && !e.repeat && e.code !== 'Escape') { $('#enter').click(); return; }
    if (S.paused && e.code !== 'Escape' && !e.repeat) { resume(); return; }
    keys.add(e.code);
    skipIntro();
    if (e.code === 'KeyE' && !S.paused) use();
    if (e.code === 'Space' && S.mode === 'walk' && !S.paused) S.jumpQ = true;
    if (e.code === 'KeyQ' && !S.paused && !e.repeat) callShip();
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && S.mode === 'walk' && S.climb && !e.repeat) S.dynoQ = true;
    if (e.code === 'KeyH' && S.told.has('board') && !S.paused) showHint();
    if (e.code === 'KeyF' && !S.paused) C.fire();
    if (e.code === 'Escape' && freeLook && playing()) setPause(!S.paused);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  const look = (dx, dy) => {
    S.yawT -= dx * 0.0021;
    S.pitchT = clamp(S.pitchT - dy * 0.0021, S.mode === 'ship' ? -1.2 : -0.85, 1.15);
  };
  addEventListener('mousemove', (e) => { if (!S.paused && (locked || (freeLook && dragging))) look(e.movementX, e.movementY); });
  canvas.addEventListener('mousedown', () => { dragging = true; skipIntro(); if (playing() && !locked && !freeLook) requestLock(); });
  $('#pause').addEventListener('mousedown', (e) => { if (e.target === $('#pause')) resume(); });
  addEventListener('mouseup', () => { dragging = false; });
  const lockFailed = () => { freeLook = true; body.classList.add('is-free'); setHelp('Drag to look · WASD move · Esc pause'); };
  async function requestLock() {
    if (freeLook || SHOT) return;
    try { await canvas.requestPointerLock({ unadjustedMovement: true }); }
    catch { try { await canvas.requestPointerLock(); } catch { lockRefused(); } }
  }
  // refused before it ever worked: the page may not lock at all (a sandboxed frame), so drag to look.
  // refused after: the browser's cool-down after Esc. Stay unpaused; the next click on the scene locks again.
  let everLocked = false;
  const lockRefused = () => { if (!everLocked) lockFailed(); };
  document.addEventListener('pointerlockerror', lockRefused);
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    everLocked ||= locked;
    if (locked) setPause(false);
    else if (playing() && !freeLook) setPause(true);
  });
  const setPause = (on) => { S.paused = on; $('#pause').classList.toggle('on', on); if (on) keys.clear(); C.pause(on); };
  $('#resume').onclick = resume;

  // ── collapse ── the second ending (collapse.js): F from the ship unmakes the structure, then the program fails.
  // It takes the ship and the camera in its mode 'collapse', gives them back in the void ('ship'), and ends in 'null' on #end.
  const C = makeCollapse({ renderer, camera, ext, final, ship, S, keys, sfx, shipPhysics, shipCam: (d, dt) => shipCam(d, dt), tx: (t, h) => tx(t, h),
    hush: () => { cancelLater(); clearTimeout(txTimer); txEl.classList.remove('on'); setPrompt(''); } });

  // compile every shader behind the boot card: the plume, the beam, the ring, the other skin and the drawings
  // otherwise compile the first time they appear, and the game stalls right then
  {
    const shown = [];
    for (const sc of [ext.scene, inside.scene]) sc.traverse((o) => { if (!o.visible) { o.visible = true; shown.push(o); } });
    renderer.setRenderTarget(composer.readBuffer); renderer.compile(ext.scene, camera);
    const was = S.skin; setSkin(was === 'white' ? 'black' : 'white'); renderer.compile(hero.root, camera, ext.scene); setSkin(was);
    inside.warm();
    for (const o of shown) o.visible = false;
  }
  $('#enter').disabled = false;
  $('#enter').textContent = 'Enter';
  $('#enter').onclick = () => {
    audio = makeAudio();
    audio.start();
    requestLock();
    document.documentElement.requestFullscreen?.().catch(() => {});
    startIntro();
  };
  $('#again').onclick = () => { reset(); requestLock(); };

  // ── the world: ground, the structure's surfaces, the gate ──────────────
  const SP = ext.structure.position;
  const lv = new THREE.Vector3();
  const local = (p) => lv.copy(p).sub(SP);
  const floorAlive = () => S.crumbleT < 0;
  function groundAt(p) { // world height of whatever is under p, or null: the void
    if (floorAlive()) {
      const dx = p.x - PLATFORM.center.x, dz = p.z - PLATFORM.center.z;
      if (Math.hypot(dx, dz) < ext.floor.userData.edge(Math.atan2(dz, dx)) - 0.5 && p.y > -4) return 0;
    }
    const h = topAt(local(p));
    if (h === null || p.y < SP.y + h - 3) return null;
    return SP.y + h;
  }
  const inTunnel = (p, pad = 0) => inGate(local(p), pad);
  const nearShip = () => S.sh.land > 0.9 && Math.hypot(S.pos.x - S.sh.pos.x, S.pos.z - S.sh.pos.z) < 16 && Math.abs(S.pos.y - (S.sh.pos.y - HOVER)) < 4;

  // ── modes ──────────────────────────────────────────────────────────────
  function startIntro() {
    S.mode = 'intro';
    S.introT = 0;
    body.classList.remove('is-boot');
    body.classList.add('is-play', 'is-cine');
    later(() => sfx.braam(), 600);
    later(() => tx('Structure age: unresolved'), 1800);
    later(() => tx('No entrance on record'), 6800);
  }
  function startWalk() {
    S.mode = 'walk';
    S.walkT = 0;
    body.classList.remove('is-cine');
    if (!freeLook) setHelp('WASD move · Mouse look · Shift run · Space jump · Q call the ship · Esc pause');
  }
  // boarding: the ship kneels and the subject comes apart into it, a stream of light into the core —
  // the ship is part of it and it is part of the ship. Leaving is the same, backwards: it re-forms beside the hull.
  const coreW = new THREE.Vector3(), spot = new THREE.Vector3();
  const heroMeshes = []; // fallbacks while the avatar has no sample(): points inside each part's box
  const heroPts = Array.from({ length: 160 }, () => new THREE.Vector3());
  const sampleHero = () => {
    if (hero.sample) return hero.sample(heroPts);
    if (!heroMeshes.length) hero.root.traverse((o) => { if (o.isMesh && o !== hero.visor) { o.geometry.computeBoundingBox(); heroMeshes.push(o); } });
    heroPts.forEach((p, i) => { const m = heroMeshes[i % heroMeshes.length], b = m.geometry.boundingBox; p.set(lerp(b.min.x, b.max.x, Math.random()), lerp(b.min.y, b.max.y, Math.random()), lerp(b.min.z, b.max.z, Math.random())).applyMatrix4(m.matrixWorld); });
    return heroPts;
  };
  const shipMeshes = [];
  const shipPts = Array.from({ length: 400 }, () => new THREE.Vector3());
  const shipShape = (n) => {
    if (ship.shape) return ship.shape(n);
    if (!shipMeshes.length) ship.root.traverse((o) => { if (o.isMesh && o.geometry.attributes.position) shipMeshes.push(o); });
    ship.root.updateMatrixWorld(true);
    for (let i = 0; i < n; i++) { const m = shipMeshes[i % shipMeshes.length], a = m.geometry.attributes.position, k = (Math.random() * a.count) | 0; shipPts[i].fromBufferAttribute(a, k).applyMatrix4(m.matrixWorld); }
    return shipPts;
  };
  const shipCore = (out) => (ship.core ? ship.core(out) : ship.heart.getWorldPosition(out));
  const setMat = (k) => { if (ship.materialize) ship.materialize(k); else ship.root.visible = ship.legsGroup.visible = k > 0.5; };
  const setDissolve = (k) => { if (hero.dissolve) hero.dissolve(k); else hero.root.visible = k < 0.95; };
  const MOTE = [1.6, 1.5, 1.75], EMBER = [2.4, 0.8, 0.6];
  function use() {
    if (S.mode === 'walk' && nearShip() && S.grounded && !S.climb && S.sh.mat >= 1 && S.callT < 0) {
      S.mode = 'board';
      S.actT = 0;
      setHelp('');
      cancelLater();
      txEl.classList.remove('on');
      sfx.merge(false);
    } else if (S.mode === 'ship' && S.sh.land > 0.92) {
      S.mode = 'leave';
      S.actT = 0;
      // where it re-forms: beside the hull, on whatever ground is there
      const gy = S.sh.pos.y - HOVER;
      let ok = false;
      // the side facing the camera first, so you see it gather itself
      const sides = [[Math.PI / 2, 6.5], [-Math.PI / 2, 6.5], [0, 8], [Math.PI, 8]];
      const camD = ([a, d]) => tmp3.copy(S.sh.pos).addScaledVector(fwd(S.sh.yaw + a), d).distanceTo(camera.position);
      sides.sort((p, q) => camD(p) - camD(q));
      for (const [a, d] of sides) {
        spot.copy(S.sh.pos).addScaledVector(fwd(S.sh.yaw + a), d);
        const g = groundAt(spot.setY(gy + 1.5));
        if (g !== null && Math.abs(g - gy) < 2 && !solid(tmp3.copy(spot).setY(g + 1.2))) { spot.y = g; S.facing = S.sh.yaw + a; ok = true; break; }
      }
      if (!ok) spot.copy(S.sh.pos).setY(gy);
      S.pos.copy(spot);
      S.vel.set(0, 0, 0); S.vy = 0; S.grounded = true; S.climb = false; S.landT = 9;
      hero.root.position.copy(S.pos); hero.root.rotation.y = S.facing;
      hero.root.visible = true; setDissolve(1);
      hero.animate(0, 0.016, S.t);
      hero.root.updateMatrixWorld(true);
      sampleHero(); // where each mote has to arrive
      sfx.ship(false, 0, 0);
      sfx.merge(true);
      txEl.classList.remove('on');
    }
  }
  function boarded() {
    S.mode = 'ship';
    S.sh.want = 1;
    hero.root.visible = false;
    once('board', () => tx('One line is open', 4));
    later(() => S.mode === 'ship' && tx('Find the opening', Infinity), 5600);
  }
  function landed() {
    S.mode = 'walk';
    S.safe.copy(S.pos);
    S.camInit = true;
    setDissolve(0);
    if (S.pos.y > 100) once('stand', () => tx('Surface: unrecorded'));
  }
  // the ground's slope under p, for craters and shock fronts lying on it
  const groundN = (p, out) => {
    const h = (dx, dz) => groundAt(tmp3.set(p.x + dx, p.y + 1, p.z + dz)) ?? p.y;
    return out.set(h(-0.8, 0) - h(0.8, 0), 1.6, h(0, -0.8) - h(0, 0.8)).normalize();
  };
  const nTmp = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  // heavy things arriving: the camera dips, the ground gives — a hollow, a shock front, dust and grit
  function impact(v, at, size = 1) {
    const k = clamp((v - 4) / 12, 0, 1);
    const n = groundN(at, nTmp);
    if (v > 2.5) fx.emit({ at, n: 20 + k * 260, spread: 1.4 + k * 4.5, flat: true, up: 0.4, life: 1.5 + k, size: 0.11, color: [0.2, 0.19, 0.23], drag: 2.4, grav: -0.25 });
    if (k <= 0) return;
    S.dip = Math.max(S.dip, k);
    S.shake = Math.max(S.shake, k * 0.6);
    S.crouch = Math.max(S.crouch, 0.25 + k * 0.5);
    fx.wave(at, n, (2.5 + k * 6) * size, k);
    if (k > 0.25 || size > 1) fx.crater(at, n, (0.45 + k * 0.85) * size, k);
    fx.emit({ at, n: 10 + k * 50, spread: 2 + k * 5, up: 1.5, grav: GRAV, drag: 0.4, life: 1.1, size: 0.05, color: [1.5, 1.4, 1.65] });
    if (k > 0.5) fx.emit({ at, n: k * 30, spread: 1.5 + k * 3, up: 2.2, grav: GRAV, drag: 0.2, life: 0.8, size: 0.04, color: EMBER });
    sfx.thud(k);
  }
  const towards = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
  function actBoard(dt) {
    S.actT += dt;
    const t = S.actT;
    shipCore(coreW);
    fx.attractor.copy(coreW);
    S.facing = lerpAngle(S.facing, towards(S.pos, coreW), damp(5, dt));
    S.vel.multiplyScalar(Math.exp(-dt * 6));
    // it raises its arms a little, then comes apart from the edges in, a stream of light into the core
    const d = smooth(0.45, 1.95, t);
    setDissolve(d);
    if (t > 0.45 && t < 2.05) {
      const pts = sampleHero();
      fx.emit({ n: Math.round(1800 * dt * (0.4 + Math.sin(Math.PI * d))), at: () => pts[(Math.random() * pts.length) | 0], vel: UP, spread: 1.2, home: true, arc: 2.2, life: 1.1, lifeJ: 0.35, size: 0.045, color: Math.random() < 0.85 ? MOTE : EMBER });
    }
    S.sh.merge = 0.55 * smooth(0.5, 1.8, t);
    hero.root.position.copy(S.pos);
    hero.root.rotation.y = S.facing;
    hero.animate(0, dt, S.t, { crouch: 0.15 * (1 - d) });
    tmp2.copy(S.pos).lerp(coreW, 0.45);
    orbit(camera, tmp2.setY(tmp2.y + 1.2), 12, 0.4, dt, true, 3);
    if (t > 2.9) { hero.root.visible = false; boarded(); }
  }
  function actLeave(dt) {
    S.actT += dt;
    const t = S.actT;
    shipCore(coreW);
    // the core opens and the motes stream out to where the body will be, then it gathers itself, solid from the ground up
    if (t > 0.25 && t < 1.45) fx.emit({ n: Math.round(1800 * dt), at: coreW, spread: 2, to: () => heroPts[(Math.random() * heroPts.length) | 0], arc: 2.6, life: 0.95, lifeJ: 0.25, size: 0.045, color: Math.random() < 0.85 ? MOTE : EMBER });
    S.sh.merge = 0.55 * (1 - smooth(1.2, 2.4, t));
    const d = 1 - smooth(0.9, 2.2, t);
    setDissolve(d);
    if (t > 2.2 && S.landT > 5) { S.landT = 0; S.landK = 0.25; S.crouch = 0.4; impact(6, S.pos, 0.6); }
    S.crouch = Math.max(0, S.crouch - dt * 0.7);
    hero.root.position.copy(S.pos);
    hero.root.rotation.y = S.facing;
    hero.animate(0, dt, S.t, { crouch: S.crouch, land: landOpt() });
    tmp2.copy(S.pos).lerp(S.sh.pos, 0.35);
    orbit(camera, tmp2.setY(S.pos.y + 1.8), 11, 0.5, dt, true, 3);
    if (t > 3) landed();
  }
  // ── calling the ship: a shard thrown ahead; where it lands the ship assembles out of light ──
  const callFrom = new THREE.Vector3(), callTo = new THREE.Vector3(), callP = new THREE.Vector3(), oldShip = new THREE.Vector3();
  function callShip() {
    if (S.mode !== 'walk' || !S.grounded || S.climb || S.callT >= 0 || S.prepT >= 0) return;
    S.callT = 0; S.call = null;
  }
  // a spot ahead with ground about level with your feet and room for the hull
  function callSpot() {
    for (const d of [13, 11, 9]) {
      for (const a of [0, 0.35, -0.35]) {
        callTo.copy(S.pos).addScaledVector(fwd(S.facing + a), d);
        const g = groundAt(callTo.setY(S.pos.y + 2));
        if (g === null || Math.abs(g - S.pos.y) > 1.6) continue;
        callTo.y = g;
        if (solid(tmp3.copy(callTo).setY(g + HOVER)) || solid(tmp3.setY(g + 1)) || Math.hypot(callTo.x - S.pos.x, callTo.z - S.pos.z) < 5) continue;
        return true;
      }
    }
    return false;
  }
  function calling(dt) {
    if (S.callT < 0) return;
    S.callT += dt;
    const t = S.callT;
    if (t >= 0.405 && !S.call) {
      // release
      S.call = { ok: callSpot(), t0: t };
      if (!S.call.ok) callTo.copy(S.pos).addScaledVector(fwd(S.facing), 7).setY(S.pos.y + 1.2);
      if (hero.handWorld) hero.handWorld('R', callFrom); else callFrom.copy(S.pos).addScaledVector(fwd(S.facing), 0.4).setY(S.pos.y + 1.6 * HERO_K);
      fx.shard.visible = true;
      sfx.toss();
      // the old ship lets go of its shape where it is
      if (S.sh.mat > 0) {
        oldShip.copy(S.sh.pos);
        S.sh.matV = -1 / 0.6;
        const pts = shipShape(260);
        if (S.sh.pos.distanceTo(S.pos) < 400) fx.emit({ n: 260, at: (i) => pts[i], vel: UP, spread: 3, grav: -1.5, drag: 1.5, life: 1.4, size: 0.12, color: MOTE });
      }
    }
    if (S.call && !S.call.landed) {
      const u = clamp((t - S.call.t0) / 0.6, 0, 1);
      callP.lerpVectors(callFrom, callTo, u); callP.y += Math.sin(u * Math.PI) * 2.4;
      fx.shard.position.copy(callP); fx.shard.rotation.y += dt * 9;
      fx.emit({ n: 3, at: callP, spread: 0.25, life: 0.5, size: 0.06, color: MOTE });
      if (u >= 1) {
        S.call.landed = true;
        fx.shard.visible = false;
        if (!S.call.ok) { fx.emit({ n: 120, at: callTo, spread: 4, life: 1, size: 0.08, color: MOTE, drag: 2 }); S.callT = -1; tx('No ground to call it to', 3); return; }
        // the ship is here now, not yet made
        S.sh.pos.copy(callTo).setY(callTo.y + HOVER); S.sh.vel.set(0, 0, 0);
        S.sh.yaw = S.facing + Math.PI / 2; S.sh.want = 1; S.sh.boost = 0;
        S.sh.mat = 0; S.sh.matV = 1 / 1.9;
        ship.root.position.copy(S.sh.pos); ship.root.rotation.y = S.sh.yaw; ship.root.updateMatrixWorld(true);
        const pts = shipShape(400);
        fx.emit({ n: 400, at: callTo, vel: UP, spread: 7, to: (i) => pts[i], arc: 5, life: 1.5, lifeJ: 0.25, size: 0.1, color: MOTE });
        fx.emit({ n: 500, at: callTo, vel: UP, spread: 7, to: (i) => pts[i % 400], arc: 7, life: 1.8, lifeJ: 0.3, size: 0.06, color: Math.random() < 0.7 ? MOTE : EMBER });
        fx.wave(callTo, groundN(callTo, nTmp), 7, 0.6);
        S.shake = Math.max(S.shake, 0.2);
        sfx.summon();
        later(() => { if (S.mode === 'walk' || S.mode === 'ship') { fx.wave(callTo, nTmp, 14, 1); S.shake = Math.max(S.shake, 0.45); } }, 1750);
      }
    }
    if (t > 0.9 && (!S.call || S.call.landed)) S.callT = -1;
  }
  const landOpt = () => { const dur = S.landK > 0.6 ? 1.1 : 0.6; return Math.max(0, 1 - S.landT / dur); };
  function startEnter(by) {
    cancelLater();
    clearTimeout(txTimer);
    S.mode = 'enter';
    S.enterBy = by;
    S.enterT = 0;
    body.classList.add('is-cine');
    txEl.classList.remove('on');
    setPrompt('');
    sfx.sweep();
  }
  function goInside() {
    S.mode = 'inside';
    S.reveal = 0; S.flood = 0; S.descent = 0; S.chapter = -1;
    S.pos.set(0, 0, 4); S.vel.set(0, 0, 0); S.facing = 0; S.yaw = S.yawT = 0; S.pitch = S.pitchT = -0.1;
    final.uniforms.uOpen.value = 0;
    body.classList.remove('is-cine');
    body.classList.add('is-inside');
    sfx.inside();
    setHelp('');
  }
  function startEnd() {
    S.mode = 'end';
    S.endT = 0;
    $('#chapter').classList.remove('on');
    sfx.end();
  }
  function crumble() {
    S.crumbleT = 0;
    ext.floor.material.uniforms.uOrigin.value.copy(S.sh.pos).sub(PLATFORM.center);
    sfx.crumble();
    later(() => tx('Ground reference lost', 4), 900);
  }
  function reset() {
    cancelLater();
    C.reset();
    Object.assign(S, { mode: 'walk', walkT: 0, yaw: 0, pitch: 0.06, yawT: 0, pitchT: 0.06, facing: 0, reveal: 0, flood: 0, descent: 0, chapter: -1, endT: 0, crumbleT: -1, vy: 0, grounded: true, fade: 0, camInit: false, climb: false, shake: 0, dip: 0, crouch: 0, prepT: -1, landT: 9, dynoT: -1, callT: -1, call: null });
    S.pos.copy(SPAWN); S.safe.copy(SPAWN); S.vel.set(0, 0, 0);
    S.sh.pos.copy(SHIP_SPAWN); S.sh.vel.set(0, 0, 0); S.sh.yaw = 0.5; S.sh.want = 1; S.sh.boost = 0; S.sh.kneel = 0; S.sh.mat = 1; S.sh.matV = 0; S.sh.merge = 0;
    setMat(1); setDissolve(0); fx.clear();
    S.told.clear(); S.hint = false; S.hintT = 0;
    ext.floor.visible = true;
    ext.floor.material.uniforms.uCrumble.value = -1;
    hero.root.visible = true;
    final.uniforms.uOpen.value = 0;
    final.uniforms.uFade.value = 0;
    $('#end').className = '';
    body.classList.remove('is-inside', 'is-cine');
    if (!freeLook) body.classList.remove('is-free');
    body.classList.add('is-play');
    sfx.reset();
  }

  // ── on foot, outside: gravity, steps, ledges, the void ─────────────────
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();
  function wishDir() {
    const mx = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    const mz = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
    return fwd(S.yaw).multiplyScalar(mz).addScaledVector(right(S.yaw), mx);
  }
  // the structure is solid where a point sits inside its square section at that height (the tunnel is open)
  const solid = (p) => { const L = local(p); return !inGate(L, 0) && Math.abs(L.x) + Math.abs(L.z) < structureRadius(Math.abs(L.y)); };
  const blocked = (x, z) => solid(tmp3.set(x, S.pos.y + STEP, z));
  const wallAhead = (dir) => solid(tmp3.copy(S.pos).addScaledVector(dir, 0.45).setY(S.pos.y + 1.3));
  const wallNormal = (out) => { const L = local(tmp3.copy(S.pos)); return out.set(Math.sign(L.x) || 1, 0, Math.sign(L.z) || 1).normalize(); };
  function jumpOrLand(g) {
    // jump: a heavy body that pushes off hard; the top of the arc hangs, the fall is fast
    // a short gathering in the knees first, then it goes
    if (S.jumpQ && S.grounded && S.prepT < 0 && S.landT > 0.35 && S.callT < 0) S.prepT = 0;
    S.jumpQ = false;
    if (S.prepT >= 0) {
      S.prepT += S.dtNow;
      if (S.prepT >= 0.14) { S.prepT = -1; S.vy = 9.2; S.grounded = false; S.fallT = 0; sfx.jump(); impact(3, S.pos); return; }
    }
    const hs = Math.hypot(S.vel.x, S.vel.z) * 0.016;
    if (S.vy <= 0 && g !== null && S.pos.y - g < (S.grounded ? 0.35 + hs * 1.3 : 0.02) && S.pos.y - g > -0.6) {
      if (!S.grounded) touchdown(-S.vy, S.pos);
      S.pos.y = g; S.vy = 0; S.grounded = true; S.fallT = 0;
    } else {
      S.grounded = false;
      S.vy -= GRAV * (Math.abs(S.vy) < 2.4 ? 0.45 : S.vy < 0 ? 1.3 : 1) * S.dtNow;
      S.pos.y += S.vy * S.dtNow;
      if (g !== null && S.pos.y < g && S.vy <= 0) { touchdown(-S.vy, tmp.copy(S.pos).setY(g)); S.pos.y = g; S.vy = 0; S.grounded = true; }
    }
  }
  function touchdown(v, at) { S.landT = 0; S.landK = clamp((v - 5) / 13, 0, 1); if (S.landK > 0.6) S.vel.multiplyScalar(0.1); impact(v, at); }  // a hard one plants knee and hand: no sliding
  function startClimb() {
    S.climb = true; S.mantle = -1;
    wallNormal(S.wallN);
    S.facing = Math.atan2(S.wallN.x, S.wallN.z);
    S.vel.set(0, 0, 0); S.vy = Math.max(S.vy, 0); S.grounded = false; S.fallT = 0;
    once('climb', () => setHelp('W climb · Shift leap · A D across · S down · Space let go'));
  }
  // on a wall: hand over hand, never falls unless you let go; over the top it pulls itself up
  function climbing(dt) {
    const n = wallNormal(S.wallN);
    S.facing = lerpAngle(S.facing, Math.atan2(n.x, n.z), damp(8, dt));
    if (S.mantle >= 0) {
      S.mantle += dt / 0.55;
      const e = smooth(0, 1, S.mantle);
      S.pos.lerpVectors(S.mantleFrom, S.mantleTo, e);
      S.pos.y = lerp(S.mantleFrom.y, S.mantleTo.y, smooth(0, 0.6, S.mantle));
      if (S.mantle >= 1) { S.climb = false; S.dynoT = -1; S.grounded = true; S.vy = 0; S.crouch = 0.6; setHelp(''); }
      hero.root.position.copy(S.pos); hero.root.rotation.y = S.facing;
      hero.animate(1.2, dt, S.t, { climb: 1 - e, crouch: e * 0.6 });
      return 1;
    }
    const mz = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
    const mx = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    if (S.dynoQ && S.dynoT < 0 && mz >= 0) { S.dynoT = 0; S.dynoUp = false; }
    S.dynoQ = false;
    if (S.dynoT >= 0) {
      // the leap: coil against the stone, explode upward, catch
      S.dynoT += dt / 1.1;
      const p = S.dynoT;
      if (p < 0.25) S.vy = lerp(S.vy, -0.7, damp(10, dt));
      else if (!S.dynoUp) { S.dynoUp = true; S.vy = 9; sfx.jump(); S.shake = Math.max(S.shake, 0.15); fx.emit({ at: tmp.copy(S.pos).addScaledVector(n, -0.3), n: 30, spread: 1.5, life: 1, size: 0.2, color: [0.16, 0.15, 0.19], drag: 2 }); }
      else if (p < 0.8) S.vy -= GRAV * 0.85 * dt;
      else S.vy = lerp(S.vy, 0, damp(14, dt));
      if (p >= 1) { S.dynoT = -1; S.vy = 0; sfx.grip(); S.shake = Math.max(S.shake, 0.08); }
    } else {
      // hand over hand: the body surges up on each pull, the speed peaking mid-pull
      const before = Math.floor(S.climbPh * 2);
      if (mz) S.climbPh = (S.climbPh + mz * 1.3 * dt + 1) % 1;
      if (Math.floor(S.climbPh * 2) !== before) sfx.grip();
      const surge = 2 * Math.pow(Math.sin(((S.climbPh * 2) % 1) * Math.PI), 2);
      S.vy = lerp(S.vy, mz > 0 ? 2.6 * surge : mz < 0 ? -2.6 : 0, damp(10, dt));
    }
    const side = right(S.facing).multiplyScalar(mx * 1.6);
    S.vel.lerp(side, damp(5, dt));
    S.pos.addScaledVector(S.vel, dt);
    S.pos.y += S.vy * dt;
    // stay on the face, at the wall's radius at chest height
    const L = local(tmp.copy(S.pos).setY(S.pos.y + 1.1)).clone(); // local() reuses one vector; solid() below would overwrite it
    const R = structureRadius(Math.abs(L.y)) + 0.42;
    const l1 = Math.abs(L.x) + Math.abs(L.z);
    if (R > 0.5 && l1 > 1e-3 && solid(tmp2.copy(S.pos).addScaledVector(n, -0.6).setY(S.pos.y + 1.1))) {
      S.pos.x = SP.x + L.x * (R / l1); S.pos.z = SP.z + L.z * (R / l1);
    }
    const g = groundAt(tmp.copy(S.pos).setY(S.pos.y + 0.5));
    if (S.jumpQ) { // let go: push off the wall
      S.jumpQ = false; S.climb = false; S.dynoT = -1; S.vy = 5.5; S.vel.copy(n).multiplyScalar(4.5); S.facing += Math.PI; setHelp('');
    } else if (!solid(tmp2.copy(S.pos).addScaledVector(n, -0.7).setY(S.pos.y + 0.9))) {
      // the wall ends below the chest: over the top
      S.mantleFrom = S.pos.clone();
      const to = S.pos.clone().addScaledVector(n, -1.1);
      const gt = groundAt(to.setY(S.pos.y + 2.5));
      if (gt !== null && gt - S.pos.y < 2.6) { S.mantleTo = to.setY(gt); S.mantle = 0; sfx.step(false); }
      else S.vy = Math.min(S.vy, 0);
    } else if (mz < 0 && g !== null && S.pos.y - g < 0.1) { S.pos.y = g; S.climb = false; S.grounded = true; setHelp(''); }
    hero.root.position.copy(S.pos);
    hero.root.rotation.y = S.facing;
    hero.animate(0, dt, S.t, { climb: 1, climbPhase: S.climbPh, dyno: S.dynoT >= 0 ? S.dynoT : 0, vy: S.vy });
    return Math.abs(S.vy);
  }
  function walkOut(dt) {
    S.dtNow = dt;
    if (S.climb) return climbing(dt);
    const want = wishDir();
    S.landT += dt;
    // a hard landing holds you while you rise out of it; a throw slows you
    if (S.landK > 0.6 && S.landT < 0.9) want.set(0, 0, 0);
    const moving = want.lengthSq() > 0;
    if (moving) want.normalize().multiplyScalar(S.callT >= 0 ? 1.2 : k('ShiftLeft', 'ShiftRight') ? 5.4 : 2.1);
    // weight: slow to get going, slow to stop; in the air you keep what you had
    S.vel.lerp(want, damp(S.grounded ? (moving ? 2.4 : 3.6) : 0.5, dt));
    if (moving && S.callT < 0 && wallAhead(tmp.copy(want).normalize()) && (S.grounded || S.vy < 3)) { startClimb(); return climbing(dt); }
    const nx = S.pos.x + S.vel.x * dt, nz = S.pos.z + S.vel.z * dt;
    if (!blocked(nx, nz)) { S.pos.x = nx; S.pos.z = nz; }
    else if (!blocked(nx, S.pos.z)) { S.pos.x = nx; S.vel.z *= 0.5; }
    else if (!blocked(S.pos.x, nz)) { S.pos.z = nz; S.vel.x *= 0.5; }
    else S.vel.multiplyScalar(0.3);
    // the tunnel's walls
    const gf = gateFrame(local(S.pos));
    const inT = gf.d > 0 && gf.d < GATE.L && gf.h < 4 && gf.h > -2 && Math.abs(gf.lat) < GATE.W + 3;
    if (inT) {
      const lim = GATE.W * gf.s * (1 - 1.9 / (GATE.H * gf.s)) - 0.35;
      const lat = clamp(gf.lat, -lim, lim);
      S.pos.x = SP.x + ((GATE.c0 - gf.d) + lat) * Math.SQRT1_2;
      S.pos.z = SP.z + ((GATE.c0 - gf.d) - lat) * Math.SQRT1_2;
    }
    // vertical
    const g = groundAt(tmp.copy(S.pos).setY(S.pos.y + 0.5));
    jumpOrLand(g);
    if (S.grounded) {
      // remember solid footing that is not on a lip
      const R = 1.4;
      if ([[R, 0], [-R, 0], [0, R], [0, -R]].every(([a, b]) => { const h = groundAt(tmp.set(S.pos.x + a, S.pos.y + 0.5, S.pos.z + b)); return h !== null && Math.abs(h - S.pos.y) < 0.6; })) S.safe.copy(S.pos);
    } else if (g === null) S.fallT += dt; // only the void counts as falling
    // fell into the void: fade, and come back where you last stood
    if (S.fallT > 1.6) {
      S.fade = Math.min(1, S.fade + dt * 1.4);
      if (S.fade >= 1) { S.pos.copy(S.safe); S.vel.set(0, 0, 0); S.vy = 0; S.fallT = 0; S.grounded = true; S.camInit = false; once('fell', () => tx('Signal recovered', 3)); }
    } else S.fade = Math.max(0, S.fade - dt * 0.8);
    const sp = Math.hypot(S.vel.x, S.vel.z);
    if (sp > 0.25) S.facing = lerpAngle(S.facing, Math.atan2(-S.vel.x, -S.vel.z), damp(S.grounded ? 4.5 : 1.5, dt));
    S.crouch = Math.max(0, S.crouch - dt * 1.6);
    hero.root.position.copy(S.pos);
    hero.root.rotation.y = S.facing;
    calling(dt);
    hero.animate(S.grounded ? sp / HERO_K : 0, dt, S.t, { air: S.grounded ? 0 : 1, vy: S.vy, crouch: S.crouch, prep: S.prepT >= 0 ? S.prepT / 0.14 : 0, land: landOpt(), landK: S.landK, throw: S.callT >= 0 ? Math.min(S.callT / 0.9, 1) : 0 });
    // every footfall lands, on the foot: the heavier the stride, the more of it reaches the camera
    const half = Math.floor(hero.phase * 2);
    if (S.grounded && sp > 0.4 && half !== S.lastHalf) { sfx.step(false, sp > 3.5); if (sp > 3.5) S.shake = Math.max(S.shake, 0.09); }
    S.lastHalf = half;
    if (inT && gf.d > 34) startEnter('foot');
    return sp;
  }
  // inside the drawing: flat paper floor, a room
  function walkIn(dt) {
    const want = wishDir();
    if (want.lengthSq() > 0) want.normalize().multiplyScalar(k('ShiftLeft', 'ShiftRight') ? 5.6 : 2.1);
    S.vel.lerp(want, damp(7, dt));
    S.pos.addScaledVector(S.vel, dt);
    S.pos.x = clamp(S.pos.x, -inside.bounds.x, inside.bounds.x); S.pos.z = clamp(S.pos.z, inside.bounds.zMin, inside.bounds.zMax);
    const sp = S.vel.length();
    if (sp > 0.25) S.facing = lerpAngle(S.facing, Math.atan2(-S.vel.x, -S.vel.z), damp(8, dt));
    inside.player.root.position.copy(S.pos);
    inside.player.root.rotation.y = S.facing;
    inside.player.animate(sp, dt, S.t);
    S.step += sp * dt;
    if (S.step > (sp > 4 ? 1.35 : 0.8)) { S.step = 0; sfx.step(true); }
    return sp;
  }

  // inside: standing on a drawing's mark, the view settles into the framing it was composed for
  let viewK = 0, viewMark = null;
  const lookTmp = new THREE.Vector3(), viewLook = new THREE.Vector3();
  function designedView(dt, sp) {
    const m = inside.marks.find((q) => Math.hypot(S.pos.x - q.pos.x, S.pos.z - q.pos.z) < 1.3);
    if (m) viewMark = m;
    viewK = lerp(viewK, m && sp < 0.6 ? 1 : 0, damp(m ? 1.4 : 4, dt));
    if (!viewMark || viewK < 0.002) { inside.player.root.visible = true; return; }
    const e = viewK * viewK * (3 - 2 * viewK);
    const cam = inside.camera;
    lookTmp.copy(cam.position).add(cam.getWorldDirection(viewLook).multiplyScalar(20));
    cam.position.lerp(viewMark.eye, e);
    cam.lookAt(lookTmp.lerp(viewMark.look, e));
    inside.player.root.visible = e < 0.6;
    if (e > 0.9) once('mark', () => tx('As it was drawn', 3));
  }

  // ── camera: a third-person orbit that never enters stone and glides ────
  const camInside = (p) => {
    const L = local(p);
    if (inGate(L, 0.5)) return false;
    return Math.abs(L.x) + Math.abs(L.z) < structureRadius(Math.abs(L.y)) + 0.6;
  };
  const camDir = new THREE.Vector3(), camWant = new THREE.Vector3();
  function orbit(cam, target, dist, shoulder, dt, outside = true, stiff = 14) {
    const cp = Math.cos(S.pitch);
    camDir.set(-Math.sin(S.yaw) * cp, Math.sin(S.pitch), -Math.cos(S.yaw) * cp);
    camWant.copy(target).addScaledVector(camDir, -dist).addScaledVector(right(S.yaw), shoulder);
    if (outside) {
      for (let i = 0; i < 14 && camInside(camWant); i++) camWant.lerp(target, 0.2);
      const g = groundAt(tmp2.copy(camWant).setY(camWant.y + 1));
      if (g !== null && camWant.y < g + 0.4) camWant.y = g + 0.4;
    } else if (camWant.y < 0.35) camWant.y = 0.35;
    if (cam !== camera || !S.camInit) { cam.position.copy(camWant); if (cam === camera) S.camInit = true; }
    else cam.position.lerp(camWant, damp(stiff, dt));
    cam.lookAt(tmp2.copy(cam.position).add(camDir));
  }

  // ── the ship ───────────────────────────────────────────────────────────
  function shipCam(dist, dt) {
    const target = tmp3.copy(S.sh.pos).setY(S.sh.pos.y + 2);
    orbit(camera, target, dist, 0, dt, true, 5);
    camera.lookAt(target.addScaledVector(fwd(S.yaw), 30).setY(target.y + Math.sin(S.pitch) * 30 + dist * 0.1));
    shakeCam(dt);
  }
  // it has mass: thrust follows the hull, the hull turns toward your look slowly, momentum carries
  function flyShip(dt) {
    const sh = S.sh;
    const mx = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    const mz = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
    const up = k('Space') - k('KeyC', 'ControlLeft');
    const boost = k('ShiftLeft', 'ShiftRight');
    if ((mx || mz || up > 0) && sh.want === 1) { sh.want = 0; sfx.liftoff(); }
    if (sh.want === 1) return;
    // the transform takes most of a second to open, and folds back when you let go
    sh.boost = clamp(sh.boost + (boost && mz > 0 ? dt / 0.85 : -dt / 0.7), 0, 1);
    const b = sh.boost;
    const acc = lerp(17, 120, b * b);
    const cp = Math.cos(S.pitch * 0.8), spi = Math.sin(S.pitch * 0.8);
    sh.vel.addScaledVector(fwd(sh.yaw), mz * acc * dt * cp);
    sh.vel.y += mz * acc * dt * spi;
    sh.vel.addScaledVector(right(sh.yaw), mx * lerp(13, 5, b) * dt);
    sh.vel.y += up * lerp(13, 26, b) * dt;
    // what it carries bends slowly toward where the hull points
    const hsp = Math.hypot(sh.vel.x, sh.vel.z);
    if (hsp > 1) { tmp.copy(fwd(sh.yaw)).multiplyScalar(hsp * Math.sign(sh.vel.dot(fwd(sh.yaw)) || 1)); tmp.y = sh.vel.y; sh.vel.lerp(tmp, damp(lerp(0.5, 1.4, b), dt) * Math.abs(mz)); }
    // S against the motion: retro-thrust, harder than the drive
    if (mz < 0 && sh.vel.dot(fwd(sh.yaw)) > 0) sh.vel.addScaledVector(fwd(sh.yaw), -26 * dt);
    sh.vel.multiplyScalar(Math.exp(-dt * (mz || mx || up ? lerp(0.62, 0.26, b) : 1.1)));
    const cap = lerp(80, 290, b);
    if (sh.vel.length() > cap) sh.vel.setLength(lerp(sh.vel.length(), cap, damp(2, dt)));
    sh.pos.addScaledVector(sh.vel, dt);
  }
  const shakeV = new THREE.Vector3();
  function shakeCam(dt) {
    const s = S.shake + S.sh.boost * 0.05 * (S.mode === 'ship' ? 1 : 0);
    if (s > 0.002) camera.position.add(shakeV.set(Math.sin(S.t * 71) + Math.sin(S.t * 43), Math.sin(S.t * 57) + Math.sin(S.t * 31), Math.sin(S.t * 63)).multiplyScalar(s * 0.12));
    camera.position.y -= Math.sin(Math.min(S.dip, 1) * Math.PI * 0.5) * 0.35;
    S.shake *= Math.exp(-dt * 5);
    S.dip = Math.max(0, S.dip - dt * 2.2);
  }
  function shipPhysics(dt) {
    const sh = S.sh;
    sh.pos.y = clamp(sh.pos.y, -1800, 2400);
    if (sh.pos.length() > 7000) sh.pos.setLength(7000);
    tmp.copy(sh.pos).sub(SP);
    // in front of the opening the walls give way: the mouth is cut into a slope, so the hull would touch stone before the tunnel starts
    const gm = gateFrame(tmp);
    const atMouth = gm.d > -12 && gm.d < GATE.L && gm.h > -1 && gm.h < GATE.H - 3 && Math.abs(gm.lat) < GATE.W * (1 - Math.max(gm.h, 0) / GATE.H) - 1;
    sh.crashCd -= dt;
    if (!atMouth) {
      tmp2.copy(tmp);
      if (pushOutOfStructure(tmp, 0, 5)) {
        sh.pos.copy(tmp).add(SP);
        hitSurface(nTmp.copy(tmp).sub(tmp2).normalize(), 5);
      }
    }
    // ground: it settles when slow and close, and never sinks into it
    const g = groundAt(tmp.copy(sh.pos));
    const idle = !(k('KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'));
    if (S.mode === 'ship' && sh.want === 0 && g !== null && sh.pos.y - g < HOVER + 3.5 && sh.vel.length() < 5 && idle) sh.want = 1;
    if (g !== null) {
      if (sh.want === 1) { sh.pos.y = lerp(sh.pos.y, g + HOVER, damp(1.6, dt)); sh.vel.multiplyScalar(Math.exp(-dt * 3)); }
      if (sh.pos.y < g + HOVER * 0.6) { sh.pos.y = g + HOVER * 0.6; hitSurface(nTmp.set(0, 1, 0), HOVER * 0.6); }
    } else if (sh.want === 1 && S.mode !== 'boot') sh.want = 0;
    const flying = S.mode === 'ship' || S.mode === 'collapse' || (S.mode === 'enter' && S.enterBy === 'ship');
    if (!flying) sh.boost = Math.max(0, sh.boost - dt);
    const prevYaw = sh.yaw;
    if (flying && sh.want === 0) sh.yaw = lerpAngle(sh.yaw, S.yaw, damp(lerp(1.5, 0.95, sh.boost), dt));
    sh.yawRate = lerp(sh.yawRate, Math.atan2(Math.sin(sh.yaw - prevYaw), Math.cos(sh.yaw - prevYaw)) / Math.max(dt, 1e-3), damp(5, dt));
    const lv = sh.vel.dot(right(sh.yaw)), fv = sh.vel.dot(fwd(sh.yaw));
    // it banks into turns like something heavy on the air, and lifts its nose as it climbs
    sh.rz = lerp(sh.rz, clamp(sh.yawRate * Math.min(fv, 120) * 0.011 - lv * 0.008, -0.7, 0.7), damp(1.8, dt));
    sh.rx = lerp(sh.rx, clamp(-fv * 0.0012 + sh.vel.y * 0.005 - sh.boost * 0.08, -0.35, 0.35), damp(1.8, dt));
    // a hit sets the hull ringing on its springs
    sh.kickV.addScaledVector(sh.kick, -38 * dt).multiplyScalar(Math.exp(-dt * 4.5));
    sh.kick.addScaledVector(sh.kickV, dt);
    ship.hull.rotation.z = sh.rz + sh.kick.y;
    ship.hull.rotation.x = sh.rx + sh.kick.x;
    ship.hull.position.y = Math.sin(S.t * 0.9) * 0.2 * (1 - sh.land) + Math.sin(S.t * 0.6) * 0.03 * sh.land;
    ship.root.position.copy(sh.pos);
    ship.root.rotation.y = sh.yaw;
    const acting = S.mode === 'board' || S.mode === 'leave';
    sh.kneel = lerp(sh.kneel, acting ? 1 : 0, damp(acting ? 2.2 : 1.2, dt));
    const thrust = S.mode === 'ship' ? Math.abs(k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown')) : S.mode === 'enter' ? 0.6 : 0;
    sh.land = ship.animate(dt, S.t, sh.want, groundAt, { boost: sh.boost, thrust, kneel: sh.kneel });
    if (sh.matV) { sh.mat = clamp(sh.mat + sh.matV * dt, 0, 1); if (sh.mat === 0 || sh.mat === 1) sh.matV = 0; setMat(sh.mat); }
    if (!acting) sh.merge = Math.max(0, sh.merge - dt * 1.5);
    ship.merge?.(sh.merge);
    ship.heart.scale.setScalar(lerp(ship.heart.scale.x, 1, damp(3, dt)));
    ship.crystalU.uGlow.value = lerp(ship.crystalU.uGlow.value, S.mode === 'ship' ? 1 : acting ? 0.7 : 0.2, damp(2, dt));
    const sp01 = clamp(sh.vel.length() / 140, 0, 1);
    if (S.mode === 'ship') sfx.ship(true, sp01, sh.boost);
    if (S.mode === 'ship' && floorAlive() && sh.pos.y > HOVER + 5) crumble();
    return sp01;
  }
  // the hull meets something: slide along it when glancing, ring and bounce when it is hit hard
  const contact = new THREE.Vector3(), localN = new THREE.Vector3();
  function hitSurface(n, reach) {
    const sh = S.sh;
    const vn = sh.vel.dot(n);
    if (vn >= 0) return;
    const hard = -vn;
    contact.copy(sh.pos).addScaledVector(n, -reach);
    if (hard > 10 && sh.crashCd <= 0) {
      const k = clamp((hard - 10) / 70, 0, 1);
      sh.crashCd = 0.35;
      sh.vel.addScaledVector(n, -vn * 1.35).multiplyScalar(0.72);
      // the hit turns the hull away from the face it struck
      localN.copy(n).applyAxisAngle(UP, -sh.yaw);
      sh.kickV.x += -localN.z * (1.2 + k * 3.5) * (Math.random() < 0.5 ? -1 : 1) + (Math.random() - 0.5) * k;
      sh.kickV.y += localN.x * (1.5 + k * 4) + (Math.random() - 0.5) * (1 + k * 3);
      sh.yaw += (Math.random() - 0.5) * k * 0.4;
      sh.boost *= k > 0.35 ? 0 : 0.5;
      S.shake = Math.max(S.shake, 0.35 + k * 0.9); S.dip = Math.max(S.dip, k * 0.6);
      ship.impact?.(localN.negate(), k);
      fx.emit({ at: contact, n: 70 + k * 320, vel: tmp3.copy(n).multiplyScalar(5 + k * 12).addScaledVector(sh.vel, 0.25), spread: 9 + k * 14, grav: 10, drag: 1.1, life: 1.1, size: 0.13, color: [3.4, 2.3, 1.6] });
      fx.emit({ at: contact, n: 40 + k * 160, vel: tmp3.copy(n).multiplyScalar(3), spread: 6 + k * 6, grav: -0.3, drag: 1.6, life: 2.4, size: 0.6, color: [0.12, 0.11, 0.14] });
      if (k > 0.2) fx.crater(contact, n, 2 + k * 4, k);
      fx.wave(contact, n, 8 + k * 18, 0.4 + k * 0.6);
      sfx.crash(k);
    } else {
      // glancing: shed what pushes into the stone, keep the rest, throw sparks if it scrapes fast
      sh.vel.addScaledVector(n, -vn);
      const sp = sh.vel.length();
      if (sp > 18) fx.emit({ at: contact, n: Math.min(10, sp * 0.1), vel: tmp3.copy(sh.vel).multiplyScalar(-0.15).addScaledVector(n, 3), spread: 3, grav: 8, drag: 1, life: 0.6, size: 0.05, color: [3, 2.1, 1.5] });
    }
  }
  ship.onTouch = () => {
    if (S.mode === 'boot' || S.mode === 'intro') return;
    sfx.thud(0.7);
    if (S.mode === 'ship') S.shake = Math.max(S.shake, 0.3);
    tmp3.copy(S.sh.pos).setY(S.sh.pos.y - HOVER);
    fx.wave(tmp3, groundN(tmp3, nTmp), 16, 0.6);
    fx.emit({ at: tmp3, n: 120, spread: 6, flat: true, up: 0.3, life: 2.2, size: 0.5, color: [0.14, 0.13, 0.17], drag: 2, grav: -0.2 });
  };
  ship.onIgnite = () => { sfx.ignite(); if (S.mode === 'ship') S.shake = Math.max(S.shake, 0.55); };
  const gateDist = (p) => p.distanceTo(tmp2.copy(GATE.mouth).add(SP));

  // ── HUD ────────────────────────────────────────────────────────────────
  let hudT = 0;
  const r1 = $('#r-k1'), v1 = $('#r-v1'), v2 = $('#r-v2'), v3 = $('#r-v3');
  const km = (d) => (d > 1000 ? `${(d / 1000).toFixed(2)} km` : `${Math.round(d)} m`);
  // the hint: a red mark on the opening, pinned to the screen edge when it is out of view.
  // Comes on by itself after 35 s of searching, or at once with H.
  const beacon = $('#beacon'), beaconD = $('#beacon span'), bv = new THREE.Vector3();
  function showHint() { if (!S.hint) { S.hint = true; tx('Signal found. Follow the mark.', 4); } }
  function hint(dt) {
    const searching = S.told.has('board') && (S.mode === 'ship' || S.mode === 'walk');
    const p = S.mode === 'ship' ? S.sh.pos : S.pos;
    const d = gateDist(p);
    if (searching && d > 220) { S.hintT += dt; if (S.hintT > 35) showHint(); }
    const on = S.hint && searching && d > 25;
    beacon.classList.toggle('on', on);
    if (!on) return;
    bv.copy(GATE.mouth).add(SP).addScaledVector(GATE.out, 4).project(camera);
    let x = bv.x, y = bv.y;
    const behind = bv.z > 1;
    if (behind) { x = -x; y = -y; }
    const off = behind || Math.abs(x) > 0.86 || Math.abs(y) > 0.74; // inside the readouts and the prompts
    if (off) { const k = 1 / Math.max(Math.abs(x) / 0.86, Math.abs(y) / 0.74, 1e-3); x *= k; y *= k; }
    beacon.style.transform = `translate(${((x + 1) / 2) * innerWidth}px, ${((1 - y) / 2) * innerHeight}px)`;
    beacon.style.setProperty('--a', off ? `${Math.atan2(-x, -y)}rad` : '0rad');
    beaconD.textContent = km(d);
  }
  function hud(dt) {
    hint(dt);
    hudT -= dt;
    if (hudT > 0) return;
    hudT = 0.1;
    const sig = (0.0041 + Math.sin(S.t * 0.7) * 0.0003 + Math.random() * 0.0001).toFixed(4);
    if (S.mode === 'inside' || S.mode === 'end') {
      r1.textContent = 'File'; v1.textContent = `${Math.max(S.chapter + 1, 0)}/4`;
      v2.textContent = '—'; v3.textContent = 'Held';
    } else {
      const p = S.mode === 'ship' || (S.mode === 'enter' && S.enterBy === 'ship') ? S.sh.pos : S.pos;
      const toGate = S.told.has('board');
      r1.textContent = toGate ? 'Opening' : 'Dist';
      v1.textContent = km(toGate ? gateDist(p) : Math.hypot(p.x - SP.x, p.z - SP.z));
      const alt = Math.round(p.y - SP.y);
      v2.textContent = `${alt > 0 ? '+' : alt < 0 ? '−' : ''}${Math.abs(alt)} m`;
      v3.textContent = `${sig} Hz`;
    }
    if (S.mode === 'walk') setPrompt(S.climb ? '<span><b>W</b>Climb</span><span><b>Shift</b>Leap</span><span><b>Space</b>Let go</span>' : nearShip() && S.sh.mat >= 1 ? '<span><b>E</b>Board</span>' : S.told.has('board') && S.sh.pos.distanceTo(S.pos) > 60 ? '<span><b>Q</b>Call the ship</span>' : '');
    else if (S.mode === 'ship') setPrompt((S.sh.land > 0.92 ? '<span><b>W A S D</b>Lift off</span><span><b>E</b>Leave</span>' : '<span><b>Space</b>Rise</span><span><b>C</b>Sink</span><span><b>Shift</b>Boost</span>') + C.prompt());
    else setPrompt('');
  }
  function chapter(i) {
    S.chapter = i;
    const el = $('#chapter');
    el.classList.remove('on');
    setTimeout(() => {
      el.querySelector('.num').textContent = CHAPTERS[i][0];
      el.querySelector('h2').textContent = CHAPTERS[i][1];
      el.querySelector('p').textContent = CHAPTERS[i][2];
      el.classList.add('on');
    }, 500);
    clearTimeout(chapter.t);
    chapter.t = setTimeout(() => el.classList.remove('on'), 11000);
    sfx.chord(i);
  }

  // ── frame ──────────────────────────────────────────────────────────────
  const timer = new THREE.Timer();
  const frameTimes = [];
  function frame() {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    frameTimes.push(dt);
    if (frameTimes.length > 120) frameTimes.shift();
    if (!S.paused) { S.t += dt; update(dt); }
    render();
    requestAnimationFrame(frame);
  }

  function update(dt) {
    U.uTime.value = S.t;
    final.uniforms.uTime.value = S.t;
    S.yaw = lerpAngle(S.yaw, S.yawT, damp(22, dt));
    S.pitch = lerp(S.pitch, S.pitchT, damp(22, dt));
    hud(dt);
    if (S.crumbleT >= 0) {
      S.crumbleT += dt;
      ext.floor.material.uniforms.uCrumble.value = S.crumbleT;
      if (S.crumbleT > 26) ext.floor.visible = false;
    }
    if (S.mode !== 'walk') S.fade = Math.max(0, S.fade - dt);
    switch (S.mode) {
      case 'boot': {
        const a = S.t * 0.012;
        camera.position.set(380 + Math.sin(a) * 120, 40 + Math.sin(S.t * 0.1) * 4, 2350 - a * 200);
        camera.lookAt(0, 560, 0);
        hero.root.position.copy(S.pos);
        hero.animate(0, dt, S.t);
        shipPhysics(dt);
        break;
      }
      case 'intro': {
        S.introT += dt;
        const e = smooth(0, 8, S.introT);
        hero.animate(0, dt, S.t);
        hero.root.position.copy(S.pos);
        shipPhysics(dt);
        S.camInit = false;
        orbit(camera, tmp.copy(S.pos).setY(1.45), 5.2, 0.7, dt);
        const end = camera.position.clone(), endLook = tmp.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()));
        const start = new THREE.Vector3(-22 + S.introT * 1.2, 1.4, S.pos.z + 18);
        camera.position.lerpVectors(start, end, e);
        camera.lookAt(new THREE.Vector3(0, 560, 0).lerp(endLook, e));
        heroLights();
        if (S.introT > 8) startWalk();
        break;
      }
      case 'walk': {
        S.walkT += dt;
        walkOut(dt);
        shipPhysics(dt);
        orbit(camera, tmp.copy(S.pos).setY(S.pos.y + 1.5 * HERO_K), (S.climb ? 8.5 : 6.2) - Math.max(S.pitch, 0) * 1.5, 0.8, dt, true, S.climb ? 6 : 14);
        shakeCam(dt);
        camera.fov = lerp(camera.fov, 50, damp(2, dt)); camera.updateProjectionMatrix();
        if (S.heroCam) S.heroCam();
        heroLights();
        if (S.walkT > 14) setHelp(freeLook ? 'Drag to look · Esc pause' : '');
        if (S.walkT > 18 || Math.hypot(S.pos.x, S.pos.z) < 1500) once('open', () => tx('One line is open'));
        if (S.pos.y > 100 && gateDist(S.pos) < 70) once('gate', () => tx('Entrance: unlisted', 5));
        break;
      }
      case 'ship': {
        flyShip(dt);
        const sp01 = shipPhysics(dt);
        shipCam(21 + sp01 * 6 + S.sh.boost * 5, dt);
        if (S.heroCam) S.heroCam();
        camera.fov = lerp(camera.fov, 50 + sp01 * 9 + S.sh.boost * 16, damp(2, dt));
        camera.updateProjectionMatrix();
        if (gateDist(S.sh.pos) < 220) once('near', () => tx('Land. Go on foot.', 5));
        if (inTunnel(S.sh.pos, 0.5) && gateFrame(local(S.sh.pos)).d > 12) startEnter('ship');
        break;
      }
      case 'board': case 'leave': {
        if (S.mode === 'board') actBoard(dt); else actLeave(dt);
        window.__hold?.();
        heroLights();
        shipPhysics(dt);
        shakeCam(dt);
        camera.fov = lerp(camera.fov, 50, damp(2, dt)); camera.updateProjectionMatrix();
        break;
      }
      case 'enter': {
        S.enterT += dt;
        const inward = tmp.copy(GATE.out).negate();
        const face = Math.atan2(GATE.out.x, GATE.out.z);
        if (S.enterBy === 'ship') {
          S.sh.vel.lerp(inward.multiplyScalar(26), damp(2, dt));
          S.sh.pos.addScaledVector(S.sh.vel, dt);
          shipPhysics(dt);
          shipCam(20, dt);
        } else {
          S.pos.addScaledVector(inward, 2.4 * dt);
          hero.root.position.copy(S.pos);
          hero.root.rotation.y = lerpAngle(hero.root.rotation.y, face, damp(4, dt));
          hero.animate(2.4 / HERO_K, dt, S.t);
          S.yawT = lerpAngle(S.yawT, face, damp(2, dt));
          orbit(camera, tmp2.copy(S.pos).setY(S.pos.y + 1.5), 4.2, 0, dt);
          heroLights();
        }
        final.uniforms.uOpen.value = smooth(0.4, 2.8, S.enterT);
        if (S.enterT > 3) goInside();
        break;
      }
      case 'inside': {
        S.reveal = Math.min(1, S.reveal + dt / 3.4);
        const sp = walkIn(dt);
        orbit(inside.camera, tmp.copy(S.pos).setY(1.4), 4.8, 0.6, dt, false);
        designedView(dt, sp);
        sfx.pen(S.reveal < 1 ? 0.8 : clamp(sp / 4, 0, 1) * 0.35);
        const i = inside.chapters.findLastIndex((c) => S.pos.z < c.z);
        if (i > S.chapter) chapter(i);
        if (S.pos.z < -206 && Math.abs(S.pos.x) < 14) startEnd();
        break;
      }
      case 'end': {
        S.endT += dt;
        inside.player.animate(0, dt, S.t);
        S.yawT = lerpAngle(S.yawT, 0, damp(1.5, dt));
        S.pitchT = lerp(S.pitchT, 0.62, damp(0.6, dt));
        orbit(inside.camera, tmp.copy(S.pos).setY(1.4), 6.5, 0, dt, false);
        S.descent = smooth(0.5, 9, S.endT);
        // the words, then red ink floods the page, then black ink buries it
        S.flood = smooth(14.5, 19.5, S.endT) + smooth(19.8, 24.5, S.endT);
        sfx.pen(S.endT < 9 ? 0.25 : S.endT > 14.5 && S.endT < 24.5 ? 0.9 : 0);
        if (S.endT > 14.5) once('flood', () => sfx.flood());
        const end = $('#end');
        if (S.endT > 9.5 && !end.classList.contains('on')) {
          end.classList.add('on');
          body.classList.add('is-free'); // cursor back for the last button
          if (document.pointerLockElement) document.exitPointerLock();
        }
        end.classList.toggle('s1', S.endT > 10 && S.endT < 17);
        end.classList.toggle('s2', S.endT > 12 && S.endT < 17.5);
        if (S.endT > 25.5) end.classList.add('s3');
        break;
      }
    }
    if (S.mode !== 'inside' && S.mode !== 'end') fx.update(dt, camera, bufH.y);
    final.uniforms.uFade.value = S.fade;
    // the line and the gate wake as you come close
    const p = S.mode === 'ship' || S.mode === 'enter' ? S.sh.pos : S.pos;
    tmp.copy(p).sub(SP);
    const dLine = Math.hypot(tmp.y, Math.max(Math.abs(tmp.x) + Math.abs(tmp.z) - 500, 0) * Math.SQRT1_2);
    U.uLine.value = (1 + clamp(1 - dLine / 700, 0, 1) * 0.5) * (0.9 + 0.1 * Math.sin(S.t * 0.9));
    ext.lineGlow.intensity = clamp(1 - dLine / 900, 0, 1) * 1.2e4;
    ext.uGate.value = (0.8 + 0.2 * Math.sin(S.t * 1.7)) * (1 + (S.mode === 'enter' ? S.enterT : 0));
    ext.update(S.t, dt, camera);
    C.frame(dt);
  }

  function render() {
    if (C.skip()) return;
    if (S.mode === 'inside' || S.mode === 'end') {
      inside.update(S.t, 0, { reveal: S.reveal, flood: S.flood, descent: S.descent, yaw: S.yaw, pitch: S.pitch });
      inside.render();
    } else {
      U.uCamPos.value.copy(camera.position);
      composer.render();
    }
  }

  addEventListener('resize', () => {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h);
    renderer.getDrawingBufferSize(bufH);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    composer.setSize(w, h);
    renderer.getDrawingBufferSize(final.uniforms.uRes.value);
    const b = renderer.getDrawingBufferSize(new THREE.Vector2());
    inside.setSize(b.x, b.y, DPR);
  });

  // ── verification shots: ?shot=name (local only) ────────────────────────
  if (SHOT) {
    body.classList.remove('is-boot');
    body.classList.add('is-play');
    const sh = S.sh;
    const G = GATE.mouth.clone().add(SP), OUT = GATE.out;
    const yawTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
    const aim = (y, p) => { S.yaw = S.yawT = y; S.pitch = S.pitchT = p; };
    const fly = (p, y, pi) => { S.mode = 'ship'; sh.pos.copy(p); sh.want = 0; sh.land = 0; aim(y, pi); hero.root.visible = false; S.told.add('board'); };
    const stand = (p, y, pi) => { S.mode = 'walk'; S.walkT = 20; S.pos.copy(p); const g = groundAt(tmp.copy(p).setY(p.y + 2)); if (g !== null) S.pos.y = g; S.safe.copy(S.pos); aim(y, pi); };
    const away = () => sh.pos.set(0, -3000, 0);
    const shots = {
      far: () => { S.mode = 'walk'; S.walkT = 20; aim(0, 0.2); S.facing = 0.6; },
      parked: () => { stand(new THREE.Vector3(-1, 0, 1597), -1.05, -0.02); },
      crumble: () => { fly(new THREE.Vector3(8.5, 16, 1591), 0.4, -0.5); crumble(); S.crumbleT = 1.2; },
      void: () => { fly(new THREE.Vector3(-260, 380, 1150), -0.2, 0.12); S.crumbleT = 30; },
      ship: () => { fly(new THREE.Vector3(-180, 300, 1150), -0.18, 0.05); S.crumbleT = 30; sh.vel.set(0, 0, -40); },
      under: () => { fly(new THREE.Vector3(160, 200, 380), 0.35, 0.9); S.crumbleT = 30; },
      gateFar: () => { const p = G.clone().addScaledVector(OUT, 260).setY(SP.y + 140); fly(p, yawTo(p, G), -0.25); S.crumbleT = 30; },
      hintFar: () => { fly(SHIP_SPAWN.clone().setY(60), 0.6, 0.05); S.crumbleT = 30; S.told.add('board'); S.hint = true; },
      hintBack: () => { fly(SHIP_SPAWN.clone().setY(60), Math.PI + 0.3, 0.05); S.crumbleT = 30; S.told.add('board'); S.hint = true; },
      landing: () => { const p = G.clone().addScaledVector(OUT, 30).setY(SP.y + GATE.y + 5); fly(p, yawTo(p, G) + 0.9, -0.1); S.crumbleT = 30; sh.want = 1; },
      terrace: () => { S.crumbleT = 30; const p = G.clone().addScaledVector(OUT, 24).add(new THREE.Vector3(6, 0, -6)); stand(p, yawTo(p, G), 0.05); sh.pos.copy(p).add(new THREE.Vector3(-10, 0, 10)).setY(S.pos.y + HOVER); sh.want = 1; S.told.add('board'); },
      gate: () => { S.crumbleT = 30; const p = G.clone().addScaledVector(OUT, 9); stand(p, yawTo(p, G), 0.08); S.told.add('board'); away(); },
      tunnel: () => { S.crumbleT = 30; const p = G.clone().addScaledVector(OUT, -14); stand(p, yawTo(p, G.clone().addScaledVector(OUT, -40)), 0.02); S.told.add('board'); away(); },
      line: () => { fly(new THREE.Vector3(70, 640, 640), 0.1, -0.02); S.crumbleT = 30; },
      open: () => { S.crumbleT = 30; const p = G.clone().addScaledVector(OUT, -30); stand(p, yawTo(p, G.clone().addScaledVector(OUT, -60)), 0.02); startEnter('foot'); S.enterT = 2.1; away(); },
      in0: () => { goInside(); S.reveal = 0.45; },
      in1: () => { goInside(); S.reveal = 1; S.pos.set(-2, 0, -24); aim(0.25, 0.05); },
      in2: () => { goInside(); S.reveal = 1; S.pos.set(2, 0, -76); aim(-0.55, 0.12); },
      in3: () => { goInside(); S.reveal = 1; S.pos.set(0, 0, -122); aim(0, 0.32); },
      in4: () => { goInside(); S.reveal = 1; S.pos.set(1, 0, -170); aim(-0.4, 0.18); },
      mark2: () => { goInside(); S.reveal = 1; S.pos.set(1, 0, -84); },
      markSee1: () => { goInside(); S.reveal = 1; S.pos.set(-1.2, 0, -29.5); aim(0, -0.45); },
      markSee4: () => { goInside(); S.reveal = 1; S.pos.set(1.2, 0, -169.5); aim(0, -0.45); },
      mark1: () => { goInside(); S.reveal = 1; S.pos.set(-1.2, 0, -33); },
      mark3: () => { goInside(); S.reveal = 1; S.pos.set(0.4, 0, -124); },
      mark4: () => { goInside(); S.reveal = 1; S.pos.set(-0.6, 0, -173); },
      side1: () => { goInside(); S.reveal = 1; S.pos.set(-20, 0, -40); aim(-1.75, 0.08); },
      wallSun: () => { fly(new THREE.Vector3(-212, 712, -212), -2.356, 0.08); S.crumbleT = 30; },
      intro: () => { startIntro(); S.introT = 3.5; },
      fin: () => { goInside(); S.reveal = 1; S.pos.set(0, 0, -207); startEnd(); S.endT = 6.5; S.pitchT = S.pitch = 0.6; },
      words: () => { goInside(); S.reveal = 1; S.pos.set(0, 0, -207); startEnd(); S.endT = 12.5; },
      floodRed: () => { goInside(); S.reveal = 1; S.pos.set(0, 0, -207); startEnd(); S.endT = 15.6; },
      floodBlack: () => { goInside(); S.reveal = 1; S.pos.set(0, 0, -207); startEnd(); S.endT = 20.8; },
      endcard: () => { goInside(); S.pos.set(0, 0, -207); startEnd(); S.endT = 26; },
      hero: () => { stand(SPAWN.clone(), 0, 0.06); S.heroCam = () => { camera.position.set(S.pos.x - 1.6, 1.25, S.pos.z - 2.6); camera.lookAt(S.pos.x, 0.95, S.pos.z); }; },
      heroBlack: () => { setSkin('black'); shots.hero(); },
      heroWalk: () => { stand(SPAWN.clone(), -Math.PI / 2, 0.06); keys.add('KeyW'); S.heroCam = () => { camera.position.set(S.pos.x, 1.0, S.pos.z + 4.2); camera.lookAt(S.pos.x, 0.9, S.pos.z); }; },
      heroRun: () => { stand(SPAWN.clone(), -Math.PI / 2, 0.06); keys.add('KeyW'); keys.add('ShiftLeft'); S.heroCam = () => { camera.position.set(S.pos.x, 1.0, S.pos.z + 5); camera.lookAt(S.pos.x, 0.9, S.pos.z); }; },
      boost: () => { fly(new THREE.Vector3(-180, 300, 1150), -0.18, 0.02); S.crumbleT = 30; sh.vel.set(0, 0, -150); sh.boost = 1; sh.yaw = -0.18; keys.add('KeyW'); keys.add('ShiftLeft'); },
      boostSide: () => { fly(new THREE.Vector3(-180, 300, 1150), -0.18, 0.02); S.crumbleT = 30; sh.vel.set(0, 0, -150); sh.boost = 1; sh.yaw = -0.18; keys.add('KeyW'); keys.add('ShiftLeft'); S.heroCam = () => { camera.position.copy(sh.pos).add(new THREE.Vector3(16, 3, 8)); camera.lookAt(sh.pos.x, sh.pos.y - 1, sh.pos.z + 6); }; S.shipCamHook = true; },
      board: () => { stand(new THREE.Vector3(4, 0, 1594), -0.6, 0.1); use(); S.sh.kneel = 1; window.__hold = () => { if (S.actT > 1.25) S.actT = 1.25; }; },
      leave: () => { S.crumbleT = -1; S.mode = 'ship'; sh.land = 1; sh.want = 1; S.told.add('board'); use(); S.sh.kneel = 1; aim(-0.9, 0.12); window.__hold = () => { if (S.actT > 1.5) S.actT = 1.5; }; },
      // ?shot=summon&at=1.4 — the call, held at that many seconds after the throw
      summon: () => { stand(SPAWN.clone().add(new THREE.Vector3(-6, 0, 2)), 0.3, 0.12); S.facing = 0.3; S.yawT = S.yaw = 0.3; S.told.add('board'); setTimeout(() => callShip(), 300); const at = +(new URLSearchParams(location.search).get('at') ?? 2.6); S.heroCam = () => { camera.position.copy(S.pos).add(new THREE.Vector3(9, 3.5, 6)); camera.lookAt(S.pos.x - 2.5, S.pos.y + 2.4, S.pos.z - 7); }; window.__hold = () => {}; setTimeout(() => { S.paused = true; }, 300 + at * 1000); },
      crater: () => { stand(SPAWN.clone(), 0.4, 0.3); S.pos.y = 7; S.grounded = false; S.vy = -2; S.heroCam = () => { camera.position.set(S.pos.x - 4.5, 4.2, S.pos.z + 5.5); camera.lookAt(S.pos.x, 0.3, S.pos.z); }; setTimeout(() => { S.paused = true; }, 1500); },
      dyno: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(46.4, 300, 46.4)); stand(p, Math.PI / 4 + 0.5, 0.15); S.pos.copy(p); S.facing = Math.PI / 4; S.told.add('board'); away(); startClimb(); setTimeout(() => { S.dynoQ = true; }, 400); setTimeout(() => { S.paused = true; }, 1050); },
      crash: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(85, 330, 85)); fly(p, Math.PI / 4, -0.05); sh.yaw = Math.PI / 4; sh.vel.copy(fwd(Math.PI / 4)).multiplyScalar(90); keys.add('KeyW'); setTimeout(() => keys.delete('KeyW'), 700); setTimeout(() => { S.paused = true; }, +(new URLSearchParams(location.search).get('at') ?? 0.82) * 1000); },
      climb: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(48, 262, 48)); stand(p, Math.PI / 4, 0.25); S.facing = Math.PI / 4; S.told.add('board'); away(); keys.add('KeyW'); },
      climbHi: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(46.4, 290, 46.4)); stand(p, Math.PI / 4 + 0.5, 0.15); S.pos.copy(p); S.facing = Math.PI / 4; S.told.add('board'); away(); startClimb(); keys.add('KeyW'); },
      boostRamp: () => { fly(new THREE.Vector3(-180, 300, 1150), -0.18, 0.02); S.crumbleT = 30; sh.vel.set(0, 0, -30); sh.yaw = -0.18; setTimeout(() => { keys.add('KeyW'); keys.add('ShiftLeft'); }, 300); S.heroCam = () => { camera.position.copy(sh.pos).add(new THREE.Vector3(18, 4, 4)); camera.lookAt(sh.pos.x, sh.pos.y - 1, sh.pos.z + 5); }; },
      flyIn: () => { const p = G.clone().addScaledVector(OUT, 70).setY(SP.y + GATE.y + 8); fly(p, yawTo(p, G), -0.05); sh.yaw = yawTo(p, G); S.crumbleT = 30; keys.add('KeyW'); },
      climbTop: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(46.4, 386, 46.4)); stand(p, Math.PI / 4 + 0.5, 0.15); S.pos.copy(p); S.facing = Math.PI / 4; S.told.add('board'); away(); startClimb(); keys.add('KeyW'); },
      // the second ending, stage by stage, its clock pinned (collapse=…&t= runs free from t seconds after the strike)
      ...Object.fromEntries([['cFire', 'fire'], ['cHole', 'hole'], ['cImplode3', 'implode', 0.3], ['cImplode7', 'implode', 0.7], ['cVoid', 'void'], ['cFail', 'fail'], ['cCard', 'card'], ['collapse', 't']].map(([n, st, x]) =>
        [n, () => { const from = new THREE.Vector3(-420, 700, -1250); fly(from, yawTo(from, new THREE.Vector3(-40, 640, -380)), -0.03); S.crumbleT = 30; shipCam(21, 1); C.fire();
          C.seek(C.stage(st, x ?? +new URLSearchParams(location.search).get('t')), st !== 't'); }])),
      jumpSide: () => { stand(SPAWN.clone(), -Math.PI / 2, 0.06); keys.add('KeyW'); setTimeout(() => { S.jumpQ = true; }, 700); S.heroCam = () => { camera.position.set(S.pos.x, 1.6, S.pos.z + 7); camera.lookAt(S.pos.x, 1.8, S.pos.z); }; },
      heroShip: () => { stand(new THREE.Vector3(5.5, 0, 1594.5), -2.4, 0); S.facing = -1.0; S.heroCam = () => { camera.position.set(1.2, 1.1, 1599.5); camera.lookAt(10, 3.6, 1588); }; },
      boostRear: () => { shots.boostSide(); S.heroCam = () => { camera.position.copy(sh.pos).add(new THREE.Vector3(13, 5, 13)); camera.lookAt(sh.pos.x, sh.pos.y - 1, sh.pos.z - 2); }; },
      shipClose: () => { stand(new THREE.Vector3(-4, 0, 1601), -2.2, -0.05); S.heroCam = () => { camera.position.set(-6, 3.2, 1606); camera.lookAt(8.5, 1.4, 1591); }; },
    };
    shots[SHOT]?.();
    if (SHOT === 'boot') { body.classList.add('is-boot'); body.classList.remove('is-play'); S.mode = 'boot'; }
    window.__fps = () => 1 / (frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length);
    window.__S = S; window.__cam = camera; window.__inside = inside; window.__T3 = THREE; window.__C = C; window.__shots = shots; // film capture (verify/film.mjs)
    window.__keys = keys; window.__r = renderer; window.__dbg = { composer, ext, ship, hero, rim, key };
  }
  requestAnimationFrame(frame);
}
