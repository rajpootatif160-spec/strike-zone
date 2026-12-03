// Bomb plant / defuse test (headless): bots carry, plant, defend and defuse. node tests/bomb.mjs
import { Sim } from '../src/sim.js';
import { MAPS } from '../src/maps.js';
const tot = {}; let rounds = 0, reasons = {};
for (const m of MAPS.slice(0, 15)) {
  const s = new Sim({ map: m.id, mode: 'elim', difficulty: 'normal', teamSize: 5, toWin: 4 }); s.fillBots(); s.start();
  for (let i = 0; i < 60 * 300 && s.phase !== 'over'; i++) { s.tick(); for (const e of s.events) { if (e.k === 'bomb') tot[e.a] = (tot[e.a] || 0) + 1; if (e.k === 'roundEnd') { rounds++; reasons[e.reason] = (reasons[e.reason] || 0) + 1; } } s.events.length = 0; }
}
console.log('bomb events', JSON.stringify(tot), 'rounds', rounds, 'end reasons', JSON.stringify(reasons));
// forced scenario: bomb planted, Raiders gone -> a Guardian bot must walk over and defuse
{ const s = new Sim({ map: 'dune', mode: 'elim', difficulty: 'normal', teamSize: 3 }); s.fillBots(); s.start(); s.timer = 0.01; for (let i = 0; i < 5; i++) s.tick();
  const R = [...s.players.values()].filter((p) => p.team === 'R'), site = s.world.sites.A[3]; R.forEach((p) => { p.alive = false; });
  s.bomb = { st: 'planted', x: site[0], y: 0, z: site[1], site: 'A', t: 40, plp: 0, dfp: 0, carrier: null }; let res = null;
  for (let i = 0; i < 60 * 45 && !res; i++) { s.tick(); for (const e of s.events) if (e.k === 'bomb' && (e.a === 'defused' || e.a === 'explode')) res = e.a; s.events.length = 0; }
  console.log('forced defuse scenario ->', res, 'score', s.score.R, s.score.G); tot.forcedDefuse = res === 'defused' ? 1 : 0; }
const ok = tot.forcedDefuse === 1 && tot.plant >= 5 && (tot.defused >= 1 || tot.explode >= 1) && tot.pickup >= 0; console.log(ok ? 'PASS' : 'FAIL', 'bots plant and the bomb resolves'); process.exit(ok ? 0 : 1);
