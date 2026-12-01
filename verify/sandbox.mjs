// Emulates the artifact host: strict CSP, sandboxed iframe with no pointer lock, no same-origin.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
const root = new URL('../dist/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const csp = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; media-src blob: data:";
const srv = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/__outer.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<body style="margin:0"><iframe sandbox="allow-scripts" src="/index.html" style="border:0;width:100vw;height:100vh"></iframe>'); }
  try {
    const body = await readFile(join(root, url === '/' ? 'index.html' : url));
    res.writeHead(200, { 'content-type': types[extname(url)] || 'text/html', 'content-security-policy': csp, 'access-control-allow-origin': '*' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(5300);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const errs = [];
p.on('console', m => (m.type() === 'error') && errs.push(m.text() + ' @ ' + m.location().url));
p.on('pageerror', e => errs.push(e.message));
p.on('response', r => r.status() === 404 && console.log('404:', r.url()));
await p.goto('http://localhost:5300/__outer.html');
const f = p.frames().find(x => x.url().endsWith('/index.html')) || p.mainFrame().childFrames()[0];
await f.waitForFunction(() => !document.querySelector('#enter').disabled, null, { timeout: 30000 });
console.log('loaded:', await f.evaluate(() => document.querySelector('#load').textContent));
await p.waitForTimeout(3500);
await f.click('#enter');
await p.waitForTimeout(1500); await p.keyboard.press('KeyW'); await p.waitForTimeout(1500);
const S = (fn) => f.evaluate(fn);
console.log('mode after enter:', await S(() => __S.mode), '| freeLook class:', await S(() => document.body.classList.contains('is-free')), '| help:', await S(() => document.querySelector('#help').textContent));
const y0 = await S(() => __S.yaw);
await p.mouse.move(700, 450); await p.mouse.down(); await p.mouse.move(900, 450, { steps: 10 }); await p.mouse.up();
console.log('drag-look yaw change:', ((await S(() => __S.yaw)) - y0).toFixed(3));
await p.keyboard.press('Escape'); await p.waitForTimeout(700);
console.log('pause shown:', await S(() => document.querySelector('#pause').classList.contains('on')));
await p.screenshot({ path: 'verify/sb-pause.png' });
await f.click('#resume'); await p.waitForTimeout(300);
console.log('paused after resume:', await S(() => __S.paused));
await p.setViewportSize({ width: 1100, height: 760 }); await p.waitForTimeout(800);
await p.screenshot({ path: 'verify/sb-resize-out.png' });
await S(() => { __S.crumbleT = 30; __S.pos.set(180, 708, 180); __S.vel.set(0, 0, 0); __S.yaw = __S.yawT = Math.PI / 4; __S.told.add('board'); });
await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW'); await p.waitForTimeout(12000); await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft'); await p.waitForTimeout(800);
console.log('mode after the opening:', await S(() => __S.mode));
await p.setViewportSize({ width: 1500, height: 940 }); await p.waitForTimeout(3000);
await p.screenshot({ path: 'verify/sb-resize-in.png' });
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors');
await b.close(); srv.close();
