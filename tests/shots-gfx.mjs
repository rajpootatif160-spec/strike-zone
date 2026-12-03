// before/after graphics shots: same camera, quality low vs high
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4320/', OUT = process.env.SHOTS || '/workspace/fps-shots/', TAG = process.env.TAG || 'g1';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
for (const map of (process.env.MAPS || 'dune,depot').split(',')) for (const q of (process.env.QS || 'low,high').split(',')) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => errs.push(q + ' ' + e)); p.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text()); });
  await p.goto(URL + '?q=' + q); await p.click('#solo'); await p.click(`.mapc[data-map="${map}"]`); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 60000 });
  await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(4000);
  await p.evaluate(() => { const s = __sz.sim(), sp = s.world.spawns.G[0]; __sz.teleport(sp[0], sp[1], -Math.PI / 2); __sz.setLook(-Math.PI / 2, 0.0); });
  await p.waitForTimeout(2500);
  const ql = await p.evaluate(() => __sz.game().R.ql); console.log(map, q, 'ql', ql);
  await p.screenshot({ path: `${OUT}${TAG}-${map}-${q}-1.png`, timeout: 120000 });
  await p.evaluate(() => { const s = __sz.sim(), sp = s.world.spawns.G[0]; __sz.teleport(sp[0], sp[1], 0.6); __sz.setLook(0.6, 0.05); }); await p.waitForTimeout(2000);
  await p.screenshot({ path: `${OUT}${TAG}-${map}-${q}-2.png`, timeout: 120000 });
  await p.close();
}
console.log('errors', errs); await b.close();
