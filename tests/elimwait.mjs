import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 200)));
await p.goto(URL + '?q=low'); await p.click('#solo'); await p.waitForSelector('#go'); await p.click(`.chips[data-key="mode"] .chip[data-v="elim"]`); await p.click('#go');
await p.waitForFunction(() => __szGame?.R && __sz.state().phase, null, { timeout: 120000 });
await p.evaluate(() => { const R = __szGame.R; R.r.render = () => {}; if (R.post) R.post.render = () => {}; __sz.skipFreeze(); });
await p.waitForFunction(() => __sz.state().phase === 'live', null, { timeout: 60000 });
await p.evaluate(() => { const s = __sz.sim(), me = s.players.get(__sz.state().myId); const foe = [...s.players.values()].find((q) => q.id !== me.id && s.foe(q, me)); s.damage(me, foe, 999, false, 'p9'); });
for (let i = 0; i < 14; i++) { await p.waitForTimeout(5000); console.log(await p.evaluate(() => { const s = __sz.sim(), g = __szGame; const sp = s.players.get(g.spec); const al = [...s.players.values()].filter((q) => q.alive).map((q) => q.team).join(''); return JSON.stringify({ t: +s.time.toFixed(0), ph: s.phase, timer: s.timer?.toFixed(0), alive: al, spec: g.spec, specPos: sp && [sp.x.toFixed(1), sp.z.toFixed(1)], meAlive: s.players.get(g.myId).alive, rd: s.round }); })); }
await b.close();
