// node verify/snap.mjs <url> <out.png> [w] [h] [waitMs]
import { chromium } from 'playwright';
const [url, out, w = 1728, h = 1000, wait = 1500] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--allow-file-access-from-files', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
p.on('console', m => m.type() === 'error' && console.log('console error:', m.text()));
p.on('pageerror', e => console.log('page error:', e.message));
await p.goto(url); await p.waitForTimeout(+wait);
await p.screenshot({ path: out }); await b.close();
