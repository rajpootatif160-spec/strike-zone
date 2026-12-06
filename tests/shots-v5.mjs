// After-fix in-game screenshots: hip, ADS, wall close-up, firefight.
import { chromium } from 'playwright';
const URL = process.env.URL || 'https://rajpootatif160-spec.github.io/strike-zone/', OUT = process.env.OUT || '/workspace/fps-shots/', Q = process.env.Q || 'high';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(URL + (URL.includes('?') ? '&' : '?') + 'q=' + Q, { waitUntil: 'domcontentloaded' });
  await p.click('#solo'); await p.click('.mapc[data-map="dune"]'); await p.click('#go');
  await p.waitForFunction(() => window.__sz?.state().phase === 'freeze', null, { timeout: 180000 });
  await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(3000);
  const info = await p.evaluate(() => {
    const s = __sz.sim(), sp = s.world.spawns.G[0], me = s.players.get('me');
    const foes = [...s.players.values()].filter((x) => x.team !== me.team);
    [...s.players.values()].filter((x) => x.team === me.team && x.id !== 'me').forEach((x, i) => __sz.placeBot(x.id, sp[0] + 12 + i * 2, sp[1] + 8, 0));
    return { sp, foe: foes[0].id, foes: foes.map((f) => f.id) };
  });
  const give = (id) => p.evaluate((id) => { const me = __sz.sim().players.get('me'); const slot = ['p9', 'hawk'].includes(id) ? 2 : id === 'knife' ? 3 : 1; me.inv[slot] = id; me.slot = slot; me.ammo[id] = [30, 90]; me.reloadT = 0; me.switchT = 0; }, id);
  const shot = async (n) => { await p.screenshot({ path: `${OUT}v5-${n}.png`, timeout: 180000 }); console.log('shot', n); };

  // hip: looking down a clear lane, Falcons at hip, no teammates in frame
  await give('falcon');
  await p.evaluate(([sp, id]) => { __sz.teleport(sp[0], sp[1], -Math.PI / 2); __sz.setLook(-Math.PI / 2, 0.02); __sz.placeBot(id, sp[0] + 20, sp[1] + 20, 0); __szGame.input.mouse = 0; }, [info.sp, info.foe]);
  await p.waitForTimeout(2500); await shot('hip');

  // ADS
  await p.evaluate(() => { __szGame.input.mouse = 2; }); await p.waitForTimeout(1800); await shot('ads');
  await p.evaluate(() => { __szGame.input.mouse = 0; });

  // wall close-up: stand next to a wall, look slightly along it so mortar / albedo / shadows fill the frame
  const wall = await p.evaluate(() => { const w = __sz.wallProbe(); __sz.teleport(w.x, w.z - 0.55, 0); __sz.setLook(0.15, 0.08); return w; });
  await p.waitForTimeout(2500); await shot('wall'); void wall;

  // firefight with bots in view, gun firing
  await give('tempest');
  await p.evaluate(([sp, ids]) => {
    ids.slice(0, 3).forEach((id, i) => __sz.placeBot(id, sp[0] - 7 - i * 2.2, sp[1] + (i - 1) * 2.0, Math.PI / 2 + (i - 1) * 0.2));
    __sz.teleport(sp[0], sp[1], -Math.PI / 2); __sz.setLook(-Math.PI / 2, -0.02); __sz.freezeBots(false);
  }, [info.sp, info.foes]);
  await p.evaluate(() => { __szGame.input.forceFire = true; }); await p.waitForTimeout(400); await shot('gameplay');
  await p.evaluate(() => { __szGame.input.forceFire = false; });
  console.log('errors', JSON.stringify(errs));
} finally { await b.close(); }
