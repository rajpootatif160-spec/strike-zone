// Data-driven maps: each map = layout parameters (fed to a seeded generator) + a theme.
// The generator always produces: two team spawns (R bottom, G top), lanes/streets, two bomb-site
// style areas (A, B), cover, raised platforms with ramps, and tall background buildings.
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const WALKC = new Set(['.', 'R', 'G', 'A', 'B', 'p', '>', '<', '^', 'v']);
export function generate(p) {
  const r = rng(p.seed), ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  const W = p.w, H = p.h;
  const g = Array.from({ length: H }, () => Array(W).fill('#'));
  const inb = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1;
  const set = (x, y, c) => { if (inb(x, y)) g[y][x] = c; };
  const carve = (x0, y0, x1, y1, c = '.') => { if (x0 > x1) [x0, x1] = [x1, x0]; if (y0 > y1) [y0, y1] = [y1, y0]; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inb(x, y) && (g[y][x] === '#' || c !== '.')) set(x, y, c); };
  const cx = Math.floor(W / 2);
  const sw = p.spawnW || 10;
  const RS = [cx - sw / 2, H - 5, cx + sw / 2 - 1, H - 2], GS = [cx - sw / 2, 1, cx + sw / 2 - 1, 4];
  const keep = new Set(); // cells that must stay open
  const markKeep = (x0, y0, x1, y1) => { for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) keep.add(y * W + x); };
  carve(...RS); carve(...GS); markKeep(...RS); markKeep(...GS);
  const lane = (x, w, ya, yb) => carve(x - (w >> 1), ya, x - (w >> 1) + w - 1, yb);
  const sites = [];
  if (p.type === 'blocks') {
    // city-block grid: streets every `block` cells, some streets shifted, some blocks opened into plazas
    const bs = p.block || 7, sw2 = p.street || 3;
    for (let x = 2; x < W - 2; x += bs) if (r() > 0.12 || x < 4 || x > W - 6) lane(x + 1, sw2, 5, H - 6);
    for (let y = 5; y < H - 5; y += bs - 1) if (r() > 0.1) carve(2, y, W - 3, y + sw2 - 2);
    carve(2, 5, W - 3, 5 + sw2 - 2); carve(2, H - 6 - (sw2 - 2), W - 3, H - 6);
    lane(2 + (sw2 >> 1), sw2, 5, H - 6); lane(W - 3 - (sw2 >> 1), sw2, 5, H - 6);
    for (let i = 0; i < (p.plazas || 2); i++) { const px = ri(5, W - 10), py = ri(9, H - 14); carve(px, py, px + ri(3, 5), py + ri(3, 4)); }
  } else {
    const lanes = p.lanes || [0.17, 0.5, 0.83], lw = p.laneW || 3;
    const yTop = 6, yBot = H - 7;
    lanes.forEach((fx, li) => {
      let x = Math.round(W * fx); const jogs = p.jogs ?? 2; const rows = [];
      for (let j = 0; j < jogs; j++) rows.push(ri(yTop + 4, yBot - 4)); rows.sort((a, b) => b - a);
      let y = yBot;
      // link to R spawn with an L corridor
      const by = ri(H - 8, H - 6); carve(x, by, cx, by + (lw > 3 ? 2 : 1)); carve(cx - 1, by, cx, RS[1]); lane(x, lw, by, yBot);
      for (const jr of rows) { lane(x, lw, jr, y); const nx = Math.min(W - 4, Math.max(3, x + (r() < 0.5 ? -1 : 1) * ri(2, 3))); carve(x, jr, nx, jr + 1); x = nx; y = jr; }
      lane(x, lw, yTop, y);
      // link to G spawn
      const ty = ri(3, 5); carve(x, ty, cx, ty + 1); lane(x, lw, ty, yTop);
      lanes[li] = x;
    });
    (p.connectors || [[0, 0.55], [1, 0.42]]).forEach(([a, fy]) => { const y = Math.round(H * fy); carve(lanes[a], y, lanes[a + 1], y + (p.connW || 2) - 1); });
    if (p.plaza) { const pw = Math.round(W * p.plaza[0]), ph = Math.round(H * p.plaza[1]); carve(cx - (pw >> 1), Math.round(H * 0.5) - (ph >> 1), cx + (pw >> 1), Math.round(H * 0.5) + (ph >> 1)); }
    p._lanes = lanes;
  }
  // bomb sites
  const sy = Math.round(H * (p.siteY || 0.26)), sW = p.siteW || 9, sH = p.siteH || 7;
  const sxs = p.siteX || [0.2, 0.8];
  ['A', 'B'].forEach((L, i) => {
    let x0 = Math.round(W * sxs[i]) - (sW >> 1); x0 = Math.max(2, Math.min(W - 2 - sW, x0));
    const y0 = sy - (sH >> 1);
    carve(x0, y0, x0 + sW - 1, y0 + sH - 1);
    for (let y = y0; y < y0 + sH; y++) for (let x = x0; x < x0 + sW; x++) if (g[y][x] === '.') g[y][x] = L;
    sites.push([x0, y0, x0 + sW - 1, y0 + sH - 1]);
    // ensure site is linked toward G spawn and toward centre
    carve(x0 + (sW >> 1), 3, x0 + (sW >> 1) + 1, y0); carve(x0 + (sW >> 1), 3, cx, 4);
  });
  // alcoves / side rooms for variety
  for (let n = 0; n < (p.alcoves ?? 8); n++) {
    for (let tries = 0; tries < 30; tries++) {
      const x = ri(2, W - 6), y = ri(6, H - 9), w = ri(2, 4), h = ri(2, 3);
      let touch = false; for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) if (inb(xx, yy) && WALKC.has(g[yy][xx])) touch = true;
      if (touch) { carve(x, y, x + w - 1, y + h - 1); break; }
    }
  }
  const reachOK = () => { // all walkable cells connected (4-neighbour, ramps/platforms count as walkable)
    let start = -1, total = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (WALKC.has(g[y][x])) { total++; if (start < 0) start = y * W + x; }
    const seen = new Uint8Array(W * H), q = [start]; seen[start] = 1; let c = 0;
    while (q.length) { const k = q.pop(); c++; const x = k % W, y = (k / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy, m = ny * W + nx; if (!seen[m] && WALKC.has(g[ny][nx])) { seen[m] = 1; q.push(m); } } }
    return c === total;
  };
  const openN = (x, y) => { let c = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (WALKC.has(g[y + dy]?.[x + dx])) c++; return c; };
  // raised platforms with a ramp, inside sites and in the open
  const tryPlatform = (x0, y0, x1, y1) => {
    for (let tries = 0; tries < 40; tries++) {
      const dir = ri(0, 3), pw = ri(2, 3), ph = 2, rl = 2;
      const x = ri(x0, x1), y = ri(y0, y1);
      const cells = [], ramp = [];
      for (let yy = 0; yy < ph; yy++) for (let xx = 0; xx < pw; xx++) cells.push([x + xx, y + yy]);
      // ramp leaves from the middle of one side, rising toward the platform
      if (dir === 0) for (let k = 0; k < rl; k++) ramp.push([x - 1 - k, y, '>']); // ramp west of platform rising east
      if (dir === 1) for (let k = 0; k < rl; k++) ramp.push([x + pw + k, y, '<']);
      if (dir === 2) for (let k = 0; k < rl; k++) ramp.push([x, y - 1 - k, 'v']);
      if (dir === 3) for (let k = 0; k < rl; k++) ramp.push([x, y + ph + k, '^']);
      const all = [...cells, ...ramp];
      if (!all.every(([a, b]) => inb(a, b) && '.AB'.includes(g[b][a]) && !keep.has(b * W + a))) continue;
      const low = ramp[ramp.length - 1], lx = low[0] + (dir === 0 ? -1 : dir === 1 ? 1 : 0), ly = low[1] + (dir === 2 ? -1 : dir === 3 ? 1 : 0);
      if (!inb(lx, ly) || !'.AB'.includes(g[ly][lx])) continue;
      const backup = all.map(([a, b]) => g[b][a]);
      cells.forEach(([a, b]) => (g[b][a] = 'p')); ramp.forEach(([a, b, c]) => (g[b][a] = c));
      keep.add(ly * W + lx);
      if (reachOK()) return true;
      all.forEach(([a, b], i) => (g[b][a] = backup[i]));
    }
    return false;
  };
  sites.forEach((s) => { for (let i = 0; i < (p.sitePlatforms ?? 1); i++) tryPlatform(s[0], s[1], s[2] - 1, s[3] - 1); });
  for (let i = 0; i < (p.platforms ?? 2); i++) tryPlatform(3, 8, W - 6, H - 10);
  // cover clusters
  const props = p.props || { c: 5, k: 3, '-': 2, b: 1 };
  const bag = []; for (const [k, v] of Object.entries(props)) for (let i = 0; i < v; i++) bag.push(k);
  const cand = []; for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if ('.AB'.includes(g[y][x]) && !keep.has(y * W + x)) cand.push([x, y]);
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  const dens = p.cover ?? 0.09;
  for (const [x, y] of cand) {
    if (r() > dens * (g[y][x] === '.' ? 1 : 2.2)) continue;
    if (!'.AB'.includes(g[y][x]) || openN(x, y) < 8) continue;
    const ch = bag[Math.floor(r() * bag.length)];
    const cl = [[x, y]]; if (ch !== 'b' && ch !== 't' && r() < 0.45) cl.push(r() < 0.5 ? [x + 1, y] : [x, y + 1]);
    if (!cl.every(([a, b]) => '.AB'.includes(g[b]?.[a]) && !keep.has(b * W + a))) continue;
    const back = cl.map(([a, b]) => g[b][a]);
    cl.forEach(([a, b], i) => (g[b][a] = i === 1 && ch === 'k' ? 'c' : ch));
    if (!reachOK()) cl.forEach(([a, b], i) => (g[b][a] = back[i]));
  }
  // tall background buildings (deep inside wall mass)
  const tallP = p.tall ?? 0.55;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y][x] !== '#') continue; let deep = true;
    for (let dy = -1; dy <= 1 && deep; dy++) for (let dx = -1; dx <= 1; dx++) { const c = g[y + dy]?.[x + dx]; if (c !== undefined && c !== '#' && c !== 'H') { deep = false; break; } }
    const blk = rng(((x >> 2) * 73856093) ^ ((y >> 2) * 19349663) ^ p.seed)();
    if (deep && blk < tallP) g[y][x] = 'H';
  }
  // spawns
  for (const [S, L] of [[RS, 'R'], [GS, 'G']]) for (let y = S[1]; y <= S[3]; y++) for (let x = S[0]; x <= S[2]; x++) if (g[y][x] === '.') g[y][x] = L;
  // outer ring always wall
  for (let x = 0; x < W; x++) { g[0][x] = '#'; g[H - 1][x] = '#'; } for (let y = 0; y < H; y++) { g[y][0] = '#'; g[y][W - 1] = '#'; }
  return g.map((row) => row.join(''));
}

