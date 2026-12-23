// node verify/shots.mjs [names...] — screenshots every scene at 1728×1000 @2 (his screen), reports errors.
// OUT=dir where the JPEGs go (default verify/), J=how many at once (default 3; fps only means something with J=1),
// W=ms to wait. A name may carry its query: summon&at=1.4
import { chromium } from 'playwright';
const all = ['boot', 'far', 'near', 'under', 'parked', 'ship', 'line', 'open', 'in0', 'in1', 'in2', 'in3', 'in4', 'fin', 'endcard'];
const names = process.argv.slice(2).length ? process.argv.slice(2) : all;
const base = process.env.URL || 'http://localhost:5199/', out = process.env.OUT || 'verify', J = +(process.env.J || 3);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const seen = new Set();
const worker = async () => {
  const p = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2 });
  p.on('console', m => { const t = m.type() + ': ' + m.text().slice(0, 700); if ((m.type() === 'error' || m.type() === 'warning') && !seen.has(t)) { seen.add(t); console.log('  console', t); } });
  p.on('pageerror', e => { if (!seen.has(e.message)) { seen.add(e.message); console.log('  page error:', e.message, e.stack?.split('\n')[1]); } });
  for (let n; (n = names.shift());) {
    await p.goto(`${base}?shot=${n}`);
    await p.waitForFunction(() => window.__fps, null, { timeout: 30000 }).catch(() => console.log('  never started:', n));
    await p.waitForTimeout(+(process.env.W || (n === 'boot' ? 4200 : 2600)));
    const fps = await p.evaluate(() => window.__fps?.().toFixed(1));
    await p.screenshot({ path: `${out}/${n.replace(/\W/g, '_')}.jpg`, quality: 84, type: 'jpeg' });
    console.log(n.padEnd(12), J === 1 ? `fps ${fps}` : '');
  }
  await p.close();
};
await Promise.all(Array.from({ length: J }, worker));
await b.close();
