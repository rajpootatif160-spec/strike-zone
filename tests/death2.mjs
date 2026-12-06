// logic-level death/spectate/respawn check across modes (rendering stubbed so headless runs at full speed)
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
let ok = true; const log = (n, pass, d) => { if (!pass) ok = false; console.log(`[death2] ${pass ? 'PASS' : 'FAIL'} ${n}`, d ? JSON.stringify(d) : ''); };
const modes = (process.env.MODES || 'ffa,elim,tdm,kc,hp,dom').split(',');
for (const mode of modes) {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); p.on('console', (m) => (m.type() === 'error' || /recovered/.test(m.text())) && errs.push('console: ' + m.text().slice(0, 200)));
  await p.goto(URL + '?q=low');
  if (mode === 'ffa') await p.click('#play');
  else { await p.click('#solo'); await p.waitForSelector('#go'); await p.click(`.chips[data-key="mode"] .chip[data-v="${mode}"]`); await p.click('#go'); }
  await p.waitForFunction(() => window.__sz?.state().phase && __sz.state().phase !== undefined && __szGame?.R, null, { timeout: 120000 });
  await p.evaluate(() => { const R = __szGame.R; R.r.render = () => {}; if (R.post) R.post.render = () => {}; window.__fr = 0; const f = () => { __fr++; requestAnimationFrame(f); }; f(); const g = __szGame; const ff = g.frame.bind(g); window.__gf = 0; g.frame = (...a) => { __gf++; return ff(...a); }; });
  await p.evaluate(() => __sz.skipFreeze && __sz.skipFreeze());
  await p.waitForFunction(() => __sz.state().phase === 'live', null, { timeout: 60000 });
  const cfg = await p.evaluate(() => __szGame.cfg?.mode);
  for (let k = 0; k < 2; k++) {
    await p.evaluate(() => { const s = __sz.sim(), me = s.players.get(__sz.state().myId); const foe = [...s.players.values()].find((q) => q.id !== me.id && s.foe(q, me)); s.damage(me, foe, 999, false, foe.inv[foe.slot] || 'knife'); });
    const g0 = await p.evaluate(() => [__gf, __sz.sim().time]); await p.waitForTimeout(3000);
    const st = await p.evaluate(() => ({ gf: __gf, t: __sz.sim().time, alive: __sz.state().me?.alive, phase: __sz.state().phase, spec: __szGame.spec, hud: document.querySelector('#hud, .hud')?.innerText?.slice(0, 120) }));
    log(`${mode}(${cfg}) death ${k + 1}: frames + sim keep running while dead`, st.gf - g0[0] > 30 && st.t - g0[1] > 2, { frames: st.gf - g0[0], simAdv: +(st.t - g0[1]).toFixed(1), alive: st.alive, phase: st.phase, spec: st.spec });
    // elimination-style modes: speed the round up by ending it
    await p.evaluate(() => { const s = __sz.sim(); if (s.phase === 'live' && !s.players.get(__sz.state().myId).alive && s.timer > 3 && ['elim', 'bomb'].includes(__szGame.cfg?.mode)) s.timer = 1; });
    const t0 = Date.now(); await p.waitForFunction(() => __sz.state().me?.alive && __sz.state().phase !== 'over', null, { timeout: 90000 }).catch(() => {});
    if (await p.evaluate(() => __sz.state().phase === 'freeze')) await p.evaluate(() => __sz.skipFreeze());
    const st2 = await p.evaluate(() => ({ alive: __sz.state().me?.alive, phase: __sz.state().phase, gf: __gf }));
    log(`${mode} death ${k + 1}: respawned / next round`, !!st2.alive, { ...st2, waitS: (Date.now() - t0) / 1000 });
    await p.waitForTimeout(1500);
  }
  log(`${mode}: 0 page errors`, errs.length === 0, errs.slice(0, 4)); await p.close();
}
await b.close(); console.log('[death2] SUMMARY', ok ? 'OK' : 'FAILED'); process.exit(ok ? 0 : 1);