// ---------- themes ----------
export const THEMES = {
  desert: { sky: ['#5fa8e6', '#f3dcb0'], fog: ['#efd9b0', 0.008], sun: ['#fff1d6', 2.6], hemi: ['#bfd8ff', '#a8875a', 1.1], sunDir: [-0.5, 1, 0.35],
    floor: ['sand', '#cfb27c', '#b89560'], wall: ['plaster', '#d9bf8c', '#b99a66'], tall: ['plaster', '#c7a877', '#a5845a'], crate: ['crate', '#a8783f', '#6d4a22'], low: ['plaster', '#cdb07a', '#a88b5a'], plat: ['stone', '#bfa275', '#977b52'], barrel: '#5a6b3a', tree: 'palm', wallH: 5, tallH: 9 },
  warehouse: { sky: ['#6e7c8c', '#c9c4b8'], fog: ['#9a958a', 0.012], sun: ['#ffe9c4', 2.0], hemi: ['#c9d3e0', '#5a5145', 1.3], sunDir: [0.4, 1, 0.6],
    floor: ['concrete', '#8d8a83', '#6f6c66'], wall: ['metal', '#7d8a94', '#5b666e'], tall: ['metal', '#6b7680', '#4c555c'], crate: ['container', '#b4432f', '#7a2a1c'], low: ['concrete', '#a09c92', '#7f7b72'], plat: ['metal', '#6a6f72', '#4e5254'], barrel: '#2f5f9a', tree: 'pillar', wallH: 6, tallH: 10 },
  snow: { sky: ['#9fb8d6', '#eef3f8'], fog: ['#e6edf4', 0.016], sun: ['#ffffff', 2.0], hemi: ['#e8f0ff', '#8a9aa8', 1.4], sunDir: [0.3, 0.8, -0.5],
    floor: ['snow', '#e9eef3', '#c9d3dd'], wall: ['planks', '#7a5a3e', '#56402c'], tall: ['rock', '#8a929a', '#646b72'], crate: ['crate', '#8c6a42', '#5e4529'], low: ['snowwall', '#dfe7ee', '#b7c3cf'], plat: ['metal', '#6f7880', '#525a62'], barrel: '#8a2a22', tree: 'pine', wallH: 5, tallH: 11 },
  rooftops: { sky: ['#3b6fb0', '#ffc78f'], fog: ['#e8b98f', 0.01], sun: ['#ffd4a0', 2.4], hemi: ['#a9c4ff', '#6b5a4c', 1.1], sunDir: [-0.7, 0.6, 0.2],
    floor: ['gravel', '#8f8a86', '#6e6965'], wall: ['brick', '#9c4b36', '#6e3022'], tall: ['windows', '#48566a', '#9fc3e8'], crate: ['vent', '#a5aab0', '#71777e'], low: ['concrete', '#b5afa6', '#8b867e'], plat: ['metal', '#5e656c', '#43484d'], barrel: '#c9a227', tree: 'antenna', wallH: 4, tallH: 16 },
  jungle: { sky: ['#6aa58a', '#d8ecc8'], fog: ['#a9c79a', 0.02], sun: ['#fff4cf', 2.1], hemi: ['#d6f0c8', '#3e5a2a', 1.2], sunDir: [0.2, 1, 0.4],
    floor: ['grass', '#5f8a3c', '#476c2a'], wall: ['temple', '#8e8a6a', '#66634a'], tall: ['temple', '#7a7658', '#58553e'], crate: ['crate', '#7b5a32', '#523a1e'], low: ['temple', '#9a9576', '#706b52'], plat: ['temple', '#a29d7c', '#78735a'], barrel: '#6b4a2a', tree: 'jungle', wallH: 6, tallH: 12 },
  metro: { sky: ['#1b2230', '#4a5468'], fog: ['#262c38', 0.022], sun: ['#dfe8ff', 1.6], hemi: ['#9fb0d0', '#30343c', 1.6], sunDir: [0.1, 1, 0.2],
    floor: ['tiles', '#9aa0a8', '#7a8088'], wall: ['walltiles', '#d9dde2', '#2f7d6d'], tall: ['concrete', '#575c63', '#3f4348'], crate: ['vending', '#c23b3b', '#e8e8e8'], low: ['concrete', '#8f949b', '#6c7076'], plat: ['tiles', '#b8bcc2', '#8a8f96'], barrel: '#e0b23a', tree: 'pillar', wallH: 5, tallH: 8 },
  docks: { sky: ['#7fa6c9', '#dfe6ea'], fog: ['#b9c8d2', 0.012], sun: ['#fff3e0', 2.3], hemi: ['#cfe0ef', '#4f5a60', 1.2], sunDir: [0.6, 0.9, -0.3],
    floor: ['planks', '#8a7458', '#655440'], wall: ['metal', '#3f6e8c', '#2b4f66'], tall: ['container', '#2f7a4a', '#1e5232'], crate: ['container', '#c97a2a', '#8a4f15'], low: ['concrete', '#9a9a94', '#73736e'], plat: ['metal', '#6d6f70', '#4f5152'], barrel: '#b03a2e', tree: 'bollard', wallH: 5, tallH: 8 },
  office: { sky: ['#6f8fb5', '#e7eef6'], fog: ['#d7dde4', 0.012], sun: ['#ffffff', 1.8], hemi: ['#eef3fa', '#7a7f86', 1.6], sunDir: [0.3, 1, 0.5],
    floor: ['carpet', '#5d6b7d', '#4a5666'], wall: ['drywall', '#e4e1da', '#c5c1b8'], tall: ['windows', '#3c4f66', '#b5d3f0'], crate: ['desk', '#a88a62', '#6f5a3e'], low: ['cubicle', '#7f8fa3', '#5f6d80'], plat: ['tiles', '#c9c9c4', '#a3a39e'], barrel: '#3a8a4a', tree: 'plant', wallH: 4, tallH: 14 },
  castle: { sky: ['#5c6f96', '#d7c9b3'], fog: ['#b7ae9f', 0.014], sun: ['#ffe2b8', 2.2], hemi: ['#c8d0e6', '#5a5142', 1.2], sunDir: [-0.4, 0.9, -0.4],
    floor: ['cobble', '#8a8478', '#6a655b'], wall: ['blocks', '#8f8a80', '#6b665e'], tall: ['blocks', '#7c776e', '#5b5750'], crate: ['crate', '#7a5532', '#4f361e'], low: ['blocks', '#9a958a', '#75716a'], plat: ['planks', '#7a5d3e', '#57412a'], barrel: '#6a4a2a', tree: 'column', wallH: 7, tallH: 13 },
  village: { sky: ['#78b3e8', '#e6f1f7'], fog: ['#cfe2d0', 0.012], sun: ['#fff6dc', 2.4], hemi: ['#d8ecff', '#5a6b3a', 1.2], sunDir: [0.5, 1, 0.3],
    floor: ['grass', '#6f9a45', '#557a32'], wall: ['timber', '#e9dfc8', '#5a3d24'], tall: ['roof', '#9a4a32', '#6e3020'], crate: ['hay', '#d8b45a', '#a8863a'], low: ['fence', '#8a6a44', '#5e4529'], plat: ['planks', '#8a6a44', '#5e4529'], barrel: '#7a5532', tree: 'oak', wallH: 4.5, tallH: 8 },
  canyon: { sky: ['#4f8fd6', '#f6c99a'], fog: ['#e2a878', 0.009], sun: ['#ffe0b0', 2.7], hemi: ['#b6d0ff', '#8a4f2c', 1.1], sunDir: [0.7, 0.8, 0.2],
    floor: ['sand', '#c98a58', '#a86c3e'], wall: ['rock', '#b5683c', '#874723'], tall: ['rock', '#a35a30', '#7a3f1d'], crate: ['crate', '#9b7343', '#664821'], low: ['rock', '#b97a4c', '#8c5530'], plat: ['planks', '#8a6a44', '#5e4529'], barrel: '#4a5b6b', tree: 'cactus', wallH: 7, tallH: 14 },
  neon: { sky: ['#0b0820', '#3a1650'], fog: ['#1a0f2e', 0.02], sun: ['#c8b0ff', 1.3], hemi: ['#b48cff', '#20283a', 1.7], sunDir: [-0.3, 1, 0.4],
    floor: ['asphalt', '#2c2f38', '#1d1f26'], wall: ['neonwall', '#2a2d3a', '#ff3fa4'], tall: ['windows', '#1a1d2a', '#46e0ff'], crate: ['container', '#3a3f55', '#20bfe0'], low: ['concrete', '#4a4d58', '#33353d'], plat: ['metal', '#3f4350', '#2a2d36'], barrel: '#ff3fa4', tree: 'lamp', wallH: 5, tallH: 15 },
};

