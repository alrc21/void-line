// The whole game with real input, in parts that run side by side, each in its own page: node verify/play.mjs [part...]
// Every wait is for something to be true, with a limit, so a slow machine changes the time and not the result.
import { chromium } from 'playwright';
const URL_ = process.env.URL || 'http://localhost:5199/', OUT = process.env.OUT || 'verify';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const MOUTH = [173, 708, 173], D = Math.SQRT1_2; // the gate, world space
const at = (d, dy = 0) => [MOUTH[0] + D * d, MOUTH[1] + dy, MOUTH[2] + D * d];

async function open(name) {
  const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 1 });
  const t = { p, name, out: [], fails: 0, errs: [] };
  await p.addInitScript(() => {
    const A = window.AudioContext; window.__ac = []; window.AudioContext = class extends A { constructor(...a) { super(...a); __ac.push(this); } };
    // every mode it goes through, in order
    window.__modes = []; const f = () => { const m = window.__S?.mode; if (m && m !== __modes.at(-1)) __modes.push(m); requestAnimationFrame(f); }; requestAnimationFrame(f);
  });
  p.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && t.errs.push(m.text().slice(0, 300)));
  p.on('pageerror', (e) => t.errs.push(e.message + ' ' + (e.stack?.split('\n')[1] ?? '')));
  t.S = (f, a) => p.evaluate(f, a);
  t.ok = (ok, what) => { t.out.push(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) t.fails++; return ok; };
  // what comes after depends on it: a part stops at the first one that never comes true
  t.until = async (what, f, a = null, ms = 15000) => { if (!t.ok(await p.waitForFunction(f, a, { timeout: ms }).then(() => true, () => false), what)) throw new Error('stopped there, in ' + await t.S(() => `${__S.mode} at ${__S.pos.toArray().map(Math.round)} / ship ${__S.sh.pos.toArray().map(Math.round)} v ${__S.sh.vel.length().toFixed(0)}`)); };
  t.hold = async (keys, ms) => { for (const k of keys) await p.keyboard.down(k); await p.waitForTimeout(ms); for (const k of keys) await p.keyboard.up(k); };
  t.shot = (n) => p.screenshot({ path: `${OUT}/play-${n}.jpg`, type: 'jpeg', quality: 80 });
  t.prompt = () => t.S(() => document.querySelector('#prompt').textContent);
  // state set by hand: standing somewhere / flying somewhere, looking at a point
  t.stand = (pos, yaw) => t.S(([pos, yaw]) => { __S.mode = 'walk'; __S.walkT = 20; __S.pos.set(...pos); __S.vel.set(0, 0, 0); __S.vy = 0; __S.grounded = true; __S.climb = false; __S.yaw = __S.yawT = __S.facing = yaw; __S.pitch = __S.pitchT = 0; __S.told.add('board'); }, [pos, yaw]);
  t.fly = (pos, look, vel = 0) => t.S(([pos, look, vel]) => { const s = __S, h = s.sh, dx = look[0] - pos[0], dy = look[1] - pos[1], dz = look[2] - pos[2];
    s.mode = 'ship'; s.told.add('board'); s.crumbleT = Math.max(s.crumbleT, 30); h.pos.set(...pos); h.want = h.land = 0; h.mat = 1; h.merge = 1; h.boost = 0; s.dmg = 0;
    s.yaw = s.yawT = h.yaw = Math.atan2(-dx, -dz); s.pitch = s.pitchT = Math.atan2(dy, Math.hypot(dx, dz)); h.vel.set(dx, dy, dz).normalize().multiplyScalar(vel); window.__dbg.hero.root.visible = false; }, [pos, look, vel]);
  await p.goto(URL_);
  await p.waitForFunction(() => !document.querySelector('#enter').disabled, null, { timeout: 40000 });
  await p.waitForTimeout(3200);
  return t;
}
const enter = async (t) => { await t.p.click('#enter'); await t.p.waitForTimeout(1500); await t.p.keyboard.press('KeyW'); await t.until('walking after the intro', () => __S.mode === 'walk'); };

