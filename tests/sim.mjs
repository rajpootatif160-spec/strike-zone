// Headless simulation test: 5v5 bots fight on each map; checks movement, shooting and kills.
import { Sim } from '../src/sim.js';
import { MAPS } from '../src/maps.js';
const only = process.argv[2];
let fail = 0;
for (const m of MAPS) {
  if (only && m.id !== only) continue;
  const s = new Sim({ map: m.id, difficulty: 'normal', teamSize: 5, toWin: 3 });
  s.fillBots(); s.start();
  let kills = 0, shots = 0, rounds = 0, dist = 0; const pos = new Map();
  const t0 = Date.now();
  for (let i = 0; i < 60 * 60 * 4 && s.phase !== 'over'; i++) {
    s.tick();
    for (const e of s.events) { if (e.k === 'kill') kills++; if (e.k === 'shot') shots++; if (e.k === 'roundEnd') rounds++; }
    s.events.length = 0;
    if (i % 60 === 0) for (const p of s.players.values()) { const o = pos.get(p.id); if (o && p.alive) dist += Math.hypot(p.x - o[0], p.z - o[1]); pos.set(p.id, [p.x, p.z]); }
  }
  const ok = kills > 5 && rounds >= 2;
  if (!ok) fail++;
  console.log(`${ok ? 'OK ' : 'BAD'} ${m.id.padEnd(10)} simTime=${s.time.toFixed(0)}s rounds=${rounds} score=${s.score.R}-${s.score.G} kills=${kills} shots=${shots} botDist=${dist.toFixed(0)}m phase=${s.phase} cpu=${Date.now() - t0}ms`);
}
process.exit(fail ? 1 : 0);
