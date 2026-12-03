import { chromium } from 'playwright';
const URL = 'https://rajpootatif160-spec.github.io/strike-zone/', OUT = '/workspace/fps-shots/';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
try {
  for (const [map, q] of [['dune', 'low'], ['dune', 'high'], ['harbor', 'high'], ['depot', 'high']]) {
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => errs.push(map + q + ' ' + e));
    await p.goto(URL + '?q=' + q); await p.click('#solo'); await p.click(`.mapc[data-map="${map}"]`); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 120000 });
    await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(6000);
    const info = await p.evaluate(() => { const s = __sz.sim(), sp = s.world.spawns.G[0], me = s.players.get('me'); const foe = [...s.players.values()].find((x) => x.team !== me.team); __sz.teleport(sp[0], sp[1], -Math.PI / 2); __sz.setLook(-Math.PI / 2, 0.0); return { sp, foe: foe.id, ql: __sz.game().R.ql }; });
    await p.waitForTimeout(3000); await p.screenshot({ path: `${OUT}v3-${map}-${q === 'low' ? 'old' : 'new'}-1.png`, timeout: 180000 });
    if (q === 'high') {
      await p.evaluate(([sp, id]) => { __sz.placeBot(id, sp[0] - 4, sp[1], Math.PI / 2); __sz.setLook(-Math.PI / 2, 0.02); __sz.teleport(sp[0], sp[1], -Math.PI / 2); }, [info.sp, info.foe]);
      await p.waitForTimeout(3000); await p.screenshot({ path: `${OUT}v3-${map}-enemy-closeup.png`, timeout: 180000 });
      await p.evaluate(([sp]) => { __sz.teleport(sp[0], sp[1], 0.7); __sz.setLook(0.7, 0.04); }, [info.sp]); await p.waitForTimeout(3000);
      await p.screenshot({ path: `${OUT}v3-${map}-viewmodel.png`, timeout: 180000 });
    }
    console.log(map, q, 'ql', info.ql); await p.close();
  }
  console.log('errors', errs);
} finally { await b.close(); }