const parts = {
  // boot → intro → walk → Q → board → lift off (the floor goes) → land on the terrace → leave → jump → fall → climb
  async start(t) {
    const { p, S } = t;
    t.ok((await S(() => document.querySelector('#boot h1').innerText)).toLowerCase().includes('null entry'), 'the title has turned into English');
    const other = process.env.SUBJECT ?? await S(() => document.querySelector('[data-choose="subject"] button[aria-pressed="false"]')?.dataset.id); // SUBJECT=avatar1 plays the whole run as that one
    if (other) {
      await p.click(`[data-choose="subject"] [data-id="${other}"]`); // choosing reloads with the choice in the hash
      await p.waitForFunction((o) => window.__pick?.subject === o && !document.querySelector('#enter').disabled, other, { timeout: 40000 });
      await p.waitForTimeout(3200);
    }
    await enter(t);
    t.ok(!other || await S(() => __pick.subject) === other, `another subject chosen on the boot card (${other})`);
    await S(() => { __S.yaw = __S.yawT = Math.atan2(-(__S.sh.pos.x - __S.pos.x), -(__S.sh.pos.z - __S.pos.z)); });
    await p.keyboard.down('KeyW'); await t.until('board prompt near the ship', () => document.querySelector('#prompt').textContent.includes('Board'), null, 25000); await p.keyboard.up('KeyW');
    await p.waitForTimeout(900); await p.keyboard.press('KeyQ');
    await t.until('Q calls the ship in front of you', () => __S.sh.mat === 1 && __S.callT < 0 && Math.hypot(__S.sh.pos.x - __S.pos.x, __S.sh.pos.z - __S.pos.z) < 16);
    await p.waitForTimeout(600); await p.keyboard.press('KeyE');
    await t.until('boarding: the body comes apart into the ship', () => __S.mode === 'board'); await t.until('boarded: one with the ship', () => __S.mode === 'ship');
    await t.hold(['Space'], 2200);
    await p.keyboard.press('KeyH'); await t.until('H shows the hint mark toward the opening', () => document.querySelector('#beacon').classList.contains('on'));
    t.ok(await S(() => __S.crumbleT) >= 0, 'the floor crumbles on take-off'); await t.shot('start-crumble');
    await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await t.until('Shift + W transforms the ship and it runs', () => __S.sh.boost > 0.9 && __S.sh.vel.length() > 60); await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
    await S(([x, y, z]) => { __S.sh.pos.set(x, y, z); __S.sh.vel.set(0, 0, 0); __S.yaw = __S.yawT = Math.PI / 4; __S.pitch = __S.pitchT = 0; }, at(30, 4));
    await t.until('landed on the terrace', () => __S.sh.land > 0.92); await p.waitForTimeout(300); await p.keyboard.press('KeyE');
    await t.until('leaving: it re-forms beside the hull', () => __S.mode === 'leave'); await t.until('standing on the terrace', () => __S.mode === 'walk' && Math.abs(__S.pos.y - 708) < 0.6); await t.shot('start-terrace');
    await p.waitForTimeout(800); await p.keyboard.press('Space'); await t.until('Space jumps', () => !__S.grounded && __S.pos.y > 708.8, null, 4000); await t.until('lands again', () => __S.grounded && Math.abs(__S.pos.y - 708) < 0.6);
    const safe = await S(() => __S.pos.toArray());
    await S(([x, y, z]) => { __S.pos.set(x, y, z); __S.grounded = false; }, at(260));
    await p.waitForTimeout(1500); await t.until('recovered onto the structure after falling', ([x, , z]) => Math.hypot(__S.pos.x - x, __S.pos.z - z) < 60 && __S.pos.y > 700, safe);
    await t.stand([48, 882, 48], Math.PI / 4);
    await p.keyboard.down('KeyW'); await t.until('W at a wall climbs it', () => __S.climb && __S.pos.y > 885); await p.keyboard.up('KeyW');
    const y0 = await S(() => __S.pos.y); await p.keyboard.press('ShiftLeft'); await t.until('Shift on a wall leaps up it', (y) => __S.climb && __S.pos.y > y + 2, y0, 5000);
    await p.keyboard.press('Space'); await t.until('Space lets go of the wall', () => !__S.climb, null, 3000);
  },
  // the throat: it shoves back, it takes you in; four chapters, a mark
  async portal(t) {
    const { p, S } = t; await enter(t);
    await S(() => { __S.crumbleT = 30; }); await t.stand(at(6), Math.PI / 4);
    await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft');
    await t.until('a front of light hits the body and shoves it back', () => __S.fronts > 0, null, 20000); await t.shot('portal-front');
    await t.until('the light winds itself round the head', () => __S.grip > 0.5, null, 25000); await t.shot('portal-throat');
    await t.until('the throat takes you', () => __S.mode === 'enter', null, 25000); await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
    await p.waitForTimeout(3600); await t.shot('portal-profile');
    await t.until('inside the drawing', () => __S.mode === 'inside', null, 9000);
    t.ok(await S(() => __S.grip === 0 && __dbg.ext.portal.u.uGrip.value === 0), 'and it has let go of you');
    for (const z of [-30, -75, -125, -172]) { await S((z) => { __S.pos.z = z; }, z); await p.waitForTimeout(700); }
    t.ok(await S(() => __S.chapter) === 3, 'all four chapters seen');
    await S(() => { __S.pos.set(-0.6, 0, -173); __S.vel.set(0, 0, 0); }); await t.until('a mark gives the designed view', () => __S.told.has('mark'));
  },
  // a way out cut with E, wherever you are; the ship is waiting; and in again
  async out(t) {
    const { p, S } = t; await enter(t);
    await S(() => { __S.crumbleT = 30; }); await t.stand(at(-51), Math.PI / 4); await p.keyboard.down('KeyW'); await t.until('inside', () => __S.mode === 'inside'); await p.keyboard.up('KeyW');
    await S(() => { __S.reveal = 1; __S.pos.set(4, 0, -150); __S.yaw = __S.yawT = 0.6; __S.vel.set(0, 0, 0); });
    await p.waitForTimeout(400); t.ok((await t.prompt()).includes('way out'), 'the prompt says there is a way out');
    await p.keyboard.press('KeyE'); await p.waitForTimeout(1500); await t.shot('portal-door'); t.ok(await S(() => __S.mode) === 'inside', 'E cuts it and leaves the choice to you');
    await S(() => { __S.yaw = __S.yawT = 0.6; }); await p.keyboard.down('KeyW'); await t.until('walking through it', () => __S.mode === 'exit', null, 12000); await p.keyboard.up('KeyW');
    await t.until('out of the mouth of the structure', () => __S.mode === 'emerge'); await p.waitForTimeout(2500); await t.shot('portal-emerge');
    await t.until('and walking, outside', () => __S.mode === 'walk' && !document.body.classList.contains('is-inside') && !document.body.classList.contains('is-cine')); await p.waitForTimeout(700); await t.shot('portal-out');
    t.ok(await S(() => __S.grounded && Math.abs(__S.pos.y - 708) < 0.6 && __S.sh.mat === 1 && __S.sh.pos.distanceTo(__S.pos) < 40), 'on the terrace, the ship standing by');
    await p.waitForTimeout(1500); t.ok(await S(() => __S.mode) === 'walk', 'it does not swallow you again on the spot');
    await S(() => { __S.yaw = __S.yawT = Math.atan2(-(__S.sh.pos.x - __S.pos.x), -(__S.sh.pos.z - __S.pos.z)); }); await p.keyboard.down('KeyW'); await t.until('the ship can be boarded', () => document.querySelector('#prompt').textContent.includes('Board'), null, 20000); await p.keyboard.up('KeyW');
    await p.waitForTimeout(500); await p.keyboard.press('KeyE'); await t.until('and flown', () => __S.mode === 'ship');
    await t.stand(at(-44), Math.PI / 4); await p.keyboard.down('KeyW'); await t.until('the way in still works a second time', () => __S.mode === 'inside', null, 30000); await p.keyboard.up('KeyW');
  },
  // the opening behind you is a way out too; the first ending; out of it by either door
  async ending(t) {
    const { p, S } = t; await enter(t);
    await S(() => { __S.crumbleT = 30; }); await t.stand(at(-51), Math.PI / 4); await p.keyboard.down('KeyW');
    await t.until('inside', () => __S.mode === 'inside', null, 15000); await p.keyboard.up('KeyW');
    await S(() => { __S.reveal = 1; __S.yaw = __S.yawT = Math.PI; }); await p.keyboard.down('KeyW'); await t.until('back out through the opening you came by', () => __S.mode === 'emerge', null, 15000); await p.keyboard.up('KeyW');
    await p.waitForTimeout(1500); await p.keyboard.press('KeyW'); await t.until('a key hurries the walk out', () => __S.mode === 'walk', null, 3000);
    await t.stand(at(-51), Math.PI / 4); await S(() => { __S.noEnter = false; }); await p.keyboard.down('KeyW'); await t.until('in again', () => __S.mode === 'inside', null, 15000);
    await S(() => { __S.pos.set(0, 0, -204); __S.yaw = __S.yawT = 0; }); await t.until('the end begins', () => __S.mode === 'end'); await p.keyboard.up('KeyW');
    await S(() => { __S.endT = Math.max(__S.endT, 14); }); await p.waitForTimeout(2500); await t.shot('ending-flood');
    await S(() => { __S.endT = Math.max(__S.endT, 23); }); await t.until('file closed card on black', () => document.querySelector('#end').className.includes('s3')); await p.waitForTimeout(2200); await t.shot('ending-card');
    await p.click('#walkout'); await t.until('the card lets you walk back out', () => __S.mode === 'emerge'); await t.until('onto the terrace', () => __S.mode === 'walk' && __S.pos.y > 700);
    t.ok(await S(() => !document.querySelector('#end').className), 'the card is gone');
    await t.stand(at(-51), Math.PI / 4); await S(() => { __S.noEnter = false; }); await p.keyboard.down('KeyW'); await t.until('in a third time', () => __S.mode === 'inside', null, 15000);
    await S(() => { __S.pos.set(0, 0, -204); __S.yaw = __S.yawT = 0; }); await t.until('the end again', () => __S.mode === 'end'); await p.keyboard.up('KeyW');
    await S(() => { __S.endT = Math.max(__S.endT, 23); }); await t.until('the card again', () => document.querySelector('#end').className.includes('s3')); await p.waitForTimeout(2200);
    await p.click('#again'); await t.until('or returns you to the floor, whole again', () => __S.mode === 'walk' && __S.crumbleT < 0 && __S.pos.z > 1590);
  },
  // a glancing hit hurts; a hard one breaks the ship; you get up on whatever there is; Q brings another
  async wreck(t) {
    const { p, S } = t; await enter(t);
    // over the void: a hit that only hurts, then one that does not
    await t.fly([240, 950, 0], [0, 950, 0], 22); await S(() => { __S.sh.mat = 1; __dbg.ship.mend?.(); }); await p.keyboard.down('KeyW');
    await t.until('a slow hit leaves a mark and a number', () => __S.dmg > 0.05, null, 15000); await p.keyboard.up('KeyW');
    t.ok(await S(() => __S.mode) === 'ship', 'and you keep flying'); await p.waitForTimeout(400); t.ok((await S(() => document.querySelector('.readouts').textContent)).includes('Hull'), 'the readout counts the hull'); await t.shot('wreck-hurt');
    await t.fly([420, 760, 380], [0, 740, 0], 140); await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft');
    await t.until('flat out into the structure: it comes apart', () => __S.mode === 'wreck', null, 8000); await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft'); await p.waitForTimeout(1300); await t.shot('wreck-void');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); const w0 = await S(() => [__S.paused, __S.wreckT]); await p.waitForTimeout(600); t.ok(w0[0] && await S((w) => __S.wreckT === w, w0[1]), 'Esc holds the wreck in the air'); await p.keyboard.press('Escape');
    await t.until('thrown clear', () => __S.mode === 'wake'); await p.waitForTimeout(2300); await t.shot('wreck-wake');
    await t.until('standing on a ledge of the structure, not in the void', () => __S.mode === 'walk' && __S.grounded && __S.pos.y > 700); const y = await S(() => __S.pos.y); await p.waitForTimeout(1500);
    t.ok(await S((y) => __S.mode === 'walk' && Math.abs(__S.pos.y - y) < 1, y), 'and it stays under your feet'); t.ok((await t.prompt()).includes('Call the ship'), 'the prompt offers another ship');
    await p.keyboard.press('KeyQ'); await t.until('Q: a new one, whole', () => __S.sh.mat === 1 && __S.dmg === 0 && !(__dbg.ship.wrecked) && __S.callT < 0, null, 12000); await t.shot('wreck-new');
    await S(() => { const h = __S.sh.pos; __S.pos.set(h.x + 5, __S.pos.y, h.z + 5); }); await p.waitForTimeout(700);
    const can = (await t.prompt()).includes('Board'); if (can) { await p.keyboard.press('KeyE'); await t.until('and it flies', () => __S.mode === 'ship', null, 9000); } else t.ok(false, 'the new ship can be boarded');
    // what drifts is solid too
    await S(() => { const b = __dbg.ext.slabs.list.filter((s) => s.L > 16 && s.dead <= 0 && s.pos.distanceTo({ x: 0, y: 620, z: 0 }) > 700)[0]; window.__b = b; });
    const bp = await S(() => __b.pos.toArray()); await t.fly([bp[0] + 160, bp[1], bp[2]], bp, 170); await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft');
    await t.until('a drifting block breaks it as well', () => __S.mode === 'wreck' || __S.dmg > 0.3, null, 6000); await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
  },
  // the ordinary guns: they mark, they break what drifts, they never unmake the structure
  async guns(t) {
    const { p, S } = t; await enter(t);
    await t.fly([300, 950, 300], [0, 930, 0]); await p.waitForTimeout(500); t.ok((await t.prompt()).includes('Fire'), 'the prompt says how to fire');
    await t.until('the sight is up', () => getComputedStyle(document.querySelector('#sight')).opacity > 0.3, null, 3000);
    await p.keyboard.down('KeyX'); await p.waitForTimeout(500); await t.shot('guns-wall'); await p.waitForTimeout(3500); await p.keyboard.up('KeyX');
    t.ok(await S(() => __S.mode === 'ship' && !__S.cl && __dbg.ext.structure.visible), 'thirty rounds into the wall: it is still there, and nothing collapses');
    const hp = await S(() => { const b = __dbg.ext.slabs.list.filter((s) => s.L > 9 && s.L < 22 && s.dead <= 0).sort((a, c) => a.pos.distanceTo(__S.sh.pos) - c.pos.distanceTo(__S.sh.pos)).find((s) => s.pos.distanceTo({ x: 0, y: 620, z: 0 }) > 640); window.__b = b; return b.pos.toArray(); });
    await t.fly([hp[0] * 1.12, hp[1], hp[2] * 1.12 + 40], hp); await p.keyboard.down('KeyX');
    for (let i = 0; i < 20 && !(await S(() => __b.dead > 0)); i++) { await S(() => { const h = __S.sh.pos, c = __cam.position, q = __b.pos; const dx = q.x - c.x, dy = q.y - c.y, dz = q.z - c.z; __S.yaw = __S.yawT = Math.atan2(-dx, -dz); __S.pitch = __S.pitchT = Math.atan2(dy, Math.hypot(dx, dz)); }); await p.waitForTimeout(400); }
    await p.keyboard.up('KeyX'); t.ok(await S(() => __b.dead > 0), 'a drifting block breaks under fire'); await t.shot('guns-slab');
    // what the sight covers is what gets hit: far, near, and with the wall close behind
    for (const off of [160, 60, 34]) {
      const q = await S(() => { const b = __dbg.ext.slabs.list.filter((s) => s.L > 12 && s.dead <= 0 && Math.hypot(s.pos.x, s.pos.z) > 700 && !s.used)[0]; b.used = 1; b.hp = 99; window.__b = b; return b.pos.toArray(); });
      const l = Math.hypot(q[0], q[2]); await t.fly([q[0] * (1 + off / l), q[1], q[2] * (1 + off / l)], q); await p.waitForTimeout(500);
      await S(() => { const w = (a) => Math.atan2(Math.sin(a), Math.cos(a)), D = __cam.position.clone(); // the view sits a little above the pitch: close the loop on it
        const f = () => { __cam.getWorldDirection(D); const c = __cam.position, q = __b.pos, dx = q.x - c.x, dy = q.y - c.y, dz = q.z - c.z; __S.yaw = __S.yawT = __S.yaw + 0.2 * w(Math.atan2(-dx, -dz) - Math.atan2(-D.x, -D.z)); __S.pitch = __S.pitchT = __S.pitch + 0.2 * (Math.atan2(dy, Math.hypot(dx, dz)) - Math.asin(D.y)); window.__aim = requestAnimationFrame(f); }; f(); });
      await p.waitForTimeout(900);
      await p.keyboard.down('KeyX'); await p.waitForTimeout(700); await p.keyboard.up('KeyX'); await p.waitForTimeout(300); await S(() => cancelAnimationFrame(__aim));
      t.ok(await S(() => __b.hp <= 97), `at ${off} m the shots land on what the sight covers (${await S(() => 99 - __b.hp)} hits)`);
    }
    await t.fly([-420, 700, -1250], [-40, 688, -380]); await t.until('F is offered apart from Fire', () => document.querySelector('#prompt').textContent.includes('Unmake'));
  },
  // the second ending: F, the void, the failing program, NULL ENTRY; and the world back
  async collapse(t) {
    const { p, S } = t; await enter(t); const far = [[-420, 700, -1250], [-40, 688, -380]];
    await t.fly([-170, 700, -400], [-40, 699, -380]); await p.waitForTimeout(900); t.ok(!(await t.prompt()).includes('Unmake'), 'no F from point-blank');
    await t.fly(...far); await t.until('F prompt when the structure is in the sights', () => document.querySelector('#prompt').textContent.includes('Unmake'));
    await p.keyboard.down('KeyX'); await p.waitForTimeout(1500); await p.keyboard.up('KeyX'); await p.waitForTimeout(1400); t.ok(await S(() => __dbg.fx.marks) > 0, 'shots leave their marks in the stone');
    await p.keyboard.press('KeyF'); await t.until('F fires: the collapse takes the ship and the camera', () => __S.mode === 'collapse' && !!__S.cl); await t.until('the seed struck: the singularity is open', () => __S.cl.t > 3.4); t.ok(await S(() => __dbg.fx.marks === 0 && __dbg.shots.live === 0), 'and the marks and the shots went with the stone'); await t.shot('collapse-hole');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); const a = await S(() => [__S.paused, __S.cl.t, __ac.map((c) => c.state).join()]); await p.waitForTimeout(1200); const c = await S(() => [__S.cl.t, __ac.map((c) => c.state).join()]);
    t.ok(a[0] && a[1] === c[0] && !c[1].includes('running'), 'Esc pauses the collapse, picture and sound'); await p.keyboard.press('Escape'); await t.until('and resumes it', (x) => !__S.paused && __S.cl.t > x && __ac.some((c) => c.state === 'running'), c[0]);
    await S(() => { __S.cl.t = 1.15 + 9; }); await p.waitForTimeout(700); await t.shot('collapse-implode');
    await S(() => { __S.cl.t = 1.15 + 19.3; }); await t.until('the void: the ship is yours again', () => __S.mode === 'ship');
    const y = await S(() => __S.sh.pos.y); await t.hold(['Space'], 1200); t.ok(await S((y) => __S.sh.pos.y > y + 3, y), 'it still flies'); await p.keyboard.down('KeyX'); await p.waitForTimeout(500); await p.keyboard.up('KeyX');
    await S(() => { __S.sh.pos.set(0, 620, 0); __S.sh.vel.set(0, 0, 0); }); await p.waitForTimeout(500); t.ok(await S(() => Math.hypot(__S.sh.pos.x, __S.sh.pos.z) < 6 && __S.mode === 'ship'), 'nothing is solid where the structure was'); await t.shot('collapse-void');
    await p.keyboard.down('KeyX'); await p.waitForTimeout(900); await p.keyboard.up('KeyX'); await p.waitForTimeout(500);
    t.ok(await S(() => __dbg.fx.marks === 0), 'firing into the void marks nothing');
    await S(() => { __S.cl.t = 1.15 + 34; }); await t.until('the program fails: the readouts corrupt', () => document.querySelector('.readouts dt').textContent !== 'Opening' || document.querySelector('#hud .wm').textContent !== 'VOID: L.I.N.E'); await t.shot('collapse-fail');
    await S(() => { __S.cl.t = 1.15 + 42; }); await t.until('on black: NOTHING EXISTS.', () => __S.mode === 'null' && document.querySelector('#end .e1').textContent === 'Nothing exists.');
    await S(() => { __S.cl.t = 1.15 + 51; }); await t.until('the card: NULL ENTRY', () => document.querySelector('#end').className.includes('s3') && document.querySelector('#end .label').textContent === 'Null entry'); await p.waitForTimeout(2200); await t.shot('collapse-null');
    t.ok(await S(() => document.querySelector('#walkout').hidden), 'no walking out of nothing');
    await p.click('#again'); await t.until('returned: the world and the old ending restored', () => __S.mode === 'walk' && !__S.cl && __S.crumbleT < 0 && document.querySelector('#end .label').textContent === 'File closed'); await p.waitForTimeout(900); await t.shot('collapse-back');
    await S(([x, y, z]) => { __S.pos.set(x, y + 0.2, z); __S.vel.set(0, 0, 0); __S.grounded = false; __S.vy = 0; }, at(24)); await t.until('the structure holds you again', () => __S.grounded && Math.abs(__S.pos.y - 708) < 0.6);
    await t.fly(...far); await p.waitForTimeout(900); await p.keyboard.press('KeyF'); await t.until('and can be unmade again', () => __S.mode === 'collapse' && __S.cl.t > 1.15);
  },
  // v6-worlds: the summit. Land on it, walk into each glass, walk its dunes, walk back out through the glass; and when the structure is unmade, so is the way
  async worlds(t) {
    const { p, S } = t; await enter(t); const DECK = 1120;
    const heights = async (what, ms, keys) => { // walk with the keyboard and compare the feet with the ground on every frame
      await S(() => { const a = window.__walk = { x: __S.pos.x, z: __S.pos.z, max: 0, lo: 1e9, hi: -1e9, n: 0, on: true }; const f = () => { if (!a.on) return; const e = Math.abs(__S.pos.y - __dbg.worlds.height(__S.pos.x, __S.pos.z)); a.max = Math.max(a.max, e); a.lo = Math.min(a.lo, __S.pos.y); a.hi = Math.max(a.hi, __S.pos.y); a.n++; requestAnimationFrame(f); }; f(); });
      for (const k of keys) await p.keyboard.down(k); await t.until(`${what}: twenty metres on foot`, () => Math.hypot(__S.pos.x - __walk.x, __S.pos.z - __walk.z) > 20, null, ms); for (const k of keys) await p.keyboard.up(k);
      const r = await S(() => { __walk.on = false; return __walk; }); t.ok(r.max < 0.05 && r.hi - r.lo > 0.5, `and the feet stay on the dune (off by ${(r.max * 100).toFixed(1)} cm at most, ${(r.hi - r.lo).toFixed(1)} m up and down, ${r.n} frames)`);
    };
    const face = (x, z) => S(([x, z]) => { __S.yaw = __S.yawT = Math.atan2(-(x - __S.pos.x), -(z - __S.pos.z)); __S.pitch = __S.pitchT = 0; }, [x, z]);
    const lights = () => S(() => { let n = 0; __dbg.ext.scene.traverseVisible((o) => { if (o.isLight) n++; }); return n; });
    const l0 = await lights();
    await t.fly([0, DECK + 12, 11], [0, DECK + 12, -100]); await p.keyboard.down('KeyC'); await p.waitForTimeout(900); await p.keyboard.up('KeyC');
    await t.until('the ship sets down on the landing', () => __S.sh.land > 0.92 && Math.abs(__S.sh.pos.y - 1120) < 8, null, 20000); await p.waitForTimeout(400); await p.keyboard.press('KeyE');
    await t.until('and you stand on it', (y) => __S.mode === 'walk' && __S.grounded && Math.abs(__S.pos.y - y) < 0.1, DECK, 12000); await p.waitForTimeout(900); await t.shot('worlds-summit');
    const drawn = () => S(() => { const out = []; let n = 0; __dbg.ext.scene.traverse((o) => { if (!o.geometry) return; n++; if (o.geometry._listeners?.dispose?.length) out.push(`${o.geometry.id} ${o.name || o.parent?.name || o.type}`); }); return { n, out }; }), d0 = await drawn();
    const progs = await S(() => __dbg.composer.renderer.info.programs.length), mem = await S(() => [__dbg.composer.renderer.info.memory.geometries, __dbg.composer.renderer.info.memory.textures].join());
    for (const n of [1, 2]) {
      const bx = n === 1 ? -13 : 13; await t.stand([bx * 0.55, DECK, 3.2], 0); await face(bx, 0);
      await t.until(`glass ${n}: the prompt`, () => document.querySelector('#prompt').textContent.includes('Into the glass'));
      await p.keyboard.down('KeyW'); await t.until('it takes you', () => __S.mode === 'transit', null, 12000); const t0 = Date.now();
      await p.waitForTimeout(1500); await t.shot(`worlds-glass${n}`);
      await t.until(`planet ${n}`, (n) => __S.mode === 'world' && __S.world === n, n, 5000); t.out.push(`       (${((Date.now() - t0) / 1000).toFixed(1)} s in the glass)`); await p.keyboard.up('KeyW');
      t.ok(await S(() => { let n = 0; const seen = (o, on) => { on = on && o.visible; if (on && (o.isMesh || o.isPoints) && !o.isLight) n++; o.children.forEach((c) => seen(c, on)); }; for (const o of [__dbg.ext.structure, __dbg.ship.root, __dbg.ext.sky, __dbg.ext.slabs.group]) seen(o, true); return n === 0 && __dbg.worlds.group.visible; }), 'the void is put away'); await p.waitForTimeout(1200); await t.shot(`worlds-arrive${n}`);
      await t.until('the picture is held, then it is yours', () => __S.arrT > 3.8);
      await heights(`planet ${n}`, 30000, ['KeyW']); await t.shot(`worlds-walk${n}`);
      await p.keyboard.press('KeyQ'); await t.until('Q: nothing comes', () => document.querySelector('#tx').textContent.length > 8 && __S.callT < 0, null, 3000);
      await p.keyboard.press('KeyF'); await p.keyboard.down('KeyX'); await p.waitForTimeout(400); await p.keyboard.up('KeyX'); t.ok(await S(() => __S.mode === 'world' && !__S.cl && __dbg.shots.live === 0), 'F and X do nothing here');
      await p.keyboard.press('Escape'); await p.waitForTimeout(250); const at = await S(() => [__S.paused, __S.t]); await p.waitForTimeout(400); t.ok(at[0] && await S((x) => __S.t === x, at[1]), 'Esc pauses'); await p.keyboard.press('Escape'); await t.until('and resumes', () => !__S.paused, null, 3000);
      await p.keyboard.press('Space'); await t.until('Space jumps', () => !__S.grounded, null, 3000); await t.until('and the dune is there to land on', () => __S.grounded, null, 5000);
      const b = await S(() => __dbg.worlds.back.toArray()); await face(b[0], b[2]);
      await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await t.until('back into the glass', () => __S.mode === 'transit', null, 40000); await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW');
      await t.until('on the summit again', (y) => __S.mode === 'walk' && !__S.world && Math.abs(__S.pos.y - y) < 0.1, DECK, 6000); await p.waitForTimeout(1300); await t.shot(`worlds-back${n}`);
      t.ok(await S(() => __S.mode === 'walk' && __dbg.ext.structure.visible && __dbg.final.uniforms.uWorld.value === 0 && __dbg.final.uniforms.uVeil.value.w === 0 && !document.body.classList.contains('is-cine')), 'the void as it was, and it does not take you again on the spot'); t.ok(await S(() => !__dbg.apex.inGlass(__cam.position)), 'and the camera is outside the glass');
    }
    t.ok(await lights() === l0, 'no light was added or lost');
    const p1 = await S(() => __dbg.composer.renderer.info.programs.length), m1 = await S(() => [__dbg.composer.renderer.info.memory.geometries, __dbg.composer.renderer.info.memory.textures].join()); const d1 = await drawn(), first = d1.out.filter((x) => !d0.out.includes(x));
    t.ok(p1 === progs && m1 === mem && d1.n === d0.n && !first.length, `nothing was compiled, created or drawn for the first time on the way (programs ${progs} → ${p1}, geometries,textures on the GPU ${mem} → ${m1}, things in the scene ${d0.n} → ${d1.n}, first drawn: ${first.join(', ') || 'none'})`);
    await t.fly([-420, 700, -1250], [-40, 688, -380]); await p.waitForTimeout(900); await p.keyboard.press('KeyF'); await t.until('unmade', () => __S.mode === 'collapse' && __S.cl.t > 1.15);
    t.ok(await S(() => __dbg.apex.near({ x: -13, y: 1120, z: 1 }, 6) === 0 && __dbg.apex.ground({ x: 0, y: 1120, z: 5 }) === null), 'from the strike there is no landing and no way in');
    await S(() => { __S.cl.t = 1.15 + 13; }); await p.waitForTimeout(400); t.ok(await S(() => !__dbg.apex.group.visible && __dbg.ext.structure.children.some((c) => c.type === 'Group' && c !== __dbg.apex.group && c.visible)), 'the instrument is gone before the last of the structure is');
    await S(() => { __S.cl.t = 1.15 + 19.6; }); await t.until('the void', () => __S.mode === 'ship');
    await S(() => { __S.sh.pos.set(-13, 1123, 0); __S.sh.vel.set(0, 0, 0); }); await p.waitForTimeout(600); t.ok(await S(() => __S.mode === 'ship' && !__S.world && !__dbg.apex.group.visible && Math.hypot(__S.sh.pos.x + 13, __S.sh.pos.z) < 4), 'where the glass was there is nothing to touch or enter');
    await S(() => { __S.cl.t = 1.15 + 51; }); await t.until('the card', () => document.querySelector('#end').className.includes('s3')); await p.waitForTimeout(2200); await p.click('#again'); await t.until('returned', () => __S.mode === 'walk' && !__S.cl);
    await p.waitForTimeout(300); t.ok(await S(() => __dbg.apex.group.visible && __dbg.apex.ground({ x: 0, y: 1120, z: 5 }) === 1120), 'and the instrument stands on the structure again');
  },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(parts), queue = [...names], t0 = Date.now();
let bad = 0;
await Promise.all(Array.from({ length: +(process.env.J || 3) }, async () => {
  for (let n; (n = queue.shift());) {
    const t0 = Date.now(); let t;
    try { t = await open(n); await parts[n](t); } catch (e) { (t ??= { out: [], errs: [], fails: 0 }).out.push('  FAIL threw: ' + e.message.split('\n')[0]); t.fails++; }
    if (t.p) { const m = await t.p.evaluate(() => window.__modes.join(' ')).catch(() => ''); t.out.push('  modes: ' + m); await t.p.close(); }
    bad += t.fails + t.errs.length;
    console.log([`── ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`, ...t.out, ...t.errs.map((e) => '  ERROR ' + e)].join('\n'));
  }
}));
console.log(bad ? `${bad} FAILED` : 'all checks passed', `(${((Date.now() - t0) / 1000).toFixed(0)} s)`);
await b.close();
process.exit(bad ? 1 : 0);
