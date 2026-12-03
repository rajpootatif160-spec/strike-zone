import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://localhost:4319/'); await p.click('#solo'); await p.click('.mapc[data-map="dune"]'); await p.click('.chips[data-key="mode"] .chip[data-v="elim"]'); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze');
await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(1200);
await p.evaluate(() => { __sz.teleport(52, 2.5, Math.PI / 2); window.__tr = []; setInterval(() => { const m = __sz.sim().players.get('me'); window.__tr.push([+Math.hypot(m.vx, m.vz).toFixed(1), +m.sl.toFixed(2), +m.cr.toFixed(1), m.og ? 1 : 0, +m.y.toFixed(2), +m.x.toFixed(1)]); }, 40); });
await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(900);
await p.evaluate(() => window.__tr.push('CTRL+SPACE')); await p.keyboard.down('ControlLeft'); await p.keyboard.down('Space'); await p.waitForTimeout(600);
console.log(JSON.stringify(await p.evaluate(() => window.__tr.slice(-30)))); await b.close();
