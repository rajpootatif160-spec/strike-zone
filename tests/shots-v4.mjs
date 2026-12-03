import { chromium } from 'playwright';
const URL = process.env.URL || 'https://rajpootatif160-spec.github.io/strike-zone/', OUT = process.env.OUT || '/workspace/fps-shots/', Q = process.env.Q || 'high', PRE = process.env.PRE || 'v4-';
const only = (process.env.ONLY || 'enemy,vm,fight').split(',');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(URL + (URL.includes('?') ? '&' : '?') + 'q=' + Q); await p.click('#solo'); await p.click('.mapc[data-map="' + (process.env.MAP || 'dune') + '"]'); await p.click('#go');
  await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 120000 });
  await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(4000);
  const info = await p.evaluate(() => { const s = __sz.sim(), sp = s.world.spawns.G[0], me = s.players.get('me'); const foes = [...s.players.values()].filter((x) => x.team !== me.team); [...s.players.values()].filter((x) => x.team === me.team && x.id !== 'me').forEach((x, i) => __sz.placeBot(x.id, sp[0] + 8 + i * 1.5, sp[1] + 2, 0)); return { sp, foe: foes[0].id, foes: foes.map((f) => f.id) }; });
  const shot = async (n) => { await p.screenshot({ path: `${OUT}${PRE}${n}.png`, timeout: 180000 }); console.log('shot', n); };
  const give = (id) => p.evaluate((id) => { const me = __sz.sim().players.get('me'); const slot = ['p9', 'hawk'].includes(id) ? 2 : id === 'knife' ? 3 : 1; me.inv[slot] = id; me.slot = slot; me.ammo[id] = [30, 90]; me.reloadT = 0; me.switchT = 0; }, id);
  if (only.includes('enemy')) {
    await p.evaluate(([sp, id]) => { __sz.placeBot(id, sp[0] - 2.4, sp[1] + 0.3, Math.PI / 2 + 0.6); __sz.teleport(sp[0], sp[1], -Math.PI / 2); __sz.setLook(-Math.PI / 2, -0.05); }, [info.sp, info.foe]);
    await give('falcon'); await p.waitForTimeout(3500); await shot('enemy-closeup');
  }
  if (only.includes('vm')) {
    await p.evaluate(([sp, id0]) => { __sz.teleport(sp[0], sp[1], -Math.PI / 2); __sz.setLook(-Math.PI / 2, 0.02); __sz.placeBot(id0, sp[0] + 20, sp[1] + 20, 0); }, [info.sp, info.foe]);
    for (const g of (process.env.GUNS || 'p9,hawk,viper,breacher,falcon,tempest,longbow,knife').split(',')) { await give(g); await p.waitForTimeout(2200); await shot('vm-' + g); }
    await give('falcon'); await p.evaluate(() => { __szGame.input.mouse = 2; }); await p.waitForTimeout(1500); await shot('vm-falcon-ads'); await p.evaluate(() => { __szGame.input.mouse = 0; });
    await p.evaluate(() => { const me = __sz.sim().players.get('me'); me.ammo.falcon = [3, 90]; __szGame.input.keys?.add?.('KeyR'); me.reloadT = 2.4; }); await p.waitForTimeout(700); await shot('vm-falcon-reload');
  }
  if (only.includes('fight')) {
    await give('tempest');
    await p.evaluate(([sp, ids]) => { ids.slice(0, 3).forEach((id, i) => __sz.placeBot(id, sp[0] - 6 - i * 2.5, sp[1] + (i - 1) * 2.2, Math.PI / 2 + (i - 1) * 0.3)); __sz.teleport(sp[0], sp[1], -Math.PI / 2); __sz.setLook(-Math.PI / 2, -0.02); __sz.freezeBots(false); }, [info.sp, info.foes]);
    await p.evaluate(() => { __szGame.input.forceFire = true; }); await p.waitForTimeout(350); await shot('firefight'); await p.evaluate(() => { __szGame.input.forceFire = false; });
  }
  console.log('errors', JSON.stringify(errs));
} finally { await b.close(); }
