import './tokens.css';
import './ui.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import glyph from '../brand/glyph.svg?raw';
import structureUrl from './models/structure.glb?inline'; // inlined: the artifact host does not serve .glb
import figuresUrl from './models/figures.glb?inline';
import motionUrl from './models/motion.glb?inline';
import { buildExterior, buildPost, U, PLATFORM, GATE, gateFrame, inGate, topAt, structureRadius as stoneRadius, pushOutOfStructure, rayStructure, SUN } from './exterior.js'; // v6-worlds: structureRadius renamed on import, wrapped below
import { makeShip, SHIP_K } from './ship.js';
import { makeHumanoid, setHumanoidAssets } from './avatar.js';
import { SHIPS, SUBJECTS, pick, choose } from './roster.js';
import { buildInterior } from './interior.js';
import { makeAudio } from './audio.js';
import { makeCollapse } from './collapse.js';
import { makeFX } from './fx.js';
import { makeShots } from './shots.js';
import { makeApex, apexRadius } from './apex.js'; // v6-worlds
import { makeWorlds } from './worlds.js'; // v6-worlds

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
// v6-gait: paces on foot (m/s), and what the legs can do: push off with so much, brake with a little more (m/s²)
const WALK = 1.55, RUN = 5.25, PUSH = 3.9, BRAKE = 5.4;

// v6-worlds: on foot, for the camera and for wreckage the landing on the summit is part of the stone (it can be climbed)
const structureRadius = (ay) => Math.max(stoneRadius(ay), apexRadius(ay));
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

// ── the notation (type/marks.py) ───────────────────────────────────────────
// it arrives in the notation and turns into English from the left, a letter at a time
const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]).replace(/\n/g, '<br>');
const decode = (el, text, ms = 650) => {
  const id = (el._dec = (el._dec ?? 0) + 1), t0 = performance.now();
  const run = () => {
    if (el._dec !== id) return;
    const n = Math.floor(((performance.now() - t0) / ms) * text.length);
    if (n >= text.length) { el.innerHTML = esc(text); return; }
    el.innerHTML = `${esc(text.slice(0, n))}<i class="mk">${esc(text.slice(n))}</i>`;
    setTimeout(run, 45);
  };
  run();
};
const TITLE = 'Location index:\nnull entry';

