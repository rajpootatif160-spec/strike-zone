import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4320/', OUT = process.env.SHOTS || '/tmp/g1/', Q = process.env.Q || 'high';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  for (const map of (process.env.MAPS || 'harbor').split(',')) {
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(URL + '?q=' + Q); await p.click('#solo'); await p.click(`.mapc[data-map="${map}"]`); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 90000 });
    await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(5000);
    for (const [name, ty] of [['barrel', 8], ['crate', 3]]) {
      const r = await p.evaluate((ty) => { const w = __sz.sim().world; const g = (i, j) => w.type[j * w.w + i]; let best = null;
        for (let k = 0; k < w.w * w.h && !best; k++) if (w.type[k] === ty) { const i = k % w.w, j = (k / w.w) | 0; for (const [dx, dz] of [[-4, 0], [4, 0], [0, -4], [0, 4], [-3, 0], [3, 0], [0, 3], [0, -3]]) { let ok = true; for (let s = 1; s <= Math.max(Math.abs(dx), Math.abs(dz)); s++) { const t = g(i + Math.sign(dx) * s, j + Math.sign(dz) * s); if (t !== 0) ok = false; } if (ok) { best = { i, j, dx, dz }; break; } } }
        if (!best) return null; const c = w.center(best.j * w.w + best.i), sx = c[0] + best.dx * 2, sz = c[2] + best.dz * 2; const yaw = Math.atan2(-(c[0] - sx), -(c[2] - sz));
        __sz.teleport(sx, sz, yaw); __sz.setLook(yaw, -0.1); return { sx, sz, yaw }; }, ty);
      await p.waitForTimeout(2500); if (r) await p.screenshot({ path: `${OUT}props-${map}-${name}.png`, timeout: 120000 }); console.log(map, name, r);
    }
    console.log(errs); await p.close();
  }
} finally { await b.close(); }
