// Relative frame-time check with 10 characters in view (software GL, so compare before/after only).
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(URL); await p.click('#solo'); await p.click('.mapc[data-map="dune"]'); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze');
await p.waitForTimeout(3000);
const measure = async (label, view) => {
  await p.evaluate((v) => { __sz.freezeBots(true); const s = __sz.sim(), w = s.world; const sp = w.spawns.G; __sz.teleport(sp[0][0], sp[0][1], -Math.PI / 2); let i = 0; for (const q of s.players.values()) { if (q.id === 'me') continue; const row = i % 5, col = (i / 5) | 0; __sz.placeBot(q.id, sp[0][0] + 5 + col * 2.2, sp[0][1] - 4 + row * 2, Math.PI / 2); i++; } __sz.setLook(-Math.PI / 2, 0); }, view);
  await p.waitForTimeout(1500);
  const r = await p.evaluate(() => new Promise((res) => { const t = []; let last = performance.now(); const f = (n) => { t.push(n - last); last = n; if (t.length < 90) requestAnimationFrame(f); else res(t.slice(5)); }; requestAnimationFrame(f); }));
  const avg = r.reduce((a, c) => a + c, 0) / r.length; r.sort((a, c) => a - c);
  console.log(`${label}: avg frame ${avg.toFixed(1)} ms (${(1000 / avg).toFixed(1)} fps), median ${r[r.length >> 1].toFixed(1)} ms, p95 ${r[Math.floor(r.length * 0.95)].toFixed(1)} ms, n=${r.length}`);
};
await measure('10 characters in view', {});
await p.evaluate(() => __sz.setLook(Math.PI / 2, 0)); await p.waitForTimeout(800);
const r = await p.evaluate(() => new Promise((res) => { const t = []; let last = performance.now(); const f = (n) => { t.push(n - last); last = n; if (t.length < 60) requestAnimationFrame(f); else res(t.slice(5)); }; requestAnimationFrame(f); }));
console.log(`looking away (0 characters visible): avg frame ${(r.reduce((a, c) => a + c, 0) / r.length).toFixed(1)} ms`);
console.log('errors', errs); await b.close();
