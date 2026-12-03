// Bots throw grenades: count throw/boom events across several maps. node tests/nades.mjs
import { Sim } from '../src/sim.js';
let thr = 0, boom = {}, hurt = 0;
for (const map of ['dune', 'depot', 'harbor', 'foundry']) {
  const s = new Sim({ map, difficulty: 'hard', teamSize: 5, toWin: 4 }); s.fillBots(); s.start();
  for (let i = 0; i < 60 * 240 && s.phase !== 'over'; i++) { s.tick(); for (const e of s.events) { if (e.k === 'throw') thr++; if (e.k === 'boom') boom[e.t] = (boom[e.t] || 0) + 1; if (e.k === 'hit' && e.d > 0 && e.w === undefined) {} } s.events.length = 0; }
}
console.log('bot grenade throws', thr, 'booms', JSON.stringify(boom));
const ok = thr >= 4 && Object.keys(boom).length >= 1; console.log(ok ? 'PASS' : 'FAIL', 'bots throw grenades'); process.exit(ok ? 0 : 1);
