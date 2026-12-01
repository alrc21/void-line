// node verify/seq.mjs <shot> <frames> <everyMs> — a frame sequence of one shot, for judging motion
import { chromium } from 'playwright';
const [shot, n = 8, every = 120, w = 1728, h = 1000] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
p.on('pageerror', e => console.log('page error:', e.message));
p.on('console', m => m.type() === 'error' && console.log('console error:', m.text().slice(0, 300)));
await p.goto(`${process.env.URL || 'http://localhost:5199/'}?shot=${shot}`);
await p.waitForFunction(() => window.__fps, null, { timeout: 30000 });
await p.waitForTimeout(1500);
for (let i = 0; i < +n; i++) { await p.screenshot({ path: `verify/seq-${shot}-${i}.png` }); await p.waitForTimeout(+every); }
console.log(shot, 'fps', await p.evaluate(() => window.__fps().toFixed(1)), 'gait', JSON.stringify(await p.evaluate(() => window.__gait)));
await b.close();
