// Grid world: parsing, heights, collision helpers, ray casting and nav (A*).
export const CELL = 2;
export const STEP = 0.45;
export const PLATFORM_H = 1.6;

// type codes
export const T = { FLOOR: 0, WALL: 1, TALL: 2, CRATE: 3, STACK: 4, LOW: 5, PLAT: 6, RAMP: 7, BARREL: 8, TREE: 9 };
const CH = { '.': T.FLOOR, R: T.FLOOR, G: T.FLOOR, A: T.FLOOR, B: T.FLOOR, '#': T.WALL, H: T.TALL, c: T.CRATE, k: T.STACK, '-': T.LOW, p: T.PLAT, '>': T.RAMP, '<': T.RAMP, '^': T.RAMP, v: T.RAMP, b: T.BARREL, t: T.TREE };
const INSET = { [T.BARREL]: 0.45, [T.TREE]: 0.7, [T.CRATE]: 0.08, [T.STACK]: 0.08 };

export class World {
  constructor(map) {
    this.map = map;
    const rows = map.grid;
    this.h = rows.length; this.w = Math.max(...rows.map((r) => r.length));
    const n = this.w * this.h;
    this.type = new Uint8Array(n); this.top = new Float32Array(n);
    this.rdir = new Int8Array(n); this.r0 = new Float32Array(n); this.r1 = new Float32Array(n); // ramp: dir, start/end coord of run
    this.site = new Uint8Array(n); // 1 = A, 2 = B
    this.spawns = { R: [], G: [] }; this.sites = { A: [], B: [] };
    const th = map.theme || {};
    const H = { [T.FLOOR]: 0, [T.WALL]: th.wallH || 5, [T.TALL]: th.tallH || 9, [T.CRATE]: 1.1, [T.STACK]: 2.2, [T.LOW]: 1.0, [T.PLAT]: PLATFORM_H, [T.RAMP]: PLATFORM_H, [T.BARREL]: 1.2, [T.TREE]: 7 };
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      const ch = rows[j][i] ?? '#', k = j * this.w + i, t = CH[ch] ?? T.WALL;
      this.type[k] = t; this.top[k] = H[t];
      const cx = (i + 0.5) * CELL, cz = (j + 0.5) * CELL;
      if (ch === 'R' || ch === 'G') this.spawns[ch].push([cx, cz]);
      if (ch === 'A' || ch === 'B') { this.site[k] = ch === 'A' ? 1 : 2; this.sites[ch].push([cx, cz]); }
      if (t === T.RAMP) this.rdir[k] = { '>': 1, '<': 2, v: 3, '^': 4 }[ch];
    }
    // ramp runs
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      const k = j * this.w + i, d = this.rdir[k]; if (!d) continue;
      const horiz = d <= 2, step = horiz ? 1 : this.w;
      let a = k, b = k; while (this.rdir[a - step] === d && (horiz ? (a - 1) % this.w !== this.w - 1 : a - step >= 0)) a -= step;
      while (this.rdir[b + step] === d && (horiz ? (b + 1) % this.w !== 0 : b + step < n)) b += step;
      const ca = horiz ? a % this.w : Math.floor(a / this.w), cb = horiz ? b % this.w : Math.floor(b / this.w);
      // r0 = coordinate where height 0, r1 = where height PLATFORM_H
      if (d === 1 || d === 3) { this.r0[k] = ca * CELL; this.r1[k] = (cb + 1) * CELL; } else { this.r0[k] = (cb + 1) * CELL; this.r1[k] = ca * CELL; }
    }
    this.W = this.w * CELL; this.D = this.h * CELL;
    this.buildNav();
  }
  idx(x, z) { const i = Math.floor(x / CELL), j = Math.floor(z / CELL); if (i < 0 || j < 0 || i >= this.w || j >= this.h) return -1; return j * this.w + i; }
  // surface height of cell k at point (x,z) (point assumed inside or clamped)
  surf(k, x, z) {
    if (k < 0) return 99;
    const t = this.type[k];
    if (t === T.RAMP) { const d = this.rdir[k], c = d <= 2 ? x : z; const f = (c - this.r0[k]) / (this.r1[k] - this.r0[k]); return PLATFORM_H * Math.min(1, Math.max(0, f)); }
    return this.top[k];
  }
  inset(k) { return INSET[this.type[k]] || 0; }
  // AABB of cell k (xz) after inset
  box(k) { const i = k % this.w, j = (k / this.w) | 0, s = this.inset(k); return [i * CELL + s, j * CELL + s, (i + 1) * CELL - s, (j + 1) * CELL - s]; }
  // ground height under a circle at feet y
  ground(x, z, feet, r = 0.3) {
    let g = -1;
    const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue;
      const k = j * this.w + i, b = this.box(k);
      const px = Math.min(Math.max(x, b[0]), b[2]), pz = Math.min(Math.max(z, b[1]), b[3]);
      if ((px - x) ** 2 + (pz - z) ** 2 > r * r) { if (g < 0) g = 0; continue; }
      const h = this.surf(k, px, pz);
      if (h <= feet + STEP && h > g) g = h;
    }
    return Math.max(0, g);
  }
  // push a circle out of blocking cells; returns [x,z]
  collide(x, z, feet, r, height = 1.8) {
    for (let it = 0; it < 3; it++) {
      let moved = false;
      const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        let b, blocking;
        if (i < 0 || j < 0 || i >= this.w || j >= this.h) { b = [i * CELL, j * CELL, (i + 1) * CELL, (j + 1) * CELL]; blocking = true; }
        else {
          const k = j * this.w + i; b = this.box(k);
          const px = Math.min(Math.max(x, b[0]), b[2]), pz = Math.min(Math.max(z, b[1]), b[3]);
          blocking = this.surf(k, px, pz) > feet + STEP;
        }
        if (!blocking) continue;
        const px = Math.min(Math.max(x, b[0]), b[2]), pz = Math.min(Math.max(z, b[1]), b[3]);
        let dx = x - px, dz = z - pz; const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 < 1e-9) { // centre inside box: push along smallest axis
          const l = x - b[0], rr = b[2] - x, u = z - b[1], dd = b[3] - z, m = Math.min(l, rr, u, dd);
          if (m === l) x = b[0] - r; else if (m === rr) x = b[2] + r; else if (m === u) z = b[1] - r; else z = b[3] + r;
        } else { const d = Math.sqrt(d2), push = r - d; x += dx / d * push; z += dz / d * push; }
        moved = true;
      }
      if (!moved) break;
    }
    return [x, z];
  }
  // Ray vs world. o,d (d normalized), maxT. Returns {t, n:[x,y,z]} or null
  ray(ox, oy, oz, dx, dy, dz, maxT = 200) {
    // floor plane
    let best = maxT, bn = null;
    if (dy < 0) { const t = -oy / dy; if (t < best) { best = t; bn = [0, 1, 0]; } }
    let i = Math.floor(ox / CELL), j = Math.floor(oz / CELL);
    const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1;
    const tdx = Math.abs(CELL / (dx || 1e-12)), tdz = Math.abs(CELL / (dz || 1e-12));
    let tmx = dx > 0 ? ((i + 1) * CELL - ox) / dx : dx < 0 ? (i * CELL - ox) / dx : Infinity;
    let tmz = dz > 0 ? ((j + 1) * CELL - oz) / dz : dz < 0 ? (j * CELL - oz) / dz : Infinity;
    let t0 = 0, lastAxis = -1;
    for (let s = 0; s < 400 && t0 < best; s++) {
      const t1 = Math.min(tmx, tmz, best);
      if (i < 0 || j < 0 || i >= this.w || j >= this.h) { if (t0 < best) { best = t0; bn = lastAxis === 0 ? [-si, 0, 0] : [0, 0, -sj]; } break; }
      const k = j * this.w + i, t = this.type[k];
      if (t !== T.FLOOR) {
        let hit = null; const b = this.box(k), ins = this.inset(k);
        let ta = t0, tb = t1, ax = lastAxis, ok = true;
        if (ins > 0) { const r = slab(ox, oz, dx, dz, b); if (!r || r[1] < t0 || r[0] > t1) ok = false; else { if (r[0] > ta) { ta = r[0]; ax = r[2]; } tb = Math.min(tb, r[1]); } }
        if (ok) {
          const ya = oy + dy * ta, yb = oy + dy * tb;
          const ha = this.surf(k, ox + dx * ta, oz + dz * ta), hb = this.surf(k, ox + dx * tb, oz + dz * tb);
          if (ya <= ha) hit = [ta, ax === 0 ? [-si, 0, 0] : ax === 1 ? [0, 0, -sj] : [0, 1, 0]];
          else if (yb <= hb && dy < 0) { const hh = (ha + hb) / 2, tt = Math.max(ta, (hh - oy) / dy); hit = [tt, [0, 1, 0]]; }
        }
        if (hit) { if (hit[0] < best) { best = hit[0]; bn = hit[1]; } break; }
      }
      t0 = t1; if (tmx < tmz) { i += si; tmx += tdx; lastAxis = 0; } else { j += sj; tmz += tdz; lastAxis = 1; }
    }
    return bn ? { t: best, n: bn } : null;
  }
  los(a, b) { // a,b [x,y,z]
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-6;
    const h = this.ray(a[0], a[1], a[2], dx / L, dy / L, dz / L, L);
    return !h || h.t >= L - 0.05;
  }
  // ----- navigation -----
  walk(k) { const t = this.type[k]; return t === T.FLOOR || t === T.PLAT || t === T.RAMP; }
  edgeH(k, di, dj) { // surface height at the midpoint of cell edge toward (di,dj)
    const i = k % this.w, j = (k / this.w) | 0;
    const x = (i + 0.5 + di * 0.5) * CELL, z = (j + 0.5 + dj * 0.5) * CELL;
    return this.surf(k, x, z);
  }
  buildNav() {
    const { w, h } = this; this.nb = [];
    for (let k = 0; k < w * h; k++) {
      const L = []; this.nb.push(L); if (!this.walk(k)) continue;
      const i = k % w, j = (k / w) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
        const m = nj * w + ni; if (!this.walk(m)) continue;
        if (di && dj) { // diagonal: both orthogonals must be flat floor-level and walkable
          const a = j * w + ni, b = nj * w + i;
          if (!this.walk(a) || !this.walk(b) || this.type[k] === T.RAMP || this.type[m] === T.RAMP || this.type[a] === T.RAMP || this.type[b] === T.RAMP) continue;
          if (Math.abs(this.top[a] - this.top[k]) > 0.01 || Math.abs(this.top[b] - this.top[k]) > 0.01 || Math.abs(this.top[m] - this.top[k]) > 0.01) continue;
          L.push(m); continue;
        }
        if (Math.abs(this.edgeH(k, di, dj) - this.edgeH(m, -di, -dj)) <= 0.4) L.push(m);
      }
    }
    // walkable cells reachable from R spawn
    this.reach = new Uint8Array(w * h);
    const s = this.spawns.R[0]; if (!s) return;
    const st = this.idx(s[0], s[1]), q = [st]; this.reach[st] = 1;
    while (q.length) { const k = q.pop(); for (const m of this.nb[k]) if (!this.reach[m]) { this.reach[m] = 1; q.push(m); } }
    this.navCells = []; for (let k = 0; k < w * h; k++) if (this.reach[k]) this.navCells.push(k);
  }
  center(k) { const i = k % this.w, j = (k / this.w) | 0; const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; return [x, this.surf(k, x, z), z]; }
  nearestNav(x, z) {
    let k = this.idx(x, z); if (k >= 0 && this.reach[k]) return k;
    let best = -1, bd = 1e9; const i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL);
    for (let r = 1; r < 6 && best < 0; r++) for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) {
      if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue; const m = j * this.w + i; if (!this.reach[m]) continue;
      const d = (i - i0) ** 2 + (j - j0) ** 2; if (d < bd) { bd = d; best = m; }
    }
    return best;
  }
  path(from, to) { // A* over cells
    if (from < 0 || to < 0) return null; if (from === to) return [to];
    const { w } = this, n = w * this.h;
    const g = this._g || (this._g = new Float32Array(n)), came = this._c || (this._c = new Int32Array(n)), seen = this._s || (this._s = new Uint32Array(n));
    this._gen = (this._gen || 0) + 1; const gen = this._gen;
    const hx = (k) => { const dx = Math.abs(k % w - to % w), dz = Math.abs(((k / w) | 0) - ((to / w) | 0)); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    const heap = [[hx(from), from]]; g[from] = 0; came[from] = -1; seen[from] = gen;
    const closed = new Set();
    while (heap.length) {
      const [, k] = hpop(heap); if (k === to) break; if (closed.has(k)) continue; closed.add(k);
      for (const m of this.nb[k]) {
        const diag = (m % w !== k % w) && (((m / w) | 0) !== ((k / w) | 0));
        const ng = g[k] + (diag ? 1.414 : 1) + (this.danger ? this.danger[m] || 0 : 0);
        if (seen[m] !== gen || ng < g[m]) { seen[m] = gen; g[m] = ng; came[m] = k; hpush(heap, [ng + hx(m), m]); }
      }
    }
    if (seen[to] !== gen) return null;
    const out = []; for (let k = to; k !== -1; k = came[k]) out.push(k); return out.reverse();
  }
}
function slab(ox, oz, dx, dz, b) {
  let tmin = -Infinity, tmax = Infinity, ax = -1;
  if (Math.abs(dx) < 1e-12) { if (ox < b[0] || ox > b[2]) return null; } else { let a = (b[0] - ox) / dx, c = (b[2] - ox) / dx; if (a > c) [a, c] = [c, a]; if (a > tmin) { tmin = a; ax = 0; } tmax = Math.min(tmax, c); }
  if (Math.abs(dz) < 1e-12) { if (oz < b[1] || oz > b[3]) return null; } else { let a = (b[1] - oz) / dz, c = (b[3] - oz) / dz; if (a > c) [a, c] = [c, a]; if (a > tmin) { tmin = a; ax = 1; } tmax = Math.min(tmax, c); }
  if (tmax < tmin || tmax < 0) return null; return [tmin, tmax, ax];
}
function hpush(h, v) { h.push(v); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
function hpop(h) { const top = h[0], last = h.pop(); if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } } return top; }
