import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
await p.goto(URL + '?q=low'); await p.click('#play'); await p.waitForFunction(() => __sz.state().phase === 'live', null, { timeout: 120000 });
await p.evaluate(() => { const g = __szGame, R = g.R; window.__T = { sync: 0, vm: 0, render: 0, frame: 0, n: 0 }; const wrap = (o, k, key) => { const f = o[k].bind(o); o[k] = (...a) => { const t = performance.now(); const r = f(...a); __T[key] += performance.now() - t; return r; }; }; wrap(R, 'syncPlayers', 'sync'); wrap(g.vm, 'update', 'vm'); wrap(R, 'render', 'render'); const ff = g.frame.bind(g); g.frame = () => { const t = performance.now(); ff(); __T.frame += performance.now() - t; __T.n++; }; });
await p.waitForTimeout(8000);
console.log(await p.evaluate(() => { const T = __T; return JSON.stringify(Object.fromEntries(Object.entries(T).map(([k, v]) => [k, k === 'n' ? v : +(v / T.n).toFixed(2)]))); }));
await b.close();
