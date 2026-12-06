import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 200)));
await p.goto(URL + '?q=' + (process.env.Q || 'low')); await p.click('#play'); await p.waitForFunction(() => __sz.state().phase === 'live', null, { timeout: 120000 });
await p.evaluate(() => { const R = __szGame.R; R.r.render = () => {}; if (R.post) R.post.render = () => {}; window.__T = { frame: 0, n: 0, max: 0 }; const g = __szGame; const ff = g.frame.bind(g); g.frame = (...a) => { const t = performance.now(); ff(...a); const d = performance.now() - t; __T.frame += d; __T.n++; __T.max = Math.max(__T.max, d); }; });
await p.waitForTimeout(2000);
console.log(await p.evaluate(() => new Promise((res) => { const s = __sz.sim(); const st = s.time, t0 = performance.now(); __T.frame = 0; __T.n = 0; __T.max = 0; const pos = new Map([...s.players.values()].map((q) => [q.id, [q.x, q.z]])); let mx = 0; const iv = setInterval(() => { for (const q of s.players.values()) { const o = pos.get(q.id); if (o && q.bot && q.alive) mx = Math.max(mx, Math.hypot(q.x - o[0], q.z - o[1]) / 0.25); pos.set(q.id, [q.x, q.z]); } }, 250); setTimeout(() => { clearInterval(iv); const real = (performance.now() - t0) / 1000; res(JSON.stringify({ fps: +(__T.n / real).toFixed(1), msPerFrame: +(__T.frame / __T.n).toFixed(2), maxMs: +__T.max.toFixed(1), simPerReal: +((s.time - st) / real).toFixed(2), botMaxSpeed: +mx.toFixed(2) })); }, 6000); })));
await b.close();
