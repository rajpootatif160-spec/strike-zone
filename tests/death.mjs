// repro / regression: play, measure fps + bot speed, die, spectate, respawn, keep playing; report page errors
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/', Q = process.env.Q || 'low', MODE = process.env.MODE || 'ffa';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = []; let ok = true; const log = (n, pass, d) => { if (!pass) ok = false; console.log(`[death] ${pass ? 'PASS' : 'FAIL'} ${n}`, d ? JSON.stringify(d) : ''); };
try {
  const p = await b.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => errs.push(String(e).slice(0, 300))); p.on('console', (m) => m.type() === 'error' && errs.push('console: ' + m.text().slice(0, 300)));
  await p.goto(URL + '?q=' + Q);
  if (MODE === 'ffa') await p.click('#play'); else { await p.click('#solo'); if (process.env.MAP) await p.click(`.mapc[data-map="${process.env.MAP}"]`); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 120000 }); await p.evaluate(() => __sz.skipFreeze()); }
  await p.waitForFunction(() => __sz.state().phase === 'live', null, { timeout: 120000 });
  const meas = async (ms) => p.evaluate((ms) => new Promise((res) => { const s = __sz.sim(); const st = s.time, pos = new Map([...s.players.values()].map((q) => [q.id, [q.x, q.z, q.alive]])); let fr = 0; const t0 = performance.now(); const f = () => { fr++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else { const dt = s.time - st; let mx = 0; for (const q of s.players.values()) { const o = pos.get(q.id); if (q.bot && o && o[2] && q.alive) mx = Math.max(mx, Math.hypot(q.x - o[0], q.z - o[1]) / Math.max(dt, 1e-3)); } res({ fps: +(fr / (ms / 1000)).toFixed(1), simPerReal: +(dt / (ms / 1000)).toFixed(2), botAvgMaxSpeed: +mx.toFixed(2) }); } }; requestAnimationFrame(f); }), ms);
  const m1 = await meas(4000); log('playing: fps / bot speed', m1.botAvgMaxSpeed < 7.5, m1);
  // die
  await p.evaluate(() => { const s = __sz.sim(), me = s.players.get(__sz.state().myId); const foe = [...s.players.values()].find((q) => q.id !== me.id && s.foe(q, me)); s.damage(me, foe, 999, false, 'p9'); });
  await p.waitForTimeout(1500); const d = await meas(3000); const st1 = await p.evaluate(() => { const s = __sz.state(); return { alive: s.me?.alive, phase: s.phase }; });
  log('after death: game keeps running (frames + sim advance)', d.fps > 2 && d.simPerReal > 0.5, { ...d, ...st1 });
  await p.waitForFunction(() => __sz.state().me?.alive, null, { timeout: 60000 }).catch(() => {});
  const st2 = await p.evaluate(() => ({ alive: __sz.state().me?.alive, phase: __sz.state().phase }));
  log('respawned (or next round) and alive', !!st2.alive, st2);
  await p.keyboard.down('KeyW'); const m2 = await meas(3000); await p.keyboard.up('KeyW'); log('keeps playing after respawn', m2.fps > 2 && m2.simPerReal > 0.5, m2);
  log('0 page errors', errs.length === 0, errs.slice(0, 5));
} finally { await b.close(); }
console.log('[death] SUMMARY', ok ? 'OK' : 'FAILED'); process.exit(ok ? 0 : 1);
