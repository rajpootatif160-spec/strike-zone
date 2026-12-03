// Headless mode test: every mode runs with bots on several maps; checks the objective logic actually happens. node tests/modes.mjs
import { Sim } from '../src/sim.js';
import { MAPS } from '../src/maps.js';
let fail = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, x ? JSON.stringify(x) : ''); if (!c) fail++; };
const run = (cfg, secs, hook) => { const s = new Sim({ difficulty: 'normal', teamSize: 4, killLimit: 25, ...cfg }); s.fillBots(); s.start(); const st = { ev: {}, ticks: 0 }; for (let i = 0; i < secs * 60 && s.phase !== 'over'; i++) { s.tick(); st.ticks = i; for (const e of s.events) st.ev[e.k] = (st.ev[e.k] || 0) + 1; hook?.(s, i, st); s.events.length = 0; } return { s, st }; };
for (const map of ['dune', MAPS[3].id, MAPS[7].id]) {
  let r = run({ map, mode: 'ffa', ffaSize: 8, killLimit: 12 }, 360);
  const bots = [...r.s.players.values()];
  ok(`ffa ${map}: 8 players, everyone is a foe, match ends on kill limit`, bots.length === 8 && r.s.foe(bots[0], bots[1]) && r.s.phase === 'over', { phase: r.s.phase, top: Math.max(...bots.map((p) => p.kills)), kills: r.st.ev.kill });
  r = run({ map, mode: 'kc', scoreLimit: 12 }, 360); ok(`kc ${map}: tags drop and get confirmed/denied`, (r.st.ev.tag || 0) > 0 && r.st.ev.kill > 5, { tags: r.st.ev.tag, kills: r.st.ev.kill, score: [r.s.score.R, r.s.score.G], phase: r.s.phase });
  let inZone = 0; r = run({ map, mode: 'hp', scoreLimit: 60 }, 300, (s) => { const z = s.zones[s.hpIdx]; for (const p of s.players.values()) if (p.alive && p.bot && Math.hypot(p.x - z.x, p.z - z.z) < z.r) { inZone++; break; } });
  ok(`hp ${map}: zone rotates, bots enter it and teams score`, (r.st.ev.zone || 0) >= 1 && inZone > 600 && r.s.score.R + r.s.score.G > 5, { rotations: r.st.ev.zone, botTicksInZone: inZone, score: [r.s.score.R, r.s.score.G], zones: r.s.zones.length });
  r = run({ map, mode: 'dom', scoreLimit: 60 }, 300); ok(`dom ${map}: 3 flags captured by bots and score`, r.s.zones.length === 3 && (r.st.ev.flag || 0) >= 1 && r.s.score.R + r.s.score.G > 5, { flags: r.st.ev.flag, score: [r.s.score.R, r.s.score.G] });
  r = run({ map, mode: 'tdm', teamSize: 2, killLimit: 15, timeLimit: 200 }, 400); ok(`2v2 duel preset ${map}: 4 players, match ends (15 kills or time)`, r.s.players.size === 4 && r.s.phase === 'over' && r.s.score.R + r.s.score.G > 5, { score: [r.s.score.R, r.s.score.G] });
  r = run({ map, mode: 'elim', teamSize: 5, toWin: 2 }, 400); ok(`elimination ${map} still works`, (r.st.ev.roundEnd || 0) >= 2, { rounds: r.st.ev.roundEnd });
}
process.exit(fail ? 1 : 0);