const loader = new GLTFLoader();
// A glb's own images: GLTFLoader turns each into a blob: URL and fetches it, and the artifact host's CSP (connect-src 'self') refuses that fetch:
// the subject would arrive with no textures. The Blob is decoded as it is instead, and no URL is ever asked for.
const blobs = new Map(), mkUrl = URL.createObjectURL.bind(URL);
URL.createObjectURL = (b) => { const u = mkUrl(b); blobs.set(u, b); return u; };
loader.register((parser) => {
  parser.textureLoader = { isImageBitmapLoader: true, load: (url, ok, _, bad) => { const b = blobs.get(url); blobs.delete(url); createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then(ok, bad); } };
  return { name: 'VOID_blob_images' };
});
const progress = [0, 0, 0, 0, 0];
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
  // the ship and the subject were chosen before this ran (roster.js); each comes as its own chunk
  const shipPick = pick(SHIPS, 'ship'), subjPick = pick(SUBJECTS, 'subject');
  const [structGltf, figGltf, motionGltf, shipDef, subjDef] = await Promise.all([load(structureUrl, 0), load(figuresUrl, 1), load(motionUrl, 3), shipPick.load().then((m) => m.default), subjPick.load().then((m) => m.default)]);
  const [avatarGltf, shipGltf] = await Promise.all([load(subjDef.glb, 2), load(shipDef.glb, 4)]);
  const subj = { rim: 5, key: 2.6, ...subjDef, ...subjPick.over };
  window.__pick = { ship: shipPick.id, subject: subjPick.id };
  setHumanoidAssets(avatarGltf, motionGltf, subj);

  const ext = buildExterior(structGltf, renderer);
  const { composer, final } = buildPost(renderer, ext.scene, camera);
  const hero = makeHumanoid();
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
  const ship = makeShip(U, { gltf: shipGltf, renderer, maps: shipDef.maps, spec: shipDef.spec });
  ext.scene.add(ship.root, ship.legsGroup);
  const apex = makeApex(ext); // v6-worlds
  const inside = buildInterior(renderer, figGltf);
  const db = renderer.getDrawingBufferSize(new THREE.Vector2());
  inside.setSize(db.x, db.y, DPR);
  let audio = null;
  const sfx = new Proxy({}, { get: (_, k) => (...a) => audio?.[k]?.(...a) });

  const S = {
    mode: 'boot', t: 0, paused: false,
    yaw: 0, pitch: 0.06, yawT: 0, pitchT: 0.06,
    pos: SPAWN.clone(), vel: new THREE.Vector3(), vy: 0, grounded: true, fallT: 0, safe: SPAWN.clone(), facing: 0, step: 0,
    sh: { pos: SHIP_SPAWN.clone(), vel: new THREE.Vector3(), yaw: 0.5, land: 1, want: 1, boost: 0, kneel: 0, yawRate: 0, mat: 1, matV: 0, merge: 0, rx: 0, rz: 0, kick: new THREE.Vector2(), kickV: new THREE.Vector2(), crashCd: 0 },
    climb: false, wallN: new THREE.Vector3(), shake: 0, dip: 0, actT: 0, crouch: 0,
    prepT: -1, landT: 9, landK: 0, climbPh: 0, dynoT: -1, dynoQ: false, dynoUp: false, callT: -1, call: null,
    camInit: false,
    crumbleT: -1, introT: 0, walkT: 0, enterT: 0, enterBy: 'foot', reveal: 0, flood: 0, descent: 0, chapter: -1, endT: 0, fade: 0,
    told: new Set(), hint: false, hintT: 0,
    // v5: the wreck (its own clock, its slow motion), the gun's cadence, the portal's hold on the body, the way back out
    slow: 1, wreckT: 0, dmg: 0, gunT: 0, barrel: 0, grip: 0, shove: 0, fray: 0, noEnter: false, exitT: 0, exitBy: null, sunK: 1,
    world: 0, arrT: 99, from: 1, to: 0, // v6-worlds: 0 the void, 1 and 2 the planets; seconds since arriving; the glass you went in by
  };
  window.__S = S;
  window.__gait = hero.gait;
  // the boot card: one row per list; choosing writes the hash and reloads, so the choice is made before anything is built
  for (const [key, list, cur] of [['subject', SUBJECTS, subjPick], ['ship', SHIPS, shipPick]]) {
    const row = document.querySelector(`[data-choose="${key}"]`);
    if (!row) continue;
    for (const e of list) {
      if (e.card === false) continue;
      const b = document.createElement('button');
      b.dataset.id = e.id; b.setAttribute('aria-pressed', e === cur); b.innerHTML = `<img src="${e.thumb}" alt="">${e.name}`;
      b.onclick = (ev) => { ev.stopPropagation(); if (e !== cur) choose(key, e.id); };
      row.append(b);
    }
  }
  const lampO = { pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) };
  const heroLights = () => {
    const dim = 1 - 0.985 * S.grip; rim.intensity = subj.rim * dim; key.intensity = subj.key * dim;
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
      decode(txText, text, 250 + text.length * 22);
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
  const playing = () => ['intro', 'walk', 'ship', 'inside', 'board', 'leave', 'collapse', 'wreck', 'wake', 'enter', 'exit', 'emerge', 'world', 'transit'].includes(S.mode); // v6-worlds: the last two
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
    if (e.code === 'Space' && (S.mode === 'walk' || S.mode === 'world') && !S.paused) S.jumpQ = true; // v6-worlds
    if (e.code === 'KeyQ' && !S.paused && !e.repeat) callShip();
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && S.mode === 'walk' && S.climb && !e.repeat) S.dynoQ = true;
    if (e.code === 'KeyH' && S.told.has('board') && !S.paused) showHint();
    if (e.code === 'KeyF' && !S.paused && C.fire()) $('#walkout').hidden = true; // nothing left to walk out to
    if (S.mode === 'emerge' && !e.repeat) S.exitT = Math.max(S.exitT, 5.2);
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
  const firing = () => S.mode === 'ship' && !S.paused && !C.active() && S.sh.land < 0.5 && (keys.has('KeyX') || (dragging && locked));
  const lockFailed = () => { freeLook = true; body.classList.add('is-free'); setHelp('Drag to look · WASD move · X fire · Esc pause'); };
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

  const shots = makeShots({ scene: ext.scene, ext, fx, floorAlive: () => floorAlive(), onHit: (far, slab) => sfx.strike(far, !!slab) });
  // v6-worlds: the planets behind the glass at the summit. Built here, warmed with the rest below
  const W = makeWorlds({ scene: ext.scene, ext, hero, fx, camera, final, rim, key, renderer, S, sfx, apex, HERO_K, fwd, right, tx: (t, h) => tx(t, h), setPrompt, groundAt: (p) => groundAt(p), footGround: (x, y, z) => footGround(x, y, z), walkOut: (dt) => walkOut(dt),
    stage: (on) => { body.classList.toggle('is-cine', on); if (on) { cancelLater(); clearTimeout(txTimer); txEl.classList.remove('on'); setHelp(''); } } });
  await ship.ready;
  // compile every shader behind the boot card: the plume, the beam, the ring, the other skin and the drawings
  // otherwise compile the first time they appear, and the game stalls right then
  {
    const shown = [];
    for (const sc of [ext.scene, inside.scene]) sc.traverse((o) => { if (!o.visible) { o.visible = true; shown.push(o); } });
    renderer.setRenderTarget(composer.readBuffer); renderer.compile(ext.scene, camera);
    inside.warm();
    for (const o of shown) o.visible = false;
    W.warm(); // v6-worlds
    // compiled is not linked: the driver finishes a program the first time something asks it for its uniforms
    for (const pr of renderer.info.programs) pr.getUniforms();
  }
  $('#enter').disabled = false;
  $('#enter').textContent = 'Enter';
  decode($('#boot h1'), TITLE, 1500); // loading it is translating it
  $('#enter').onclick = () => {
    audio = makeAudio();
    audio.start();
    requestLock();
    document.documentElement.requestFullscreen?.().catch(() => {});
    startIntro();
  };
  $('#again').onclick = () => { reset(); requestLock(); };
  $('#walkout').onclick = () => { requestLock(); startEmerge(); };

  // ── the world: ground, the structure's surfaces, the gate ──────────────
  const SP = ext.structure.position;
  const lv = new THREE.Vector3();
  const local = (p) => lv.copy(p).sub(SP);
  const floorAlive = () => S.crumbleT < 0;
  function groundAt(p) { // world height of whatever is under p, or null: the void
    if (S.world) return W.height(p.x, p.z); // v6-worlds
    const da = apex.ground(p); if (da !== null) return da; // v6-worlds
    if (floorAlive()) {
      const dx = p.x - PLATFORM.center.x, dz = p.z - PLATFORM.center.z;
      if (Math.hypot(dx, dz) < ext.floor.userData.edge(Math.atan2(dz, dx)) - 0.5 && p.y > -4) return 0;
    }
    const h = topAt(local(p));
    if (h === null || p.y < SP.y + h - 3) return null;
    return SP.y + h;
  }
  const inTunnel = (p, pad = 0) => inGate(local(p), pad);
  const nearShip = () => S.sh.mat >= 1 && S.sh.land > 0.9 && Math.hypot(S.pos.x - S.sh.pos.x, S.pos.z - S.sh.pos.z) < 16 && Math.abs(S.pos.y - (S.sh.pos.y - HOVER)) < 4;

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
    if (S.mode === 'inside') { cutDoor(); return; }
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
    if (S.mode === 'world') { tx('No vessel answers from here', 3); return; } // v6-worlds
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
        if (solid(tmp3.copy(callTo).setY(g + HOVER)) || solid(tmp3.setY(g + 1)) || Math.hypot(callTo.x - S.pos.x, callTo.z - S.pos.z) < 5 || !apex.clear(callTo, 4.2)) continue; // v6-worlds: apex.clear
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
      if (ship.wrecked) { ship.mend?.(); setMat(0); S.sh.mat = 0; }
      S.dmg = 0; ship.damage?.(0);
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
    ext.portal.beat = 1.15;
    if (by === 'foot') { sfx.throat(); later(() => S.mode === 'enter' && sfx.sweep(), 3300); } else sfx.sweep();
  }
  function goInside() {
    S.mode = 'inside';
    S.reveal = 0; S.flood = 0; S.descent = 0; S.chapter = -1; S.exitBy = null;
    S.pos.set(0, 0, 4); S.vel.set(0, 0, 0); S.facing = 0; S.yaw = S.yawT = 0; S.pitch = S.pitchT = -0.1;
    S.grip = S.shove = S.fray = 0; portalOff(); setDissolve(0);
    final.uniforms.uOpen.value = 0;
    inside.door(false);
    body.classList.remove('is-cine');
    body.classList.add('is-inside');
    sfx.inside();
    setHelp('');
  }
  const PU = ext.portal.u;
  const portalOff = () => { PU.uGrip.value = PU.uDeep.value = PU.uLineK.value = PU.uClose.value = 0; ext.portal.beat = 0; final.uniforms.uDrag.value = 0; ext.haloLight.intensity = 0; sfx.hum(0); };

  // ── the way out ── the opening you came through stays open behind you; and with E you cut another, wherever you are.
  // Out there you are walking out of the throat onto the terrace, and the ship is standing where it can be seen.
  function cutDoor() {
    if (S.exitBy) return;
    inside.door(true, tmp.copy(S.pos).addScaledVector(fwd(S.yaw), 6.5), S.yaw);
    sfx.cut();
    once('cut', () => tx('A way out, unlisted', 4));
  }
  function startExit(at) {
    S.mode = 'exit'; S.exitT = 0; S.exitBy = at;
    cancelLater(); clearTimeout(txTimer); clearTimeout(chapter.t);
    txEl.classList.remove('on'); $('#chapter').classList.remove('on'); setPrompt('');
    sfx.sweep(true);
  }
  function startEmerge() {
    cancelLater(); clearTimeout(txTimer);
    S.mode = 'emerge'; S.exitT = 0; S.exitBy = null; S.flood = 0; S.descent = 0; S.chapter = -1;
    $('#end').className = '';
    body.classList.remove('is-inside'); body.classList.add('is-cine', 'is-play');
    if (!freeLook) body.classList.remove('is-free');
    S.crumbleT = Math.max(S.crumbleT, 30);             // the floor you left is long gone
    S.told.add('board'); S.told.add('gate');
    // on foot: from well inside the throat, facing the light. The ship stands on the terrace, off the axis.
    gatePoint(7, 0, S.pos);
    S.vel.set(0, 0, 0); S.vy = 0; S.grounded = true; S.climb = false; S.landT = 9; S.crouch = 0; S.fade = 0;
    S.facing = OUT_YAW; S.noEnter = true; S.camInit = false;
    ship.mend?.(); S.dmg = 0; ship.damage?.(0);
    Object.assign(S.sh, { yaw: OUT_YAW + 2.5, want: 1, land: 1, boost: 0, mat: 1, matV: 0, kneel: 0, merge: 0, rx: 0, rz: 0 });
    gatePoint(-24, -13, S.sh.pos).y += HOVER; S.sh.vel.set(0, 0, 0); setMat(1); setDissolve(0);
    hero.root.visible = true;
    final.uniforms.uOpen.value = 1; final.uniforms.uFade.value = 0;
    sfx.reset(); sfx.exhale();
    ext.portal.calm(9);
  }
  // a point of the opening: d metres in from the mouth, lat across, on its floor (world)
  const gatePoint = (d, lat, out) => out.set(SP.x + (GATE.c0 - d + lat) * Math.SQRT1_2, SP.y + GATE.y, SP.z + (GATE.c0 - d - lat) * Math.SQRT1_2);
  const OUT_YAW = Math.atan2(-GATE.out.x, -GATE.out.z);
  function emerging(dt) {
    S.exitT += dt;
    const t = S.exitT, d = 7 - t * 2.5;
    gatePoint(Math.max(d, -7), 0, S.pos);
    hero.root.position.copy(S.pos); hero.root.rotation.y = S.facing = OUT_YAW;
    hero.animate(d > -6.6 ? 2.5 / HERO_K : 0, dt, S.t);
    const half = Math.floor(hero.phase * 2);
    if (half !== S.lastHalf) sfx.step(false); S.lastHalf = half;
    S.grip = Math.max(0, 0.9 - t * 0.32);                // it lets go of the head a row at a time
    // from outside, low: a body coming out of the dark
    const e = smooth(3.4, 5.6, t);
    gatePoint(-13.5 + t * 0.35, 3.2 - t * 0.25, tmp).y += 1.15 + t * 0.06;
    camera.position.copy(tmp); camera.lookAt(tmp2.copy(S.pos).setY(S.pos.y + 1.75 + (1 - e) * 0.8));
    if (e > 0) { // and round behind it, to what is waiting
      S.yaw = S.yawT = towards(S.pos, S.sh.pos) + 0.36; S.pitch = S.pitchT = 0.02; S.camInit = false;
      const p0 = tmp3.copy(camera.position), q0 = camera.quaternion.clone();
      orbit(camera, tmp.copy(S.pos).setY(S.pos.y + 1.5 * HERO_K), 6.2, 0.8, dt);
      if (e < 1) { if (e < 0.5) { camera.position.copy(p0); camera.quaternion.copy(q0); } S.fade = 1 - Math.abs(e * 2 - 1); if (e < 0.02) S.fade = 0; }
    }
    final.uniforms.uOpen.value = 1 - smooth(0, 1.5, t);
    camera.fov = 44 + 6 * e; camera.updateProjectionMatrix();
    if (t > 5.6) {
      S.mode = 'walk'; S.walkT = 20; S.safe.copy(S.pos); S.camInit = true; S.fade = 0; S.grip = 0;
      body.classList.remove('is-cine');
      tx('Returned. Not on record', 5);
    }
  }

  // ── the ship comes apart ───────────────────────────────────────────────
  // where a body can stand: the floor you start on while it lasts, else the nearest flat ledge of the structure
  const LEDGES = [[88, 384], [120, 300], [178, 216], [236, 143]], foot = new THREE.Vector3();
  function footing(p, out) {
    if (floorAlive() && p.distanceTo(PLATFORM.center) < 600) return out.copy(SPAWN);
    let best = Infinity;
    const L = local(p).clone();
    for (const [h, R] of LEDGES) for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const u = clamp((sx * L.x - sz * L.z) / 2, -(R / 2 - 14), R / 2 - 14);
      foot.set(SP.x + sx * (R / 2 + u), SP.y + h + 1, SP.z + sz * (R / 2 - u));
      const g = groundAt(foot);
      if (g === null || Math.abs(g - SP.y - h) > 1 || solid(tmp3.copy(foot).setY(g + 1.4))) continue;
      const d = foot.distanceTo(p);
      if (d < best) { best = d; out.copy(foot).setY(g); }
    }
    return best < Infinity ? out : gatePoint(-20, 0, out);
  }
  const wreckAt = new THREE.Vector3(), wreckN = new THREE.Vector3(), wreckLook = new THREE.Vector3();
  function destroy(n, k) {
    if (S.mode !== 'ship') return;
    S.mode = 'wreck'; S.wreckT = 0; S.slow = 0.1;
    wreckAt.copy(S.sh.pos); wreckN.copy(n); wreckLook.copy(S.sh.pos);
    if (ship.wreck) ship.wreck({ vel: S.sh.vel, n, k }); else setMat(0);
    S.sh.boost = 0; S.sh.want = 0; S.sh.land = 0; S.sh.mat = 0; S.sh.matV = 0;
    const at = S.sh.pos;
    fx.emit({ at, n: 420, vel: tmp3.copy(n).multiplyScalar(9).addScaledVector(S.sh.vel, 0.2), spread: 34, grav: 3, drag: 0.7, life: 2.6, size: 0.12, color: [4.2, 2.1, 0.8], colorJ: 0.6 });
    fx.emit({ at, n: 160, vel: tmp3.copy(n).multiplyScalar(6), spread: 13, drag: 0.9, life: 5, size: 1.5, color: [0.13, 0.12, 0.11] });
    fx.emit({ at, n: 90, vel: tmp3.copy(n).multiplyScalar(4), spread: 9, drag: 1.4, life: 1.1, size: 1.6, color: [2.2, 0.8, 0.25] });
    fx.emit({ at, n: 260, spread: 22, drag: 0.5, life: 3.4, size: 0.07, color: [1.6, 1.8, 2.0] });       // glass
    ext.flash(at, 1.3, 1, 0.62, 0.34); ext.slabs.burst(tmp.copy(at).addScaledVector(n, -4), 5, tmp3.copy(n).multiplyScalar(7), 14);
    S.shake = 1.6; setPrompt(''); setHelp(''); txEl.classList.remove('on'); cancelLater(); clearTimeout(txTimer);
    body.classList.add('is-cine');
    sfx.ship(false, 0, 0); sfx.wreck();
  }
  // each piece meets the same stone the ship did (ship.wreck asks, per part)
  const wn = new THREE.Vector3();
  ship.wreckHit = (p, v, rad) => {
    const L = local(p), R = structureRadius(Math.abs(L.y));
    if (R > 0 && Math.abs(L.x) + Math.abs(L.z) < R + rad) {
      const g = topAt(L); if (g !== null && L.y > g - 6 && v.y < 0) return wn.set(0, 1, 0);
      return wn.set(Math.sign(L.x) || 1, 0, Math.sign(L.z) || 1).normalize();
    }
    if (floorAlive() && p.y < rad && p.y > -4 && Math.hypot(p.x - PLATFORM.center.x, p.z - PLATFORM.center.z) < PLATFORM.R) return wn.set(0, 1, 0);
    return null;
  };
  function wrecking(dt, rdt) {
    S.wreckT += rdt;
    const t = S.wreckT;
    S.slow = t < 0.9 ? 0.1 + 0.08 * t : lerp(0.17, 1, smooth(0.9, 2.6, t));
    // the camera lets go of it: it drifts back off the wall and watches the pieces leave
    wreckLook.addScaledVector(S.sh.vel, dt * 0.35); S.sh.vel.multiplyScalar(Math.exp(-dt * 0.8));
    camera.position.addScaledVector(wreckN, rdt * 2.6).addScaledVector(UP, rdt * 0.7);
    for (let i = 0; i < 6 && camInside(camera.position); i++) camera.position.addScaledVector(wreckN, 1.5);
    m4.lookAt(camera.position, wreckLook, UP); q4.setFromRotationMatrix(m4);
    camera.quaternion.slerp(q4, damp(1.6, rdt));
    camera.fov = lerp(camera.fov, 25, damp(1.3, rdt)); camera.updateProjectionMatrix();
    shakeCam(rdt);
    final.uniforms.uGlitch.value = t < 0.16 ? 0.35 : t < 1.1 && Math.random() < 0.05 ? 0.25 : 0;
    S.fade = smooth(3.7, 4.5, t);
    if (t > 4.6) {
      final.uniforms.uGlitch.value = 0; S.slow = 1;
      footing(wreckAt, S.pos);
      S.mode = 'wake'; S.actT = 0; S.safe.copy(S.pos); S.vel.set(0, 0, 0); S.vy = 0; S.grounded = true; S.climb = false; S.landT = 9; S.camInit = false;
      // looking out, a little toward the star, with what is left of it burning between you and the edge
      tmp.copy(S.pos).sub(SP).setY(0).normalize().addScaledVector(tmp2.copy(U.uSunDir.value).setY(0).normalize(), 0.9);
      S.yaw = S.yawT = S.facing = Math.atan2(-tmp.x, -tmp.z); S.pitch = S.pitchT = 0.1;
      pyre.copy(S.pos).addScaledVector(fwd(S.facing), 8.5).addScaledVector(right(S.facing), 4.2); pyre.y = (groundAt(tmp.copy(pyre).setY(S.pos.y + 1)) ?? S.pos.y - 1) + 0.5; S.pyreT = 26;
      ext.slabs.burst(pyre, 0.9, tmp.set(0, 0.04, 0), 7, 1);
      hero.root.position.copy(S.pos); hero.root.rotation.y = S.facing; hero.root.visible = true; setDissolve(1);
      hero.animate(0, 0.016, S.t, { crouch: 1 }); hero.root.updateMatrixWorld(true); sampleHero();
      sfx.merge(true);
    }
  }
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion();
  // what is left burns for a while, and lights you
  const pyre = new THREE.Vector3(), pyreV = new THREE.Vector3();
  function burn(dt) {
    if (!(S.pyreT > 0) || C.active()) return;
    S.pyreT -= dt; const k = smooth(0, 6, S.pyreT), dp = S.pos.distanceTo(pyre);
    if (dp < 60 && Math.random() < dt * 16 * k) sfx.crackle(0.5 * k / (1 + dp * 0.06));
    pyreV.set((Math.random() - 0.5) * 1.4, 2.6, (Math.random() - 0.5) * 1.4);
    fx.emit({ at: tmp.copy(pyre).add(pyreV.clone().multiplyScalar(0.12)), n: Math.random() < k ? 3 : 1, vel: pyreV, spread: 0.7, grav: -1.4, drag: 1.1, life: 0.7, size: 0.34, color: [3.2, 1.15, 0.3], colorJ: 0.3 });
    if (Math.random() < 0.5) fx.emit({ at: pyre, n: 1, vel: pyreV, spread: 1.6, grav: -1.2, drag: 0.5, life: 3.4, size: 0.045, color: [4, 1.7, 0.5] });
    if (Math.random() < 0.35) fx.emit({ at: tmp.copy(pyre).setY(pyre.y + 1.6), n: 1, vel: pyreV, spread: 0.5, grav: -0.5, drag: 0.4, life: 4, size: 1.5, color: [0.05, 0.045, 0.045] });
    ext.flash(tmp.copy(pyre).setY(pyre.y + 1.4), k * (0.16 + 0.1 * Math.sin(S.t * 17) * Math.sin(S.t * 7.3) + 0.05 * Math.random()), 1, 0.46, 0.16);
  }
  // thrown clear: the body gathers itself on the nearest ground, on its knees, and gets up
  function waking(dt) {
    S.actT += dt;
    const t = S.actT;
    S.fade = 1 - smooth(0.1, 1.1, t);
    if (t < 1.5) fx.emit({ n: Math.round(1500 * dt), at: tmp.copy(S.pos).addScaledVector(fwd(S.facing), 5).setY(S.pos.y + 9), spread: 6, to: () => heroPts[(Math.random() * heroPts.length) | 0], arc: 3, life: 0.9, lifeJ: 0.3, size: 0.045, color: Math.random() < 0.6 ? MOTE : EMBER });
    setDissolve(1 - smooth(0.7, 2.1, t));
    S.crouch = 1 - smooth(2.0, 3.6, t);
    hero.root.position.copy(S.pos); hero.root.rotation.y = S.facing;
    hero.animate(0, dt, S.t, { crouch: S.crouch });
    orbit(camera, tmp2.copy(S.pos).setY(S.pos.y + 1.5), 5.2, 0.9, dt);
    if (t > 3.7) { body.classList.remove('is-cine'); landed(); S.told.add('board'); tx('Vessel lost. You were not', 5); }
  }

  function startEnd() {
    $('#walkout').hidden = false;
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
    W.reset(); // v6-worlds
    Object.assign(S, { mode: 'walk', walkT: 0, yaw: 0, pitch: 0.06, yawT: 0, pitchT: 0.06, facing: 0, reveal: 0, flood: 0, descent: 0, chapter: -1, endT: 0, crumbleT: -1, vy: 0, grounded: true, fade: 0, camInit: false, climb: false, shake: 0, dip: 0, crouch: 0, prepT: -1, landT: 9, dynoT: -1, callT: -1, call: null, slow: 1, wreckT: 0, dmg: 0, gunT: 0, grip: 0, shove: 0, fray: 0, noEnter: false, exitT: 0, exitBy: null, pyreT: 0 });
    ship.mend?.(); ship.damage?.(0); shots.clear(); ext.slabs.reset(); portalOff(); ext.portal.calm(0); final.uniforms.uGlitch.value = 0;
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
  const solid = (p) => { if (S.world) return false; /* v6-worlds */ const L = local(p); return !inGate(L, 0) && Math.abs(L.x) + Math.abs(L.z) < structureRadius(Math.abs(L.y)); };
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
  // v6-gait: what the soles stand on; and what a footfall does: heavier with speed, and with how hard it is braking
  const gv = new THREE.Vector3(), dustV = new THREE.Vector3(), DUST = [0.12, 0.108, 0.10];
  const footGround = (x, y, z) => groundAt(gv.set(x, y + 0.8, z));
  function footfalls(inside_) {
    const f = (inside_ ? inside.player : hero).falls;
    if (f.n === (f.heard ?? 0)) return;
    f.heard = f.n; // each body keeps its own count
    if (f.v < 0.25 && f.brake < 0.3) { if (f.v > 0.05) sfx.step(inside_, false); return; }
    const run = smooth(2.2, 4.6, f.v), brake = smooth(2, 5, f.brake) * smooth(0.6, 2, f.v), hit = Math.max(run, brake * 0.9);
    sfx.step(inside_, f.v > 3 || brake > 0.4);
    if (inside_) return;
    footCam.dipV -= 0.10 + 0.42 * hit; footCam.swayV += f.side * (0.05 + 0.10 * hit);
    if (hit > 0.15) fx.emit({ at: f.at, n: Math.round(6 + 16 * hit + 16 * brake), vel: dustV.copy(S.vel).multiplyScalar(brake > 0.4 ? 0.45 : -0.10).setY(0.25), spread: 0.7 + 0.9 * hit, flat: true, up: 0.4, life: 0.9 + 0.6 * hit, size: 0.13, color: W.dust(DUST), /* v6-worlds */ drag: 2.8, grav: -0.15 });
  }
  const footCam = { p: new THREE.Vector3(), v: new THREE.Vector3(), off: new THREE.Vector3(), dip: 0, dipV: 0, sway: 0, swayV: 0, side: 0.78, d: 5.2, pull: 1, t: -1 };
  // v6-gait: the drive. A mass on two legs: the push has a ceiling and takes a moment to arrive, the brake too; nothing changes at once.
  const acc = new THREE.Vector3(), aWant = new THREE.Vector3();
  function drive(want, dt) {
    const v = S.vel, sp = v.length(), top = want.length();
    aWant.subVectors(want, v).multiplyScalar(top > 0 ? lerp(5, 2, clamp((top - WALK) / (RUN - WALK), 0, 1)) : 6);
    aWant.clampLength(0, aWant.dot(v) < -0.2 ? BRAKE : PUSH * lerp(0.72, 1, clamp(sp / 1.4, 0, 1)));
    acc.lerp(aWant, damp(lerp(7, 15, clamp(sp, 0, 1)), dt));
    const along = acc.dot(v);
    v.addScaledVector(acc, dt);
    if (top === 0 && (v.length() < 0.03 || (along < 0 && acc.dot(v) > 0))) { v.set(0, 0, 0); acc.set(0, 0, 0); } // stopped: it does not rock back
  }
  // v6-gait: it turns like something with weight: the shoulders start, the feet follow; no snap to the new heading
  let turnV = 0;
  function heading(want, dt) {
    tmp.copy(S.vel).addScaledVector(want, 0.35);
    const err = tmp.lengthSq() > 0.02 ? Math.atan2(-tmp.x, -tmp.z) - S.facing : 0;
    turnV = lerp(turnV, clamp(Math.atan2(Math.sin(err), Math.cos(err)) * 6, -4.6, 4.6), damp(S.grounded ? 11 : 3, dt));
    S.facing += turnV * dt;
  }
  function walkOut(dt) {
    S.dtNow = dt;
    if (S.climb) return climbing(dt);
    const want = wishDir();
    S.landT += dt;
    // a hard landing holds you while you rise out of it; a throw slows you
    if (S.landK > 0.6 && S.landT < 0.9) want.set(0, 0, 0);
    if (S.shove > 0.55) want.set(0, 0, 0);
    if (S.world && S.arrT < 3.6) want.set(0, 0, 0); // v6-worlds: the picture first (ARRIVE)
    const moving = want.lengthSq() > 0;
    if (moving) want.normalize().multiplyScalar(S.callT >= 0 ? 1.2 : S.pace ?? (k('ShiftLeft', 'ShiftRight') ? RUN : WALK)); // v6-gait (S.pace: verify/gait.mjs)
    // weight: slow to get going, slow to stop; in the air you keep what you had
    // v6-gait
    if (S.grounded) want.multiplyScalar(1 - (hero.hill > 0 ? 0.45 : 0.5 * hero.hill) * hero.hill); // a hill costs: slower up it, held back going down
    if (S.grounded && S.shove < 0.1) drive(want, dt); else { S.vel.lerp(want, damp(S.grounded ? 3.6 : 0.5, dt)); acc.set(0, 0, 0); }
    if (moving && S.callT < 0 && wallAhead(tmp.copy(want).normalize()) && (S.grounded || S.vy < 3)) { startClimb(); return climbing(dt); }
    const nx = S.pos.x + S.vel.x * dt, nz = S.pos.z + S.vel.z * dt;
    if (!blocked(nx, nz)) { S.pos.x = nx; S.pos.z = nz; }
    else if (!blocked(nx, S.pos.z)) { S.pos.x = nx; S.vel.z *= 0.5; }
    else if (!blocked(S.pos.x, nz)) { S.pos.z = nz; S.vel.x *= 0.5; }
    else S.vel.multiplyScalar(0.3);
    if (!S.world) apex.keepOut(S.pos); // v6-worlds: the mast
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
    if (S.shove < 0.15) heading(want, dt); // v6-gait
    S.crouch = Math.max(0, S.crouch - dt * 1.6);
    hero.root.position.copy(S.pos);
    hero.root.rotation.y = S.facing;
    calling(dt);
    // v6-gait: `ground` is new in this call: what each foot stands on
    hero.animate(S.grounded ? sp / HERO_K : 0, dt, S.t, { air: S.grounded ? 0 : 1, vy: S.vy, crouch: S.crouch, prep: S.prepT >= 0 ? S.prepT / 0.14 : 0, land: landOpt(), landK: S.landK, throw: S.callT >= 0 ? Math.min(S.callT / 0.9, 1) : 0, ground: footGround });
    // v6-gait: every footfall lands, on the foot: the sound, the dust it lifts, the dip that reaches the camera
    footfalls(false);
    if (gf.d < -1 || !inT) S.noEnter = false;
    throat(inT ? gf.d : 0, dt);
    if (inT && gf.d > 50 && !S.noEnter) startEnter('foot');
    return sp;
  }
  // the throat has a hold on you: the deeper, the more of the light winds itself round the head. And it breathes out:
  // each front that runs up from the end hits the body, shoves it back, takes a little of it along.
  let lastFront = 999, lastD = 0;
  function throat(d, dt) {
    const deep = S.noEnter ? 0 : smooth(9, 48, d), F = PU.uFront.value;
    if (d > 7 && lastD <= 7 && !S.noEnter) ext.portal.breathe(); // it notices you at the threshold
    lastD = d;
    S.grip = lerp(S.grip, deep * 0.92, damp(deep > S.grip ? 1.6 : 2.6, dt));
    PU.uDeep.value = deep * 0.55; PU.uLineK.value = deep * 0.5;
    if (d > 1 && lastFront > d && F <= d && F < 900 && !S.noEnter) {
      S.fronts = (S.fronts ?? 0) + 1; S.shove = 1; S.fray = 0.35 + 0.65 * deep;
      S.vel.addScaledVector(GATE.out, 5.5 + 5 * deep);
      S.shake = Math.max(S.shake, 0.5 + deep * 0.6); S.crouch = Math.max(S.crouch, 0.55 + 0.3 * deep);
      const pts = sampleHero();
      fx.emit({ n: 90 + (deep * 260) | 0, at: () => pts[(Math.random() * pts.length) | 0], vel: tmp3.copy(GATE.out).multiplyScalar(9 + 8 * deep), spread: 3.2, drag: 0.8, grav: -0.4, life: 1.1, size: 0.03, color: Math.random() < 0.5 ? [3.6, 1.1, 0.25] : [0.7, 1.4, 3.4], colorJ: 0.4 });
      sfx.front(0.45 + 0.55 * deep);
      once('front', () => tx('Do not stand in the light', 4));
    }
    lastFront = F;
    S.shove = Math.max(0, S.shove - dt * 1.5); S.fray = Math.max(0, S.fray - dt * 1.15);
    setDissolve(S.fray * 0.34);
    final.uniforms.uDrag.value = S.grip * 0.22 + S.shove * S.shove * 0.65;
    sfx.hum(S.grip);
  }

  // inside the drawing: flat paper floor, a room
  // v6-gait: the drawing is drawn at 1:1, so the same body is a head shorter in there and its paces a little slower
  function walkIn(dt) {
    const want = wishDir();
    if (want.lengthSq() > 0) want.normalize().multiplyScalar(k('ShiftLeft', 'ShiftRight') ? RUN * 0.92 : WALK); // v6-gait
    drive(want, dt); // v6-gait
    S.pos.addScaledVector(S.vel, dt);
    S.pos.x = clamp(S.pos.x, -inside.bounds.x, inside.bounds.x); S.pos.z = clamp(S.pos.z, inside.bounds.zMin, inside.bounds.zMax);
    const sp = S.vel.length();
    heading(want, dt); // v6-gait
    inside.player.root.position.copy(S.pos);
    inside.player.root.rotation.y = S.facing;
    inside.player.animate(sp, dt, S.t);
    footfalls(true); // v6-gait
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
    if (S.world) return false; // v6-worlds
    if (apex.inGlass(p)) return true; // v6-worlds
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

  // v6-gait: the camera on foot: chest high, near, on a long lens. It follows a point that a spring drags behind the body, so
  // the body moves inside the frame: it gets away from it when it sets off, and walks back into it when it stops. Running across
  // the frame it is kept behind the middle, with the room in front. Turning the head is never on the spring. Each footfall is a dip.
  const fcT = new THREE.Vector3(), fcA = new THREE.Vector3();
  function walkCam(dt) {
    const c = footCam, r = right(S.yaw), v = S.vel, sp = Math.hypot(v.x, v.z), run = smooth(2, 5, sp);
    fcT.copy(S.pos).setY(S.pos.y + (S.climb ? 1.5 : 1.28) * HERO_K);
    const cut = !S.camInit, W = S.climb ? 5.5 : 7.5, Z = 0.85;
    // where the spring would trail at a steady pace is given back, and across the frame a little more: the room in front
    const across = v.dot(r), lead = (2 * Z) / W;
    if (S.grounded) fcT.addScaledVector(v, lead * 0.92).addScaledVector(r, clamp(across * 0.16, -0.75, 0.75));
    if (cut || c.p.distanceToSquared(fcT) > 100) { c.p.copy(fcT); c.v.set(0, 0, 0); c.off.set(0, 0, 0); c.pull = 1; c.dip = c.dipV = c.sway = c.swayV = 0; }
    // implicit: the same spring at 30 and at 120 frames
    fcA.subVectors(fcT, c.p).multiplyScalar(W * W * dt).add(c.v).divideScalar(1 + 2 * Z * W * dt + W * W * dt * dt); c.v.copy(fcA); c.p.addScaledVector(c.v, dt);
    c.dipV = (c.dipV - c.dip * 210 * dt) / (1 + 17 * dt + 210 * dt * dt); c.dip += c.dipV * dt;
    c.swayV = (c.swayV - c.sway * 60 * dt) / (1 + 10 * dt + 60 * dt * dt); c.sway += c.swayV * dt;
    c.side = lerp(c.side, 0.78 - 1.1 * smooth(1, 4, -across), damp(1.4, dt)); // running left, it changes shoulder
    c.d = lerp(c.d, S.climb ? 8 : 5.3 + 0.5 * run, damp(2.2, dt));
    const cp = Math.cos(S.pitch), dist = c.d - Math.max(S.pitch, 0) * 1.4;
    camDir.set(-Math.sin(S.yaw) * cp, Math.sin(S.pitch), -Math.cos(S.yaw) * cp);
    // the stone: it comes in at once and lets out slowly
    let q = 1; for (let i = 0; i < 14 && camInside(camWant.copy(c.p).addScaledVector(camDir, -dist * q).addScaledVector(r, c.side * q)); i++) q *= 0.8;
    c.pull = cut ? q : lerp(c.pull, q, damp(q < c.pull ? 16 : 2.5, dt));
    camWant.copy(c.p).addScaledVector(camDir, -dist * c.pull).addScaledVector(r, c.side * c.pull);
    const g = groundAt(tmp2.copy(camWant).setY(camWant.y + 1)); if (g !== null && camWant.y < g + 0.4) camWant.y = g + 0.4;
    // another camera had it until now: glide over from there
    if (!cut && c.t !== frameN - 1) c.off.subVectors(camera.position, camWant);
    c.t = frameN; c.off.multiplyScalar(Math.exp(-dt * 3.2));
    camera.position.copy(camWant).add(c.off).addScaledVector(r, c.sway); camera.position.y += c.dip;
    S.camInit = true;
    camera.lookAt(tmp2.copy(camera.position).add(camDir));
    camera.fov = lerp(camera.fov, S.climb ? 46 : 40 + 5 * run, damp(1.8, dt)); camera.updateProjectionMatrix();
  }

  // ── the ship ───────────────────────────────────────────────────────────
  function shipCam(dist, dt) {
    const target = tmp3.copy(S.sh.pos).setY(S.sh.pos.y + 2);
    orbit(camera, target, dist, 0, dt, true, 5 + S.sh.vel.length() * 0.045); // a loose hand, but it does not lose it at full drive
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
  const gunP = new THREE.Vector3(), gunD = new THREE.Vector3();
  function guns(dt) {
    S.gunT -= dt;
    // the barrels are in the hull: they wait for it to come round, and the sight dims meanwhile
    const off = Math.abs(Math.atan2(Math.sin(S.yaw - S.sh.yaw), Math.cos(S.yaw - S.sh.yaw))) > 0.9;
    $('#sight').classList.toggle('off', off);
    if (off || !firing() || S.gunT > 0) return;
    S.gunT = 0.135; const i = (S.barrel ^= 1);
    if (ship.muzzle) ship.muzzle(i, gunP); else gunP.copy(S.sh.pos).addScaledVector(right(S.sh.yaw), i ? 1.7 : -1.7).addScaledVector(fwd(S.sh.yaw), 5).setY(S.sh.pos.y - 1);
    // both barrels converge on what the sight covers
    camera.getWorldDirection(gunD);
    gunD.multiplyScalar(shots.aim(camera.position, gunD, camera.position.distanceTo(gunP) + 2)).add(camera.position).sub(gunP).normalize();
    shots.fire(gunP, gunD);
    ship.recoil?.(i);
    fx.emit({ at: gunP, n: 5, vel: tmp3.copy(gunD).multiplyScalar(14).add(S.sh.vel), spread: 2.5, drag: 3, life: 0.35, size: 0.09, color: [3.4, 2.2, 1.2] });
    S.sh.vel.addScaledVector(gunD, -0.06); S.shake = Math.max(S.shake, 0.045); S.sh.kickV.x += 0.05;
    ext.flash(gunP, 0.12, 1, 0.8, 0.6);
    sfx.shot(i);
    $('#sight').classList.toggle('kick');
  }
  // what drifts has weight: the hull meets it like stone, and it gives way more
  const sN = new THREE.Vector3();
  function meetSlabs() {
    for (const b of ext.slabs.list) {
      if (b.dead > 0 || ext.slabs.pull) continue;
      const R = b.r * 0.86 + 3.4;
      if (Math.abs(b.pos.y - S.sh.pos.y) > R || sN.subVectors(S.sh.pos, b.pos).lengthSq() > R * R) continue;
      const d = sN.length() || 1; sN.divideScalar(d);
      const hard = -S.sh.vel.dot(sN);
      S.sh.pos.addScaledVector(sN, R - d);
      if (hard > 8) ext.slabs.hit(b, tmp3.copy(sN).negate(), hard / 14);
      hitSurface(nTmp.copy(sN), 3.4, b.L < 9 ? 0.4 : 0.8);
      if (S.mode !== 'ship') return;
    }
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
    if (ship.wrecked) { ship.animate(dt, S.t, 0, groundAt, { boost: 0, thrust: 0, kneel: 0 }); return 0; } // only pieces now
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
    // v6-worlds: the landing, the mast and the glass are solid to the hull
    if (S.mode === 'ship' && sh.pos.y > SP.y + 470) { tmp2.copy(tmp.copy(sh.pos).sub(SP)); if (apex.push(tmp, 4.4)) { sh.pos.copy(tmp).add(SP); hitSurface(nTmp.copy(tmp).sub(tmp2).normalize(), 4.4); if (S.mode !== 'ship') return 0; } }
    if (S.mode === 'ship') { meetSlabs(); if (S.mode !== 'ship') return 0; }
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
    ship.pilot?.(S.mode === 'board' || S.mode === 'leave' ? smooth(0.1, 0.5, sh.merge) : flying ? 1 : 0);
    ship.heart.scale.setScalar(lerp(ship.heart.scale.x, 1, damp(3, dt)));
    ship.crystalU.uGlow.value = lerp(ship.crystalU.uGlow.value, S.mode === 'ship' ? 1 : acting ? 0.7 : 0.2, damp(2, dt));
    if (S.dmg > 0.3 && sh.mat >= 1) {
      sh.kickV.y += Math.sin(S.t * 2.1) * S.dmg * dt * 0.8;
      const n = ship.wounds?.(woundPts) ?? 0;
      if (n && Math.random() < dt * 14 * S.dmg) fx.emit({ at: woundPts[(Math.random() * n) | 0], n: 5, vel: tmp3.copy(sh.vel).multiplyScalar(0.6), spread: 5, grav: 6, life: 0.7, size: 0.05, color: [3.6, 1.7, 0.6] });
      if (n && Math.random() < dt * 22 * S.dmg) fx.emit({ at: woundPts[(Math.random() * n) | 0], n: 1, vel: tmp3.copy(sh.vel).multiplyScalar(0.5), spread: 1, life: 2.6, size: 0.9, color: [0.07, 0.065, 0.06], drag: 0.6 });
    }
    const sp01 = clamp(sh.vel.length() / 140, 0, 1);
    if (S.mode === 'ship') sfx.ship(true, sp01, sh.boost);
    if (S.mode === 'ship' && floorAlive() && sh.pos.y > HOVER + 5) crumble();
    return sp01;
  }
  // the hull meets something: slide along it when glancing, ring and bounce when it is hit hard
  const contact = new THREE.Vector3(), localN = new THREE.Vector3(), woundPts = Array.from({ length: 4 }, () => new THREE.Vector3());
  const LETHAL = 58; // m/s into the face: flat out without boost, or anything with it
  function hitSurface(n, reach, mass = 1) {
    const sh = S.sh;
    const vn = sh.vel.dot(n);
    if (vn >= 0) return;
    const hard = -vn;
    contact.copy(sh.pos).addScaledVector(n, -reach);
    if (hard > 10 && sh.crashCd <= 0) {
      const k = clamp((hard - 10) / 70, 0, 1);
      if (S.mode === 'ship' && !C.active()) {
        S.dmg = Math.min(1, S.dmg + (0.08 + k * 0.62) * mass);
        if (hard * mass > LETHAL || S.dmg >= 1) {
          sh.vel.addScaledVector(n, -vn * 1.25).multiplyScalar(0.5);
          fx.crater(contact, n, 9, 1); S.dip = 1;
          destroy(n, k); return;
        }
        ship.damage?.(S.dmg);
        if (S.dmg > 0.55) once('hurt' + Math.floor(S.dmg * 10), () => tx('Hull open', 3));
      }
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
      if (S.dmg > 0.3) sfx.hull(S.dmg);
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
  const GLASS = '<span><b>W</b>Into the glass</span>'; // v6-worlds
  const r1 = $('#r-k1'), v1 = $('#r-v1'), v2 = $('#r-v2'), v3 = $('#r-v3'), k3 = $('#r-k3'), gauge = $('#gauge i');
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
    beacon.classList.toggle('off', off);
    beacon.style.setProperty('--a', off ? `${Math.atan2(-x, -y)}rad` : '0rad');
    beaconD.textContent = km(d);
  }
  function hud(dt) {
    hint(dt);
    body.classList.toggle('is-flying', S.mode === 'ship' && S.sh.land < 0.5 && !C.active());
    hudT -= dt;
    if (hudT > 0) return;
    hudT = 0.1;
    const sig = (0.0041 + Math.sin(S.t * 0.7) * 0.0003 + Math.random() * 0.0001).toFixed(4);
    if (S.mode === 'inside' || S.mode === 'end' || S.mode === 'exit') {
      r1.textContent = 'File'; v1.textContent = `${Math.max(S.chapter + 1, 0)}/4`;
      v2.textContent = '—'; k3.textContent = 'Signal'; v3.textContent = 'Held'; v3.style.color = '';
    } else {
      const p = S.mode === 'ship' || (S.mode === 'enter' && S.enterBy === 'ship') ? S.sh.pos : S.pos;
      const toGate = S.told.has('board');
      r1.textContent = toGate ? 'Opening' : 'Dist';
      v1.textContent = km(toGate ? gateDist(p) : Math.hypot(p.x - SP.x, p.z - SP.z));
      const alt = Math.round(p.y - SP.y);
      v2.textContent = `${alt > 0 ? '+' : alt < 0 ? '−' : ''}${Math.abs(alt)} m`;
      const hurt = S.mode === 'ship' && S.dmg > 0.02;
      k3.textContent = hurt ? 'Hull' : 'Signal'; v3.textContent = hurt ? `${Math.max(1, Math.round((1 - S.dmg) * 100))} %` : `${sig} Hz`;
      v3.style.color = hurt && S.dmg > 0.5 ? 'var(--signal)' : '';
      gauge.style.setProperty('--y', `${(((p.y - SP.y) * 1.2) % 60 + 60) % 60}px`);
    }
    if (S.world) { r1.textContent = 'Way back'; v1.textContent = km(S.pos.distanceTo(W.back)); v2.textContent = `${Math.round(S.pos.y)} m`; k3.textContent = 'Signal'; v3.textContent = 'None'; v3.style.color = ''; } // v6-worlds
    v1.dataset.m = v1.textContent; v2.dataset.m = v2.textContent; v3.dataset.m = v3.textContent;
    if (S.mode === 'walk') setPrompt((S.climb ? '<span><b>W</b>Climb</span><span><b>Shift</b>Leap</span><span><b>Space</b>Let go</span>' : nearShip() && S.sh.mat >= 1 ? '<span><b>E</b>Board</span>' : S.told.has('board') && (S.sh.mat <= 0 || S.sh.pos.distanceTo(S.pos) > 60) ? '<span><b>Q</b>Call the ship</span>' : '') + (W.near() ? GLASS : '')); // v6-worlds: the glass
    else if (S.mode === 'world') setPrompt(W.near() ? GLASS : ''); // v6-worlds
    else if (S.mode === 'ship') setPrompt((S.sh.land > 0.92 ? '<span><b>W A S D</b>Lift off</span><span><b>E</b>Leave</span>' : '<span><b>Space</b>Rise</span><span><b>C</b>Sink</span><span><b>Shift</b>Boost</span>' + (C.active() ? '' : `<span><b>${freeLook ? 'X' : 'Click'}</b>Fire</span>`)) + C.prompt());
    else if (S.mode === 'inside') setPrompt('<span><b>E</b>Cut a way out</span>');
    else setPrompt('');
  }
  function chapter(i) {
    S.chapter = i;
    const el = $('#chapter');
    el.classList.remove('on');
    setTimeout(() => {
      el.querySelector('.num').textContent = CHAPTERS[i][0];
      decode(el.querySelector('h2'), CHAPTERS[i][1], 700);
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
    if (!S.paused) { S.t += dt * S.slow; update(dt * S.slow, dt); }
    render();
    requestAnimationFrame(frame);
  }

  let frameN = 0; // v6-gait: walkCam knows by it whether it had the camera on the last frame
  function update(dt, rdt) {
    frameN++; // v6-gait: frameN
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
    if (!['walk', 'wreck', 'wake', 'emerge'].includes(S.mode)) S.fade = Math.max(0, S.fade - dt);
    if (S.mode !== 'walk' && S.mode !== 'enter' && S.mode !== 'emerge' && S.grip > 0) { S.grip = 0; portalOff(); }
    switch (S.mode) {
      case 'boot': {
        const a = S.t * 0.012;
        // the star right behind it: an eclipse, off to the right of the words
        camera.position.set(1345 + Math.sin(a) * 30, 300 + Math.sin(S.t * 0.1) * 4, 2380 - a * 160);
        camera.lookAt(-120, 560, 0);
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
        if (S.mode === 'walk' && !S.climb && W.touch()) break; // v6-worlds: a glass takes you
        shipPhysics(dt);
        walkCam(dt); // v6-gait
        shakeCam(dt);
        if (S.heroCam) { camera.fov = 50; camera.updateProjectionMatrix(); S.heroCam(); } // v6-gait: the verify shots were framed at 50
        heroLights();
        if (S.walkT > 14) setHelp(freeLook ? 'Drag to look · Esc pause' : '');
        if (S.walkT > 18 || Math.hypot(S.pos.x, S.pos.z) < 1500) once('open', () => tx('One line is open'));
        if (S.pos.y > 100 && gateDist(S.pos) < 70) once('gate', () => tx('Entrance: unlisted', 5));
        break;
      }
      case 'transit': case 'world': { shots.clear(); W.frame(dt); S.heroCam?.(); break; } // v6-worlds. No shot fired at the top follows you through the glass
      case 'ship': {
        flyShip(dt);
        const sp01 = shipPhysics(dt);
        if (S.mode !== 'ship') break;
        guns(dt);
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
      case 'wreck': { shipPhysics(dt); wrecking(dt, rdt); break; }
      case 'wake': { shipPhysics(dt); waking(dt); heroLights(); shakeCam(dt); break; }
      case 'emerge': { shipPhysics(dt); emerging(dt); heroLights(); break; }
      case 'exit': {
        // through the tear: the black in it comes up and takes the page
        S.exitT += dt;
        const e = smooth(0, 1.25, S.exitT);
        S.pos.addScaledVector(fwd(S.facing), 2.6 * dt);
        inside.player.root.position.copy(S.pos); inside.player.root.rotation.y = S.facing; inside.player.animate(2.2, dt, S.t);
        inside.camera.position.lerp(tmp.copy(S.exitBy).setY(1.7), damp(1 + e * 5, dt));
        inside.dark = smooth(0.5, 1.25, S.exitT);
        if (S.exitT > 1.45) { inside.dark = 0; startEmerge(); }
        break;
      }
      case 'enter': {
        S.enterT += dt;
        const inward = tmp.copy(GATE.out).negate();
        const face = Math.atan2(GATE.out.x, GATE.out.z);
        const t = S.enterT;
        if (S.enterBy === 'ship') {
          S.sh.vel.lerp(inward.multiplyScalar(26), damp(2, dt));
          S.sh.pos.addScaledVector(S.sh.vel, dt);
          shipPhysics(dt);
          shipCam(20, dt);
          PU.uDeep.value = smooth(0, 2, t); final.uniforms.uDrag.value = smooth(0.4, 2.8, t) * 0.7;
          final.uniforms.uOpen.value = smooth(0.8, 3.0, t);
          if (t > 3.2) goInside();
          break;
        }
        // on foot, the last of it, close: the head in profile, the light wound round it, the body going to threads
        S.pos.addScaledVector(inward, 0.95 * dt * (1 - smooth(3.4, 4.4, t)));
        S.facing = lerpAngle(S.facing, face, damp(4, dt));
        hero.root.position.copy(S.pos); hero.root.rotation.y = S.facing;
        hero.animate((0.95 / HERO_K) * (1 - smooth(3.4, 4.4, t)), dt, S.t);
        S.yaw = S.yawT = lerpAngle(S.yawT, face, damp(2, dt));
        S.grip = lerp(S.grip, 1, damp(2.2, dt));
        PU.uClose.value = smooth(0, 0.8, t);
        PU.uDeep.value = lerp(PU.uDeep.value, 1, damp(1.4, dt)); PU.uLineK.value = lerp(PU.uLineK.value, 0.5 + smooth(3, 5, t) * 2.5, damp(3, dt));
        { // the camera comes round from behind the shoulder to the cheek
          const a = lerp(0.35, 1.72, smooth(0, 3.6, t)), r = lerp(3.4, 1.18, smooth(0, 2.4, t)) - smooth(3, 5.2, t) * 0.20;
          tmp2.copy(S.pos).setY(S.pos.y + 1.93);
          camWant.copy(tmp2).addScaledVector(fwd(face), -Math.cos(a) * r).addScaledVector(right(face), Math.sin(a) * r).setY(tmp2.y + 0.06 + 0.1 * Math.sin(t * 0.7));
          camera.position.lerp(camWant, damp(t < 0.6 ? 3 : 7, dt));
          m4.lookAt(camera.position, tmp2.addScaledVector(fwd(face), 0.10 + 0.12 * smooth(1.5, 3.5, t)), UP); q4.setFromRotationMatrix(m4);
          camera.quaternion.slerp(q4, damp(t < 0.6 ? 4 : 10, dt));
          S.shake = Math.max(S.shake, 0.02 + 0.06 * smooth(2.5, 5, t)); shakeCam(dt);
          camera.fov = lerp(camera.fov, 40, damp(1.4, dt)); camera.updateProjectionMatrix();
        }
        const d = smooth(3.3, 5.3, t);
        setDissolve(d * 0.72);
        if (t > 1) { const pts = sampleHero(); fx.emit({ n: Math.random() < (30 + 420 * d) * dt % 1 ? 1 + ((30 + 420 * d) * dt | 0) : (30 + 420 * d) * dt | 0, at: () => pts[(Math.random() * pts.length) | 0], vel: tmp3.copy(GATE.out).multiplyScalar(1.6 + 4 * d), spread: 0.9, drag: 0.6, life: 0.9, size: 0.007, color: Math.random() < 0.8 ? [2.6, 0.62, 0.10] : [0.35, 0.8, 2.4], colorJ: 0.5 }); }
        final.uniforms.uDrag.value = 0.10 + 0.10 * smooth(0.5, 3, t) + 0.7 * d;
        final.uniforms.uOpen.value = smooth(4.3, 5.7, t);
        heroLights();
        if (t > 5.9) goInside();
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
        const way = inside.wayOut(S.pos);
        if (way) { startExit(way); break; }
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
    const indoors = S.mode === 'inside' || S.mode === 'end' || S.mode === 'exit';
    if (!indoors) { fx.update(dt, camera, bufH.y); shots.update(dt); }
    final.uniforms.uFade.value = S.fade;
    W.after(dt); apex.update(camera, S.mode === 'transit'); if (S.world) return; // v6-worlds: nothing of the void is lit or moved from there
    // the line and the gate wake as you come close
    const aboard = S.mode === 'ship' || S.mode === 'wreck' || S.mode === 'collapse' || (S.mode === 'enter' && S.enterBy === 'ship');
    const p = aboard ? S.sh.pos : S.pos;
    tmp.copy(p).sub(SP);
    const dLine = Math.hypot(tmp.y, Math.max(Math.abs(tmp.x) + Math.abs(tmp.z) - 500, 0) * Math.SQRT1_2);
    U.uLine.value = (1 + clamp(1 - dLine / 700, 0, 1) * 0.5) * (0.9 + 0.1 * Math.sin(S.t * 0.9));
    ext.lineGlow.intensity = clamp(1 - dLine / 900, 0, 1) * 4.5e3;
    // flying, the subject's key light follows the ship instead: over the camera's shoulder, so the enamel reads white
    if (aboard) {
      key.distance = 90; key.intensity = 95 * (0.4 + 0.6 * U.uHaze.value); rim.intensity = 0;
      key.position.copy(camera.position).addScaledVector(UP, 9).addScaledVector(right(S.yaw), -8); key.target.position.copy(S.sh.pos);
    } else key.distance = 20;
    ext.uGate.value = (0.8 + 0.2 * Math.sin(S.t * 1.7)) * (1 + (S.mode === 'enter' ? S.enterT : 0));
    if (!indoors) {
      ext.follow(p);
      // the mass between you and the star takes the light off you too
      const t = rayStructure(tmp, SUN, 1400, wn);
      S.sunK = lerp(S.sunK, t > 0 && structureRadius(Math.abs(tmp.y)) > 0 ? 0.03 : t > 0 ? 0.12 : 1, damp(3, dt));
      ext.sun.intensity = 4.2 * S.sunK * (1 - S.grip) * U.uHaze.value;
      // the halo: where the body is, how tight it holds
      PU.uBody.value.set(S.pos.x, S.pos.y, S.pos.z, 1); if (S.grip > 0) { hero.headWorld(PU.uHead.value); PU.uHead.value.y += 0.115 * HERO_K; } PU.uYaw.value = S.facing;
      if (S.mode === 'walk' || S.mode === 'enter' || S.mode === 'emerge') PU.uGrip.value = S.enterBy === 'ship' && S.mode === 'enter' ? 0 : S.grip;
      ext.haloLight.intensity = S.grip * (1.6 + 0.9 * Math.sin(S.t * 9)); ext.haloLight.position.set(S.pos.x + Math.cos(S.t * 2.6) * 0.75, S.pos.y + 2.05, S.pos.z + Math.sin(S.t * 2.6) * 0.75);
      ext.haloLight.color.setRGB(...(Math.sin(S.t * 2.6 + 1) > 0 ? [1, 0.42, 0.16] : [0.3, 0.55, 1]));
      // the lamp under the nose
      // on foot it is the small one on the head, and it goes where you look (on a wall, drawn back: or it would light a coin of it)
      const flying = S.mode === 'ship' && !ship.wrecked && ship.lamps, afoot = S.mode === 'walk' || S.mode === 'wake';
      if (flying) { ship.lamps(lampO); U.uLampPos.value.copy(lampO.pos); U.uLampDir.value.copy(lampO.dir); }
      else if (afoot) { hero.headWorld(U.uLampPos.value).addScaledVector(UP, S.climb ? 1.1 : 0.35); if (S.climb) U.uLampPos.value.addScaledVector(fwd(S.facing), -4); U.uLampDir.value.copy(fwd(S.climb ? S.facing : S.yaw)).addScaledVector(UP, S.climb ? 0.12 : clamp(S.pitch - 0.16, -0.7, 0.8)).normalize(); }
      U.uLampK.value = lerp(U.uLampK.value, flying ? (S.dmg > 0.3 && Math.random() < S.dmg * 0.25 ? 0.2 : 1) : afoot ? (S.climb ? 1.1 : 0.5) * (1 - S.grip) : 0, damp(6, dt));
      ext.update(S.t, dt, camera, bufH.y);
      burn(dt);
    }
    C.frame(dt);
  }

  function render() {
    if (C.skip()) return;
    if (S.mode === 'inside' || S.mode === 'end' || S.mode === 'exit') {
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
      hero: () => { stand(SPAWN.clone(), 0, 0.06); S.heroCam = () => { camera.position.set(S.pos.x - 1.9, 1.5, S.pos.z - 3.1); camera.lookAt(S.pos.x, 1.15, S.pos.z); }; },
      heroBack: () => { stand(SPAWN.clone(), 0.2, 0.06); S.heroCam = () => { camera.position.set(S.pos.x + 1.6, 1.7, S.pos.z + 3.4); camera.lookAt(S.pos.x, 1.2, S.pos.z); }; },
      heroFace: () => { stand(SPAWN.clone(), 0, 0.06); S.heroCam = () => { camera.position.set(S.pos.x - 1.3, 2.0, S.pos.z - 0.1); camera.lookAt(S.pos.x, 1.96, S.pos.z); }; },
      heroWalk: () => { stand(SPAWN.clone(), -Math.PI / 2, 0.06); keys.add('KeyW'); S.heroCam = () => { camera.position.set(S.pos.x, 1.0, S.pos.z + 4.2); camera.lookAt(S.pos.x, 0.9, S.pos.z); }; },
      heroRun: () => { stand(SPAWN.clone(), -Math.PI / 2, 0.06); keys.add('KeyW'); keys.add('ShiftLeft'); S.heroCam = () => { camera.position.set(S.pos.x, 1.0, S.pos.z + 5); camera.lookAt(S.pos.x, 0.9, S.pos.z); }; },
      boost: () => { fly(new THREE.Vector3(-180, 300, 1150), -0.18, 0.02); S.crumbleT = 30; sh.vel.set(0, 0, -150); sh.boost = 1; sh.yaw = -0.18; keys.add('KeyW'); keys.add('ShiftLeft'); },
      boostSide: () => { fly(new THREE.Vector3(-180, 300, 1150), -0.18, 0.02); S.crumbleT = 30; sh.vel.set(0, 0, -150); sh.boost = 1; sh.yaw = -0.18; keys.add('KeyW'); keys.add('ShiftLeft'); S.heroCam = () => { camera.position.copy(sh.pos).add(new THREE.Vector3(16, 3, 8)); camera.lookAt(sh.pos.x, sh.pos.y - 1, sh.pos.z + 6); }; S.shipCamHook = true; },
      board: () => { stand(new THREE.Vector3(4, 0, 1594), -0.6, 0.1); use(); S.sh.kneel = 1; window.__hold = () => { if (S.actT > 1.25) S.actT = 1.25; }; },
      leave: () => { S.crumbleT = -1; S.mode = 'ship'; sh.land = 1; sh.want = 1; S.told.add('board'); use(); S.sh.kneel = 1; aim(-0.9, 0.12); window.__hold = () => { if (S.actT > 1.5) S.actT = 1.5; }; },
      // ?shot=summon&at=1.4 — the call, held at that many seconds after the throw
      summon: () => { stand(SPAWN.clone().add(new THREE.Vector3(-6, 0, 2)), 0.3, 0.12); S.facing = 0.3; S.yawT = S.yaw = 0.3; S.told.add('board'); callShip(); S.heroCam = () => { camera.position.copy(S.pos).add(new THREE.Vector3(9, 3.5, 6)); camera.lookAt(S.pos.x - 2.5, S.pos.y + 2.4, S.pos.z - 7); }; window.__hold = () => {}; },
      crater: () => { stand(SPAWN.clone(), 0.4, 0.3); S.pos.y = 7; S.grounded = false; S.vy = -2; S.heroCam = () => { camera.position.set(S.pos.x - 4.5, 4.2, S.pos.z + 5.5); camera.lookAt(S.pos.x, 0.3, S.pos.z); }; setTimeout(() => { S.paused = true; }, 1500); },
      dyno: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(46.4, 300, 46.4)); stand(p, Math.PI / 4 + 0.5, 0.15); S.pos.copy(p); S.facing = Math.PI / 4; S.told.add('board'); away(); startClimb(); setTimeout(() => { S.dynoQ = true; }, 400); setTimeout(() => { S.paused = true; }, 1050); },
      crash: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(85, 330, 85)); fly(p, Math.PI / 4, -0.05); sh.yaw = Math.PI / 4; sh.vel.copy(fwd(Math.PI / 4)).multiplyScalar(90); keys.add('KeyW'); },
      climb: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(48, 262, 48)); stand(p, Math.PI / 4, 0.25); S.facing = Math.PI / 4; S.told.add('board'); away(); keys.add('KeyW'); },
      climbHi: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(46.4, 290, 46.4)); stand(p, Math.PI / 4 + 0.5, 0.15); S.pos.copy(p); S.facing = Math.PI / 4; S.told.add('board'); away(); startClimb(); keys.add('KeyW'); },
      boostRamp: () => { fly(new THREE.Vector3(-180, 300, 1150), -0.18, 0.02); S.crumbleT = 30; sh.vel.set(0, 0, -30); sh.yaw = -0.18; setTimeout(() => { keys.add('KeyW'); keys.add('ShiftLeft'); }, 300); S.heroCam = () => { camera.position.copy(sh.pos).add(new THREE.Vector3(18, 4, 4)); camera.lookAt(sh.pos.x, sh.pos.y - 1, sh.pos.z + 5); }; },
      flyIn: () => { const p = G.clone().addScaledVector(OUT, 70).setY(SP.y + GATE.y + 8); fly(p, yawTo(p, G), -0.05); sh.yaw = yawTo(p, G); S.crumbleT = 30; keys.add('KeyW'); },
      climbTop: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(46.4, 386, 46.4)); stand(p, Math.PI / 4 + 0.5, 0.15); S.pos.copy(p); S.facing = Math.PI / 4; S.told.add('board'); away(); startClimb(); keys.add('KeyW'); },
      // the second ending, stage by stage, its clock pinned (collapse=…&t= runs free from t seconds after the strike)
      ...Object.fromEntries([['cFire', 'fire'], ['cHole', 'hole'], ['cImplode3', 'implode', 0.3], ['cImplode7', 'implode', 0.7], ['cVoid', 'void'], ['cFail', 'fail'], ['cCard', 'card'], ['collapse', 't']].map(([n, st, x]) =>
        [n, () => { const from = new THREE.Vector3(-420, 700, -1250); fly(from, yawTo(from, new THREE.Vector3(-40, 640, -380)), -0.03); S.crumbleT = 30; shipCam(21, 1); C.fire();
          C.seek(C.stage(st, x ?? +new URLSearchParams(location.search).get('t')), st !== 't'); }])),
      guns: () => { fly(new THREE.Vector3(-180, 420, 1150), -0.18, 0.12); S.crumbleT = 30; sh.vel.set(0, 0, -30); keys.add('KeyX'); },
      gunWall: () => { const p = SP.clone().add(new THREE.Vector3(150, 330, 150)); fly(p, Math.PI / 4, -0.12); sh.yaw = Math.PI / 4; S.crumbleT = 30; keys.add('KeyX'); },
      wreck: () => { S.crumbleT = 30; const p = SP.clone().add(new THREE.Vector3(95, 330, 95)); fly(p, Math.PI / 4, -0.05); sh.yaw = Math.PI / 4; sh.vel.copy(fwd(Math.PI / 4)).multiplyScalar(130); keys.add('KeyW'); keys.add('ShiftLeft'); },
      throatAt: () => { S.crumbleT = 30; const d = +(new URLSearchParams(location.search).get('d') ?? 26); stand(G.clone().addScaledVector(OUT, -d), yawTo(G, G.clone().addScaledVector(OUT, -40)), 0.02); S.told.add('board'); away(); },
      enterAt: () => { S.crumbleT = 30; stand(G.clone().addScaledVector(OUT, -48.5), yawTo(G, G.clone().addScaledVector(OUT, -60)), 0.02); S.told.add('board'); away(); keys.add('KeyW'); },
      emergeAt: () => { goInside(); S.reveal = 1; startEmerge(); },
      door: () => { goInside(); S.reveal = 1; S.pos.set(-2, 0, -24); aim(0.25, 0.02); cutDoor(); },
      doorBack: () => { goInside(); S.reveal = 1; S.pos.set(1.5, 0, -7); aim(Math.PI, 0.02); },
      jumpSide: () => { stand(SPAWN.clone(), -Math.PI / 2, 0.06); keys.add('KeyW'); setTimeout(() => { S.jumpQ = true; }, 700); S.heroCam = () => { camera.position.set(S.pos.x, 1.6, S.pos.z + 7); camera.lookAt(S.pos.x, 1.8, S.pos.z); }; },
      heroShip: () => { stand(new THREE.Vector3(5.5, 0, 1594.5), -2.4, 0); S.facing = -1.0; S.heroCam = () => { camera.position.set(1.2, 1.1, 1599.5); camera.lookAt(10, 3.6, 1588); }; },
      boostRear: () => { shots.boostSide(); S.heroCam = () => { camera.position.copy(sh.pos).add(new THREE.Vector3(13, 5, 13)); camera.lookAt(sh.pos.x, sh.pos.y - 1, sh.pos.z - 2); }; },
      shipClose: () => { stand(new THREE.Vector3(-4, 0, 1601), -2.2, -0.05); S.heroCam = () => { camera.position.set(-6, 3.2, 1606); camera.lookAt(8.5, 1.4, 1591); }; },
    };
    // v6-worlds: the summit, the glass, the planets. eye and giant are the frames you arrive on
    const summit = (x, z, y, pi) => { S.crumbleT = 30; stand(new THREE.Vector3(x, apex.deck + 0.2, z), y, pi); S.told.add('board'); away(); };
    const on = (n, x, z, y = 0, pi = 0) => { S.crumbleT = 30; away(); W.go(n); if (x !== undefined) { S.arrT = 20; S.pos.set(x, W.height(x, z), z); S.facing = y; aim(y, pi); body.classList.remove('is-cine'); } };
    Object.assign(shots, {
      apex: () => { fly(new THREE.Vector3(-46, apex.deck + 9, 62), -0.62, 0.1); S.crumbleT = 30; sh.pos.set(26, apex.deck + 15, 26); sh.yaw = 0.9; S.heroCam = () => { camera.position.set(-40, apex.deck + 5, 74); camera.lookAt(-3, apex.deck + 17, 0); }; },
      apexGround: () => { stand(SPAWN.clone(), 0, 0.3); S.heroCam = () => { camera.fov = 9; camera.updateProjectionMatrix(); camera.lookAt(0, apex.deck - 60, 0); }; },
      apexFar: () => { stand(SPAWN.clone(), 0, 0.5); S.heroCam = () => { camera.fov = 36; camera.updateProjectionMatrix(); camera.lookAt(0, apex.deck - 230, 0); }; },   // from the ground, where the ship waits
      apexNear: () => { summit(1, 17, 0.03, 0.14); },
      sphere1: () => { summit(-6.4, 6, 0.83, 0.02); }, sphere2: () => { summit(6.4, 6, -0.83, 0.02); },
      glass: () => { summit(-9, 3.2, 0.9, 0.02); keys.add('KeyW'); },
      eye: () => on(1), eyeWalk: () => { on(1, 4, -70); keys.add('KeyW'); }, eyeFar: () => on(1, 10, -900),
      giant: () => on(2), giantWalk: () => { on(2, -3, -46, 0.12); keys.add('KeyW'); }, back: () => on(1, 27, 42, Math.PI + 0.53, 0.02), back2: () => on(2, 27, 42, Math.PI + 0.53, 0.02),
      soles: () => { on(2, 0, -30, -Math.PI / 2); keys.add('KeyW'); S.heroCam = () => { camera.position.set(S.pos.x + 0.3, S.pos.y + 0.5, S.pos.z - 3.2); camera.lookAt(S.pos.x + 0.2, S.pos.y + 0.55, S.pos.z); camera.fov = 40; camera.updateProjectionMatrix(); }; },
      climbCap: () => { summit(9, 9, 0, 0); S.pos.set(11, 1086, 11); S.facing = Math.PI / 4; aim(Math.PI / 4, 0.1); keys.add('KeyW'); },
      collapseTop: () => { const f = new THREE.Vector3(60, 1150, 420); fly(f, yawTo(f, new THREE.Vector3(0, 1000, 0)), -0.32); S.crumbleT = 30; shipCam(21, 1); C.fire(); C.seek(+(new URLSearchParams(location.search).get('t') ?? 4), true); },
    });
    shots[SHOT]?.();
    // &at=seconds: played forward at 60 steps a second behind the picture, then held. The same frame every time
    const step = (sec, hz = 60) => { for (let i = 0, n = Math.round(sec * hz); i < n; i++) { S.t += S.slow / hz; update(S.slow / hz, 1 / hz); } }; // v6-gait: hz
    const until = new URLSearchParams(location.search).get('at');
    if (until !== null) { step(+until); S.paused = true; }
    window.__step = step;
    if (SHOT === 'boot') { body.classList.add('is-boot'); body.classList.remove('is-play'); S.mode = 'boot'; }
    window.__fps = () => 1 / (frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length);
    window.__S = S; window.__cam = camera; window.__inside = inside; window.__T3 = THREE; window.__C = C; window.__shots = shots; // film capture (verify/film.mjs)
    window.__keys = keys; window.__r = renderer;
  }
  window.__cam = camera; window.__dbg = { shots, fx, composer, ext, ship, hero, rim, key, final, apex, worlds: W }; // verify/play.mjs reads them; v6-worlds: apex, worlds
  requestAnimationFrame(frame);
}
