import { MAPS, getMap } from '../src/maps.js';
import { World } from '../src/world.js';
let bad = 0;
for (const m of MAPS) {
  const t0 = Date.now(); const def = getMap(m.id); const w = new World(def);
  const idx = (p) => w.idx(p[0], p[1]);
  const gs = w.spawns.G.filter((p) => w.reach[idx(p)]).length, rs = w.spawns.R.length;
  const a = w.sites.A.filter((p) => w.reach[idx(p)]).length, b = w.sites.B.filter((p) => w.reach[idx(p)]).length;
  const walk = [...w.type].filter((t, k) => w.walk(k)).length;
  const counts = {}; for (const r of def.grid) for (const c of r) counts[c] = (counts[c] || 0) + 1;
  const ok = gs >= 10 && rs >= 10 && a > 10 && b > 10 && w.navCells.length > walk * 0.9;
  if (!ok) bad++;
  console.log(`${ok ? 'OK ' : 'BAD'} ${m.id.padEnd(10)} ${w.w}x${w.h} (${w.W}x${w.D}m) spawnsR=${rs} G-reach=${gs} siteA=${a} siteB=${b} nav=${w.navCells.length}/${walk} ramps=${(counts['>']||0)+(counts['<']||0)+(counts['^']||0)+(counts['v']||0)} plat=${counts.p||0} cover=${(counts.c||0)+(counts.k||0)+(counts['-']||0)+(counts.b||0)+(counts.t||0)} ${Date.now()-t0}ms`);
  if (process.argv.includes(m.id)) console.log(def.grid.join('\n'));
}
process.exit(bad ? 1 : 0);
