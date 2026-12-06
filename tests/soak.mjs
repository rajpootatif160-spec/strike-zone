// Long automated play: several modes and maps, a scripted player that moves, aims and fires,
// dies and comes back. Rendering is stubbed (SwiftShader is too slow to be a stall oracle);
// we still require the sim and the frame loop to keep advancing, 0 page errors, and respawns.
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/', SECS = +(process.env.SECS || 45);
const plan = (process.env.PLAN || 'ffa:neon,tdm:dune,kc:harbor,hp:depot,dom:frost,elim:dune,elim:foundry,tdm:quarry,ffa:highrise,kc:pinehollow').split(',').map((x) => x.split(':'));
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
let ok = true; const log = (n, pass, d) => { if (!pass) ok = false; console.log(`[soak] ${pass ? 'PASS' : 'FAIL'} ${n}`, d ? JSON.stringify(d) : ''); };
let total = 0;
for (const [mode, map] of plan) {
  const p = await b.newPage({ viewport: { width: 800, height: 450 } }); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  p.on('console', (m) => (m.type() === 'error' || /recovered|context lost/i.test(m.text())) && !/Pointer Lock|NotAllowedError/.test(m.text()) && errs.push('console: ' + m.text().slice(0, 200)));
  await p.goto(URL + '?q=low'); await p.click('#solo'); await p.waitForSelector('#go');
  await p.click(`.mapc[data-map="${map}"]`); await p.click(`.chips[data-key="mode"] .chip[data-v="${mode}"]`); await p.click('#go');
  await p.waitForFunction(() => window.__szGame?.R && __sz.state().phase, null, { timeout: 120000 });
  await p.evaluate(() => {
    const R = __szGame.R; R.r.render = () => {}; if (R.post) R.post.render = () => {};
    window.__st = { gf: 0, maxGap: 0, last: performance.now(), born: performance.now(), deaths: 0, respawns: 0, wasAlive: true };
    const g = __szGame, ff = g.frame.bind(g);
    g.frame = (...a) => { const t = performance.now(); if (t - __st.born > 4000) __st.maxGap = Math.max(__st.maxGap, t - __st.last); __st.last = t; __st.gf++; return ff(...a); };
    if (typeof __sz.skipFreeze === 'function') __sz.skipFreeze();
  });
  await p.waitForFunction(() => __sz.state().phase === 'live', null, { timeout: 60000 });
  const t0 = Date.now(), sim0 = await p.evaluate(() => __sz.sim().time); let lastLive = sim0, stalls = 0, k = 0;
  const keys = ['KeyW', 'KeyA', 'KeyD', 'KeyS'];
  while (Date.now() - t0 < SECS * 1000) {
    const key = keys[k++ % 4]; await p.keyboard.down(key);
    const st = await p.evaluate(() => {
      const s = __sz.sim(), g = __szGame, me = s.players.get(g.myId); const al = !!me?.alive;
      if (al !== __st.wasAlive) { if (al) __st.respawns++; else __st.deaths++; __st.wasAlive = al; }
      if (s.phase === 'freeze' && typeof __sz.skipFreeze === 'function') __sz.skipFreeze();
      if (al) {
        let best = null, bd = 1e9;
        for (const q of s.players.values()) { if (!q.alive || q.id === me.id || !s.foe(q, me)) continue; const d = Math.hypot(q.x - me.x, q.z - me.z); if (d < bd) { bd = d; best = q; } }
        if (best && bd < 30) { __sz.aimAt(best.id); __sz.fire(true); } else __sz.fire(false);
      }
      return { t: s.time, phase: s.phase, al, over: s.phase === 'over' };
    });
    await p.waitForTimeout(600); await p.keyboard.up(key);
    // only a live-phase tick that does not advance is a stall (freeze / post / over are expected pauses)
    if (st.phase === 'live' && st.t <= lastLive) stalls++;
    if (st.phase === 'live') lastLive = st.t;
    if (st.over) break;
    if (k % 10 === 5) await p.evaluate(() => {
      const s = __sz.sim(), me = s.players.get(__sz.state().myId); if (!me?.alive || s.phase !== 'live') return;
      const foe = [...s.players.values()].find((q) => q.id !== me.id && s.foe(q, me));
      if (foe) s.damage(me, foe, 999, false, foe.inv[foe.slot] || 'knife');
      if (['elim', 'bomb'].includes(__szGame.cfg?.mode) && s.timer > 8) s.timer = 6;
    });
  }
  await p.evaluate(() => __sz.fire(false));
  const fin = await p.evaluate(() => ({ ...__st, sim: __sz.sim().time, phase: __sz.sim().phase }));
  const real = (Date.now() - t0) / 1000; total += real;
  const simRatio = (fin.sim - sim0) / real;
  log(`${mode}@${map}: ${real.toFixed(0)}s, frames ${fin.gf}, sim +${(fin.sim - sim0).toFixed(0)}s, deaths ${fin.deaths}, respawns ${fin.respawns}`,
    stalls <= 1 && simRatio > 0.6 && fin.gf > real * 20 && fin.maxGap < 2500 && (fin.deaths === 0 || fin.respawns >= 1 || fin.phase === 'over'),
    { stalls, maxGapMs: Math.round(fin.maxGap), simRatio: +simRatio.toFixed(2), phase: fin.phase });
  log(`${mode}@${map}: 0 page errors`, errs.length === 0, errs.slice(0, 4));
  await p.close();
}
await b.close(); console.log(`[soak] total ${(total / 60).toFixed(1)} min`); console.log('[soak] SUMMARY', ok ? 'OK' : 'FAILED'); process.exit(ok ? 0 : 1);
