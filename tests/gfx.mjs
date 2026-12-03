// Graphics tiers: verifies what each quality level actually switches on, and measures relative frame time (software GL: compare tiers only).
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4320/', MAP = process.env.MAP || 'harbor';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const res = []; let bad = 0; const ok = (n, c, d) => { console.log(`[gfx] ${c ? 'PASS' : 'FAIL'} ${n}`, d ? JSON.stringify(d) : ''); if (!c) bad++; };
try {
  for (const q of ['low', 'med', 'high']) {
    const p = await b.newPage({ viewport: { width: 960, height: 540 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(URL + '?q=' + q); await p.click('#solo'); await p.click(`.mapc[data-map="${MAP}"]`); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 90000 });
    await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(6000);
    const info = await p.evaluate(() => { const R = __sz.game().R; let std = 0, lam = 0, nm = 0, props = 0; R.worldGroup.traverse((o) => { if (o.material) { if (o.material.isMeshStandardMaterial) std++; if (o.material.isMeshLambertMaterial) lam++; if (o.material.normalMap) nm++; } });
      R.worldGroup.children.forEach((c) => { if (c.isGroup) props++; });
      return { ql: R.ql, passes: R.post.c ? R.post.c.passes.length : 0, ao: !!R.post.ao, env: !!R.scene.environment, tone: R.r.toneMapping, std, lam, normalMapped: nm, props, shells: R.shells.length }; });
    const ms = await p.evaluate(() => new Promise((r) => { const t = []; let last = performance.now(); const f = (n) => { t.push(n - last); last = n; if (t.length < 40) requestAnimationFrame(f); else { t.shift(); r(t.reduce((a, c) => a + c, 0) / t.length); } }; requestAnimationFrame(f); }));
    // fire the weapon: muzzle light, shell, impact particles
    const fx = await p.evaluate(async () => { const g = __sz.game(), R = g.R; g.fire && 0; R.muzzleLight([1, 1, 1], 1); const l = R.mzL.intensity; R.eject([1, 1, 1], [1, 2, 0]); R.impact([1, 1, 1], [0, 1, 0]); await new Promise((r) => setTimeout(r, 120)); return { light: l, shellVisible: R.shells.some((s) => s.m.visible), sparks: [...R.sparks.life].filter((x) => x > 0).length, debris: [...R.debris.life].filter((x) => x > 0).length }; });
    console.log(q, JSON.stringify(info), 'avg frame ms', ms.toFixed(1), JSON.stringify(fx), errs);
    res.push({ q, info, ms, fx });
    if (q === 'low') ok('low: Lambert materials, no post chain, no env', info.ql === 0 && info.passes === 0 && !info.env && info.std === 0 && info.lam > 0, info);
    if (q === 'med') ok('med: PBR standard materials + normal maps + HDRI env + bloom/grade chain, no AO', info.ql === 1 && info.passes >= 5 && !info.ao && info.env && info.std > 0 && info.normalMapped > 0, info);
    if (q === 'high') ok('high: + ambient occlusion pass, GLB props placed', info.ql === 2 && info.ao && info.env && info.props > 0, info);
    ok(q + ': weapon VFX (muzzle light, shell eject, impact particles)', fx.light > 0 && fx.shellVisible && fx.sparks > 0 && fx.debris > 0, fx);
    ok(q + ': no page errors', errs.length === 0, errs); await p.close();
  }
  console.log('relative frame time:', res.map((r) => `${r.q} ${r.ms.toFixed(0)} ms`).join(' | '));
} finally { await b.close(); }
process.exit(bad ? 1 : 0);