// ---------- map list ----------
const DEFS = [
  { id: 'dune', name: 'Dune Market', theme: 'desert', blurb: 'Sun-baked bazaar, three lanes, open mid.', gen: { seed: 101, w: 40, h: 46, lanes: [0.16, 0.5, 0.84], laneW: 3, plaza: [0.3, 0.14], connectors: [[0, 0.56], [1, 0.4]], props: { c: 5, k: 3, '-': 2, b: 2, t: 1 } } },
  { id: 'depot', name: 'Depot 9', theme: 'warehouse', blurb: 'Container yard inside a giant warehouse.', gen: { seed: 202, w: 38, h: 44, lanes: [0.2, 0.5, 0.8], laneW: 4, jogs: 1, connectors: [[0, 0.62], [1, 0.62], [0, 0.38]], cover: 0.13, props: { c: 4, k: 5, b: 1, t: 1 } } },
  { id: 'frost', name: 'Frostline', theme: 'snow', blurb: 'Snowed-in outpost with wooden huts.', gen: { seed: 303, w: 42, h: 46, lanes: [0.15, 0.45, 0.85], laneW: 3, jogs: 3, connectors: [[0, 0.5], [1, 0.6], [1, 0.36]], props: { c: 4, k: 2, '-': 4, t: 2 } } },
  { id: 'skyline', name: 'Skyline', theme: 'rooftops', blurb: 'Rooftop blocks between skyscrapers.', gen: { type: 'blocks', seed: 404, w: 40, h: 44, block: 8, street: 3, plazas: 3, props: { c: 5, k: 2, '-': 3, t: 1 } } },
  { id: 'verdant', name: 'Verdant Ruins', theme: 'jungle', blurb: 'Overgrown temple courtyards.', gen: { seed: 505, w: 40, h: 46, lanes: [0.18, 0.5, 0.82], laneW: 3, jogs: 2, plaza: [0.36, 0.18], siteW: 10, siteH: 8, connectors: [[0, 0.45], [1, 0.62]], props: { c: 2, '-': 4, t: 4, k: 1 } } },
  { id: 'underpass', name: 'Underpass', theme: 'metro', blurb: 'Metro platforms and service tunnels.', gen: { seed: 606, w: 44, h: 40, lanes: [0.12, 0.38, 0.62, 0.88], laneW: 3, jogs: 1, connectors: [[0, 0.5], [1, 0.38], [1, 0.62], [2, 0.5]], siteY: 0.28, props: { c: 3, '-': 3, t: 3 } } },
  { id: 'harbor', name: 'Harbor Rust', theme: 'docks', blurb: 'Shipping containers on the waterfront.', gen: { seed: 707, w: 42, h: 44, lanes: [0.15, 0.5, 0.85], laneW: 4, jogs: 2, cover: 0.12, connectors: [[0, 0.6], [1, 0.45]], props: { c: 5, k: 5, b: 2 } } },
  { id: 'highrise', name: 'Highrise', theme: 'office', blurb: 'Open-plan office floor full of desks.', gen: { type: 'blocks', seed: 808, w: 38, h: 42, block: 6, street: 3, plazas: 4, cover: 0.12, props: { c: 6, '-': 4, t: 2 } } },
  { id: 'ironkeep', name: 'Ironkeep', theme: 'castle', blurb: 'Castle courtyards and narrow gates.', gen: { seed: 909, w: 40, h: 48, lanes: [0.2, 0.5, 0.8], laneW: 3, jogs: 2, plaza: [0.4, 0.2], siteW: 10, siteH: 8, connectors: [[0, 0.32], [1, 0.32], [0, 0.66]], props: { c: 3, k: 1, '-': 2, t: 3 } } },
  { id: 'millbrook', name: 'Millbrook', theme: 'village', blurb: 'Farm village lanes, haystacks and fences.', gen: { type: 'blocks', seed: 1010, w: 42, h: 46, block: 9, street: 3, plazas: 3, props: { c: 5, '-': 4, t: 3 } } },
  { id: 'mesa', name: 'Red Mesa', theme: 'canyon', blurb: 'Winding canyon trails and a mining camp.', gen: { seed: 1111, w: 42, h: 48, lanes: [0.14, 0.5, 0.86], laneW: 4, jogs: 4, connectors: [[0, 0.5], [1, 0.42]], props: { c: 3, k: 2, b: 2, t: 2 } } },
  { id: 'neon', name: 'Neon Alley', theme: 'neon', blurb: 'Rain-slick night streets under neon.', gen: { type: 'blocks', seed: 1212, w: 40, h: 44, block: 7, street: 3, plazas: 2, props: { c: 4, k: 2, b: 2, t: 2 } } },
  { id: 'quarry', name: 'Sunken Quarry', theme: 'canyon', blurb: 'Terraced pit mine with long sightlines.', gen: { seed: 1313, w: 44, h: 50, lanes: [0.13, 0.4, 0.6, 0.87], laneW: 4, jogs: 3, plaza: [0.4, 0.2], connectors: [[0, 0.45], [1, 0.55], [2, 0.45]], props: { c: 4, k: 3, b: 3, t: 1 } } },
  { id: 'pinehollow', name: 'Pine Hollow', theme: 'snow', blurb: 'Lodge grounds between frozen pine blocks.', gen: { type: 'blocks', seed: 1414, w: 44, h: 46, block: 8, street: 3, plazas: 3, cover: 0.1, props: { c: 4, '-': 3, t: 5, k: 1 } } },
  { id: 'foundry', name: 'Foundry', theme: 'warehouse', blurb: 'Steel works with crane halls and catwalks.', gen: { type: 'blocks', seed: 1515, w: 42, h: 48, block: 7, street: 4, plazas: 3, cover: 0.14, props: { c: 5, k: 5, b: 3, t: 1 } } },
];

const cache = {};
export const MAPS = DEFS.map((d) => ({ id: d.id, name: d.name, theme: d.theme, blurb: d.blurb }));
export function getMap(id) {
  if (cache[id]) return cache[id];
  const d = DEFS.find((m) => m.id === id) || DEFS[0];
  const theme = THEMES[d.theme];
  return (cache[id] = { id: d.id, name: d.name, themeId: d.theme, theme, grid: generate({ ...d.gen }) });
}
