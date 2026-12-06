import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 200)));
await p.goto(URL + '?q=low'); await p.click('#play'); await p.waitForFunction(() => __sz.state().phase === 'live', null, { timeout: 120000 });
for (let k = 0; k < 4; k++) {
  await p.waitForTimeout(5000);
  console.log(await p.evaluate(() => { const R = __szGame.R; let nanB = 0, nanO = 0, tot = 0; const bad = new Set(); for (const [id, m] of R.models) { m.g.traverse((o) => { tot++; const q = o.quaternion, v = o.position; if (![q.x, q.y, q.z, q.w, v.x, v.y, v.z].every(Number.isFinite)) { o.isBone ? nanB++ : nanO++; bad.add(id + ':' + o.name); } }); }
    const vm = []; __szGame.vm.root.traverse((o) => { if (![o.position.x, o.position.y, o.position.z, o.quaternion.w, o.scale.y].every(Number.isFinite)) vm.push(o.type + o.name); });
    const s = __sz.sim(); const pit = [...s.players.values()].map((q) => q.pitch); const snapP = __szGame.lastList?.[0];
    return JSON.stringify({ tot, nanB, nanO, bad: [...bad].slice(0, 6), vm: vm.slice(0, 5), pitchTypes: [...new Set(pit.map((x) => typeof x + (Number.isFinite(x) ? '' : ':' + x)))] }); }));
}
await b.close();
