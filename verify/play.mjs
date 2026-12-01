// Full run with real input: boot → intro → walk → board → lift off (the floor goes) → land on the gate terrace
// → leave the ship → walk off an edge and come back → walk into the opening → inside → chapters → a mark
// → the end floods → return.
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 1 });
// hitches: any frame over 50 ms after the boot card, with the mode it happened in
await p.addInitScript(() => { window.__hitch = []; let last = 0; const f = (t) => { if (last && t - last > 50 && window.__S && __S.mode !== 'boot') __hitch.push(`${__S.mode} ${Math.round(t - last)}ms`); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
// the audio clock, to see that Esc stops the collapse's sound with the picture
await p.addInitScript(() => { const A = window.AudioContext; window.__ac = []; window.AudioContext = class extends A { constructor(...a) { super(...a); __ac.push(this); } }; });
const errs = [];
p.on('console', m => m.type() === 'error' && !m.text().includes('404') && errs.push(m.text()));
p.on('pageerror', e => errs.push(e.message));
const S = (f, a) => p.evaluate(f, a);
const fails = [];
const expect = (ok, what) => { console.log(ok ? '  ok  ' : '  FAIL', what); if (!ok) fails.push(what); };
const log = async (label) => console.log(label.padEnd(26), await S(() => JSON.stringify({ m: __S.mode, p: __S.pos.toArray().map(Math.round), sh: __S.sh.pos.toArray().map(Math.round), land: +__S.sh.land.toFixed(2), crumble: +__S.crumbleT.toFixed(1), ch: __S.chapter })));
const hold = async (keys, ms) => { for (const k of keys) await p.keyboard.down(k); await p.waitForTimeout(ms); for (const k of keys) await p.keyboard.up(k); };
const MOUTH = [173, 708, 173], OUT = [Math.SQRT1_2, 0, Math.SQRT1_2]; // the gate, world space
const at = (d, dy = 0) => MOUTH.map((v, i) => v + OUT[i] * d + (i === 1 ? dy : 0));

await p.goto(process.env.URL || 'http://localhost:5199/');
await p.waitForFunction(() => !document.querySelector('#enter').disabled, null, { timeout: 30000 });
await p.waitForTimeout(3200);
await p.click('[data-skin="black"]');
await p.click('#enter');
await p.waitForTimeout(2500); await p.keyboard.press('KeyW'); // skip intro
await p.waitForTimeout(1500); await log('after intro');
expect(await S(() => __S.mode) === 'walk', 'walking after the intro');
expect(await S(() => __S.skin) === 'black', 'obsidian subject chosen');
// face the ship and walk until the prompt comes (a heavy walk: it takes a few seconds)
await S(() => { const y = Math.atan2(-(__S.sh.pos.x - __S.pos.x), -(__S.sh.pos.z - __S.pos.z)); __S.yaw = __S.yawT = y; });
await p.keyboard.down('KeyW');
await p.waitForFunction(() => document.querySelector('#prompt').textContent.includes('Board'), null, { timeout: 12000 }).catch(() => {});
await p.keyboard.up('KeyW'); await p.waitForTimeout(900); await log('walked');
expect((await S(() => document.querySelector('#prompt').textContent)).includes('Board'), 'board prompt near the ship');
// Q: the shard is thrown and the ship assembles where it lands, ahead of you
await p.keyboard.press('KeyQ'); await p.waitForTimeout(3600);
expect(await S(() => __S.sh.mat === 1 && Math.hypot(__S.sh.pos.x - __S.pos.x, __S.sh.pos.z - __S.pos.z) < 16), 'Q calls the ship in front of you');
await p.screenshot({ path: 'verify/play-1-called.png' });
await p.keyboard.press('KeyE'); await p.waitForTimeout(400);
expect(await S(() => __S.mode) === 'board', 'boarding: the body comes apart into the ship');
await p.waitForTimeout(1900); await p.screenshot({ path: 'verify/play-1-board.png' });
await p.waitForFunction(() => __S.mode === 'ship', null, { timeout: 8000 }).catch(() => {});
expect(await S(() => __S.mode) === 'ship', 'boarded: one with the ship');
console.log('  board took', await S(() => __S.actT.toFixed(1)), 's');
await hold(['Space'], 2200); await log('rose');
await p.keyboard.press('KeyH'); await p.waitForTimeout(300);
expect(await S(() => document.querySelector('#beacon').classList.contains('on')), 'H shows the hint mark toward the opening');
expect(await S(() => __S.crumbleT) >= 0, 'the floor crumbles on take-off');
await p.screenshot({ path: 'verify/play-1-crumble.png' });
// the transform: Shift + W opens the drive
await hold(['KeyW', 'ShiftLeft'], 1600);
expect(await S(() => __S.sh.boost > 0.9 && __S.sh.vel.length() > 60), 'Shift + W transforms the ship and it runs');
await p.screenshot({ path: 'verify/play-1-boost.png' });
// fly over to the gate terrace and let go: it settles on its own
await S(([x, y, z]) => { __S.sh.pos.set(x, y, z); __S.sh.vel.set(0, 0, 0); __S.yaw = __S.yawT = Math.PI / 4; __S.pitch = __S.pitchT = 0; }, at(30, 4));
await p.waitForTimeout(3500); await log('settled on the terrace');
expect(await S(() => __S.sh.land) > 0.92, 'landed on the terrace');
await p.keyboard.press('KeyE'); await p.waitForTimeout(400);
expect(await S(() => __S.mode) === 'leave', 'leaving: it re-forms beside the hull');
await p.waitForTimeout(1200); await p.screenshot({ path: 'verify/play-2-leave.png' });
await p.waitForTimeout(3800); await log('left the ship');
expect(await S(() => __S.mode === 'walk' && Math.abs(__S.pos.y - 708) < 0.6), 'standing on the terrace');
await p.screenshot({ path: 'verify/play-2-terrace.png' });
// jump: off the ground and back down with weight
await p.keyboard.press('Space'); await p.waitForTimeout(350);
expect(await S(() => !__S.grounded && __S.pos.y > 708.8), 'Space jumps');
await p.waitForTimeout(1600);
expect(await S(() => __S.grounded && Math.abs(__S.pos.y - 708) < 0.6), 'lands again');
// step into the void: fall, fade, come back where you last stood
const safe = await S(() => __S.pos.toArray());
await S(([x, y, z]) => { __S.pos.set(x, y, z); __S.grounded = false; }, at(260)); // a step out into nothing
await p.waitForTimeout(4000); await log('after the fall');
expect(await S(([x, , z]) => Math.hypot(__S.pos.x - x, __S.pos.z - z) < 60 && __S.pos.y > 700, safe), 'recovered onto the structure after falling');
// climb: W into the band of the line goes up the wall, Space lets go
await S(() => { __S.pos.set(48, 882, 48); __S.vel.set(0, 0, 0); __S.yaw = __S.yawT = Math.PI / 4; __S.facing = Math.PI / 4; __S.grounded = true; });
await hold(['KeyW'], 4000);
expect(await S(() => __S.climb && __S.pos.y > 885), 'W at a wall climbs it');
await p.screenshot({ path: 'verify/play-3-climb.png' });
const y0 = await S(() => __S.pos.y);
await p.keyboard.press('ShiftLeft'); await p.waitForTimeout(1300);
expect(await S((y) => __S.climb && __S.pos.y > y + 2, y0), 'Shift on a wall leaps up it');
await p.keyboard.press('Space'); await p.waitForTimeout(300);
expect(await S(() => !__S.climb), 'Space lets go of the wall');
// into the opening
await S(([x, y, z]) => { __S.pos.set(x, y, z); __S.vel.set(0, 0, 0); __S.yaw = __S.yawT = Math.PI / 4; }, at(10));
await hold(['KeyW', 'ShiftLeft'], 9000); await log('walked into the opening');
expect(['enter', 'inside'].includes(await S(() => __S.mode)), 'the tunnel takes you in');
await p.waitForTimeout(3500); await log('after transition');
expect(await S(() => __S.mode) === 'inside', 'inside the drawing');
await p.screenshot({ path: 'verify/play-3-inside.png' });
for (const z of [-30, -75, -125, -172]) { await S((z) => { __S.pos.z = z; }, z); await p.waitForTimeout(900); }
await log('chapters');
expect(await S(() => __S.chapter) === 3, 'all four chapters seen');
await S(() => { __S.pos.set(-0.6, 0, -173); __S.vel.set(0, 0, 0); });
await p.waitForTimeout(3000);
expect(await S(() => __S.told.has('mark')), 'a mark gives the designed view');
await S(() => { __S.pos.set(0, 0, -204); });
await hold(['KeyW'], 1200); await log('reached the end');
expect(await S(() => __S.mode) === 'end', 'the end begins');
await p.waitForTimeout(16000); await p.screenshot({ path: 'verify/play-4-flood.png' });
await p.waitForTimeout(10000); await p.screenshot({ path: 'verify/play-5-closed.png' });
expect((await S(() => document.querySelector('#end').className)).includes('s3'), 'file closed card on black');
await p.click('#again'); await p.waitForTimeout(1500); await log('after return');
expect(await S(() => __S.mode === 'walk' && __S.crumbleT < 0 && __S.pos.z > 1590), 'back on the floor, which is whole again');
// the second ending: from the ship, F unmakes the structure; the void; the program fails; NULL ENTRY; return restores the world
// too close to fire: no prompt
await S(() => { __S.mode = 'ship'; __S.sh.pos.set(-170, 700, -400); __S.sh.vel.set(0, 0, 0); __S.sh.want = 0; __S.told.add('board');
  const y = Math.atan2(-(-40 + 170), -(-380 + 400)); __S.yaw = __S.yawT = __S.sh.yaw = y; __S.pitch = __S.pitchT = -0.03; });
await p.waitForTimeout(1200);
expect(!(await S(() => document.querySelector('#prompt').textContent)).includes('Unmake'), 'no F from point-blank');
await S(() => { __S.mode = 'ship'; __S.sh.pos.set(-420, 700, -1250); __S.sh.vel.set(0, 0, 0); __S.sh.want = 0; __S.told.add('board');
  const y = Math.atan2(-(-40 + 420), -(-380 + 1250)); __S.yaw = __S.yawT = __S.sh.yaw = y; __S.pitch = __S.pitchT = -0.03; });
await p.waitForTimeout(1500);
expect((await S(() => document.querySelector('#prompt').textContent)).includes('Unmake'), 'F prompt when the structure is in the sights');
await p.keyboard.press('KeyF'); await p.waitForTimeout(300);
expect(await S(() => __S.mode === 'collapse' && !!__S.cl), 'F fires: the collapse takes the ship and the camera');
await p.waitForTimeout(3500); await log('the hole');
expect(await S(() => __S.cl.t > 1.15), 'the seed struck: the singularity is open');
await p.screenshot({ path: 'verify/play-6-hole.png' });
// Esc mid-collapse: the clock and the sound both stop, and both go on again
await p.keyboard.press('Escape'); await p.waitForTimeout(200);
const tp = await S(() => [__S.paused, __S.cl.t, __ac.map((c) => c.state).join()]);
await p.waitForTimeout(3000);
const tq = await S(() => [__S.cl.t, __ac.map((c) => c.state).join()]);
expect(tp[0] && tp[1] === tq[0] && !tq[1].includes('running'), `Esc pauses the collapse, picture and sound (${tp[2]})`);
await p.keyboard.press('Escape'); await p.waitForTimeout(600);
expect(await S((t) => !__S.paused && __S.cl.t > t && __ac.some((c) => c.state === 'running'), tq[0]), 'and resumes it');
await S(() => { __S.cl.t = 1.15 + 9; }); await p.waitForTimeout(800);
await p.screenshot({ path: 'verify/play-6-implode.png' });
await S(() => { __S.cl.t = 1.15 + 19.3; }); await p.waitForTimeout(1200); await log('the void');
expect(await S(() => __S.mode) === 'ship', 'the void: the ship is yours again');
const yv = await S(() => __S.sh.pos.y);
await hold(['Space'], 1200);
expect(await S((y0) => __S.sh.pos.y > y0 + 3, yv), 'it still flies');
await S(() => { __S.sh.pos.set(0, 620, 0); __S.sh.vel.set(0, 0, 0); }); await p.waitForTimeout(500);
expect(await S(() => Math.hypot(__S.sh.pos.x, __S.sh.pos.z) < 5), 'nothing is solid: the ship rests where the structure was');
await p.screenshot({ path: 'verify/play-7-void.png' });
await S(() => { __S.cl.t = 1.15 + 34; }); await p.waitForTimeout(1500);
expect(await S(() => document.querySelector('#r-v1').textContent !== '—' || document.querySelector('.readouts dt').textContent !== 'Dist'), 'the program fails: the readouts corrupt');
await p.screenshot({ path: 'verify/play-7-fail.png' });
await S(() => { __S.cl.t = 1.15 + 42; }); await p.waitForTimeout(2500);
expect(await S(() => __S.mode === 'null' && document.querySelector('#end .e1').textContent === 'Nothing exists.'), 'on black: NOTHING EXISTS.');
await S(() => { __S.cl.t = 1.15 + 51; }); await p.waitForTimeout(2500);
expect((await S(() => document.querySelector('#end').className)).includes('s3') && (await S(() => document.querySelector('#end .label').textContent)) === 'Null entry', 'the card: NULL ENTRY');
await p.screenshot({ path: 'verify/play-8-null.png' });
await p.click('#again'); await p.waitForTimeout(1500); await log('after return');
expect(await S(() => __S.mode === 'walk' && !__S.cl && __S.crumbleT < 0 && document.querySelector('#end .label').textContent === 'File closed'), 'returned: the world and the old ending restored');
// the structure is solid again: stand on the gate terrace
await S(([x, y, z]) => { __S.pos.set(x, y + 0.2, z); __S.vel.set(0, 0, 0); __S.grounded = false; __S.vy = 0; }, at(24));
await p.waitForTimeout(1500);
expect(await S(() => __S.grounded && Math.abs(__S.pos.y - 708) < 0.6), 'the structure holds you again');
// and it can be unmade again
await S(() => { __S.mode = 'ship'; __S.sh.pos.set(-420, 700, -1250); __S.sh.vel.set(0, 0, 0); __S.sh.want = 0; __S.sh.land = 0;
  const y = Math.atan2(-(-40 + 420), -(-380 + 1250)); __S.yaw = __S.yawT = __S.sh.yaw = y; __S.pitch = __S.pitchT = -0.03; });
await p.waitForTimeout(1200); await p.keyboard.press('KeyF'); await p.waitForTimeout(3000);
expect(await S(() => __S.mode === 'collapse' && __S.cl.t > 1.15), 'a second F after the return opens a second hole');
await p.screenshot({ path: 'verify/play-9-again.png' });
console.log('hitches >50 ms:', JSON.stringify(await p.evaluate(() => __hitch)));
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors');
console.log(fails.length ? `${fails.length} FAILED` : 'all checks passed');
await b.close();
