// node verify/lab.mjs <out.jpg> '<query>' [<out.jpg> '<query>' …] — frames of one hull from the ship lab. W, H, S (scale): the frame
import { chromium } from 'playwright';
const a = process.argv.slice(2), e = process.env, base = e.URL || 'http://localhost:5199/';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +(e.W || 1200), height: +(e.H || 760) }, deviceScaleFactor: +(e.S || 1) }); let bad = 0;
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('404')) { bad++; console.log('  console', m.text().slice(0, 700)); } }); p.on('pageerror', (x) => { bad++; console.log('  page error:', x.message, x.stack?.split('\n')[1]); });
for (let i = 0; i < a.length; i += 2) { await p.goto(`${base}verify/ship-lab.html?${a[i + 1]}`); await p.waitForFunction(() => window.__done, null, { timeout: 40000 }).catch(() => console.log('  never drew', a[i + 1])); await p.screenshot({ path: a[i], type: 'jpeg', quality: 88 }); }
await b.close(); process.exit(bad ? 1 : 0);
