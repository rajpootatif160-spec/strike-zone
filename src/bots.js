// Bot AI: A* navigation on the map grid, line of sight, reaction delay, aim error by difficulty,
// strafing, retreating to cover, investigating sounds/damage, team callouts.
import { K, eyeH, headY } from './movement.js';
import { WEAPONS } from './weapons.js';
const DIFF = {
  easy: { react: 0.7, err0: 10, err1: 3.6, turn: 200, head: 0.12, fov: 60, burst: 4 },
  normal: { react: 0.4, err0: 6, err1: 1.7, turn: 380, head: 0.3, fov: 70, burst: 7 },
  hard: { react: 0.22, err0: 3.2, err1: 0.7, turn: 720, head: 0.55, fov: 80, burst: 12 },
};
const D2R = Math.PI / 180;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

export function botBuy(sim, p) {
  const r = Math.random(), diff = sim.cfg.difficulty;
  const B = (id) => sim.buy(p.id, id);
  if (!p.inv[1]) {
    if (diff === 'hard' && p.money >= 5800 && r < 0.18) B('longbow');
    else if (p.money >= 3100 + 650) B(p.team === 'G' ? (r < 0.6 ? 'tempest' : 'falcon') : (r < 0.6 ? 'falcon' : 'tempest'));
    else if (p.money >= 1900) B(r < 0.65 ? 'viper' : 'breacher');
  }
  if (p.armor < 100 || !p.helmet) { if (p.money >= 1000) B('helmet'); else if (p.money >= 650 && p.armor < 100) B('kevlar'); }
  if (!p.inv[1] && p.inv[2] === 'p9' && p.money >= 700 && r < 0.6) B('hawk');
  p.slot = p.inv[1] ? 1 : 2; p.input.sl = p.slot;
}

export class BotBrain {
  constructor(sim, p) { this.sim = sim; this.p = p; this.reset(); }
  get d() { return DIFF[this.sim.cfg.difficulty] || DIFF.normal; }
  reset() {
    this.path = null; this.pi = 0; this.goal = -1; this.hold = 0; this.target = null; this.seen = 0; this.react = 0; this.err = [0, 0]; this.errT = 0;
    this.last = null; this.lastT = -99; this.strafe = 1; this.strafeT = 0; this.mode = 'move'; this.perceiveT = Math.random() * 0.1; this.stuckT = 0; this.stuckPos = null;
    this.yaw = this.p.yaw; this.pitch = 0; this.fireHold = 0; this.pause = 0; this.retreat = false; this.crouch = false; this.lookT = 0; this.lookYaw = null; this.aimPart = 'chest'; this.tap = 0;
  }
  onHit(by) { if (!this.target) { this.last = [by.x, by.z]; this.lastT = this.sim.time; this.lookYaw = Math.atan2(-(by.x - this.p.x), -(by.z - this.p.z)); } }
  hint(pos) { if (!this.target && this.sim.time - this.lastT > 2) { this.last = pos; this.lastT = this.sim.time; } }
  canSee(q) {
    const p = this.p, s = this.sim, e = s.eye(p);
    const dx = q.x - p.x, dz = q.z - p.z, dist = Math.hypot(dx, dz);
    if (dist > 80) return false;
    const a = Math.abs(angDiff(Math.atan2(-dx, -dz), p.yaw));
    if (a > this.d.fov * D2R && dist > 4 && !(q === this.target && this.seen > 0)) return false;
    const pts = [[q.x, q.y + 1.15 - 0.4 * q.cr, q.z], [q.x, q.y + eyeH(q), q.z]];
    for (const t of pts) if (s.world.los(e, t) && !s.smokeBlocks(e, t)) return true;
    return false;
  }
  setGoal(k) { this.goal = k; const from = this.sim.world.nearestNav(this.p.x, this.p.z); this.path = this.sim.world.path(from, k); this.pi = 0; }
  pickGoal() {
    const s = this.sim, w = s.world, p = this.p;
    const rnd = (arr) => arr[(Math.random() * arr.length) | 0];
    const enemies = [...s.players.values()].filter((q) => q.alive && q.team !== p.team);
    let pt;
    const late = s.cfg.mode === 'tdm' || (s.phase === 'live' && s.cfg.roundTime - s.timer > 30);
    if (late && enemies.length && Math.random() < 0.8) { const q = rnd(enemies); pt = [q.x + (Math.random() - 0.5) * 8, q.z + (Math.random() - 0.5) * 8]; }
    else if (p.team === 'R') { const site = Math.random() < 0.7 ? s.plan : (s.plan === 'A' ? 'B' : 'A'); pt = rnd(w.sites[site]); }
    else { pt = Math.random() < 0.8 ? rnd(w.sites[Math.random() < 0.5 ? 'A' : 'B']) : w.center(rnd(w.navCells)).filter((_, i) => i !== 1); }
    const k = w.nearestNav(pt[0], pt[1]); if (k >= 0) this.setGoal(k);
    this.hold = p.team === 'G' && !late ? 4 + Math.random() * 8 : 1 + Math.random() * 3;
  }
  findCover(from) {
    const s = this.sim, w = s.world, p = this.p, i0 = Math.floor(p.x / 2), j0 = Math.floor(p.z / 2);
    const fe = [from.x, from.y + 1.6, from.z]; let best = -1, bd = 1e9;
    for (let j = j0 - 6; j <= j0 + 6; j++) for (let i = i0 - 6; i <= i0 + 6; i++) {
      if (i < 0 || j < 0 || i >= w.w || j >= w.h) continue; const k = j * w.w + i; if (!w.reach[k]) continue;
      const c = w.center(k), d = (i - i0) ** 2 + (j - j0) ** 2; if (d >= bd || d < 2) continue;
      if (!w.los(fe, [c[0], c[1] + 1.3, c[2]])) { bd = d; best = k; }
    }
    return best;
  }
  update(dt) {
    const p = this.p, s = this.sim, d = this.d;
    if (!p.alive) return;
    let k = 0, sl = p.slot;
    const W = WEAPONS[p.inv[p.slot]] || WEAPONS.knife;
    if (s.phase === 'freeze' || s.phase === 'over' || s.phase === 'wait') { this.lookYaw = null; p.input = { k: 0, yaw: p.yaw + Math.sin(s.time * 0.7 + p.id.length) * 0.002, pitch: 0, sl }; return; }
    // perception
    this.perceiveT -= dt;
    if (this.perceiveT <= 0) {
      this.perceiveT = 0.1;
      let best = null, bd = 1e9;
      if (p.blindT <= 0.3) for (const q of s.players.values()) {
        if (!q.alive || q.team === p.team) continue;
        const dd = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (dd >= bd) continue;
        if (this.canSee(q)) { best = q; bd = dd; }
      }
      if (best && best !== this.target) {
        this.seen = 0; this.react = d.react * (0.75 + Math.random() * 0.6); if (this.target) this.react *= 0.5;
        const e = d.err0 * D2R; this.err = [(Math.random() - 0.5) * 2 * e, (Math.random() - 0.5) * e]; this.errT = 0;
        this.aimPart = Math.random() < d.head ? 'head' : 'chest';
        for (const m of s.players.values()) if (m.brain && m.team === p.team && m !== p && Math.hypot(m.x - p.x, m.z - p.z) < 35) m.brain.hint([best.x, best.z]);
      }
      if (!best && this.target) { this.last = [this.target.x, this.target.z]; this.lastT = s.time; }
      this.target = best;
      // hear gunfire
      if (!best && s.time - this.lastT > 3) for (const e of s.events) if (e.k === 'shot') { const q = s.players.get(e.id); if (q && q.team !== p.team && Math.hypot(q.x - p.x, q.z - p.z) < 28) { this.last = [q.x, q.z]; this.lastT = s.time; break; } }
    }
    let wantYaw = this.yaw, wantPitch = 0, moveTo = null;
    const t = this.target;
    if (t) {
      this.seen += dt; this.errT += dt;
      const decay = Math.max(0, 1 - this.errT / 1.4), ef = d.err1 / d.err0 + (1 - d.err1 / d.err0) * decay;
      const e = s.eye(p), aimY = this.aimPart === 'head' ? t.y + headY(t) : t.y + 1.15 - 0.4 * t.cr;
      const dx = t.x - e[0], dz = t.z - e[2], dist = Math.hypot(dx, dz);
      wantYaw = Math.atan2(-dx, -dz) + this.err[0] * ef - (s.cfg.difficulty === 'hard' ? p.punchY * D2R * 0.8 : 0);
      wantPitch = Math.atan2(aimY - e[1], dist) + this.err[1] * ef - p.punchP * D2R * (s.cfg.difficulty === 'easy' ? 0.3 : 0.75);
      if (!this.retreat && p.hp < 35 && Math.random() < 0.02) { const c = this.findCover(t); if (c >= 0) { this.retreat = true; this.setGoal(c); } }
      // strafing / peek rhythm
      this.strafeT -= dt; if (this.strafeT <= 0) { this.strafe = Math.random() < 0.5 ? -1 : 1; this.strafeT = 0.35 + Math.random() * 0.6; this.mode = Math.random() < 0.55 ? 'shoot' : 'strafe'; this.crouch = s.cfg.difficulty !== 'easy' && dist > 18 && Math.random() < 0.3; }
      if (this.retreat && this.path) moveTo = this.next();
      else if (this.mode === 'strafe' || W.kind === 'smg' || W.kind === 'pistol') k |= this.strafe > 0 ? K.D : K.A;
      if (W.kind === 'knife') { moveTo = [t.x, t.z]; }
      if (this.crouch && this.mode === 'shoot') k |= K.CROUCH;
      const aligned = Math.abs(angDiff(wantYaw, this.yaw)) < Math.max(0.02, 0.6 / Math.max(dist, 1)) + 0.03;
      const canShoot = this.seen > this.react && aligned && (this.mode === 'shoot' || this.retreat === false);
      if (W.kind === 'knife') { if (dist < 1.8) k |= K.FIRE; if (p.inv[1] || p.inv[2]) sl = p.inv[1] ? 1 : 2; }
      else if (canShoot && p.reloadT <= 0) {
        const a = p.ammo[p.inv[p.slot]];
        if (a && a[0] === 0) { if (a[1] > 0) k |= K.RELOAD; else sl = p.slot === 1 ? 2 : 3; }
        else if (this.pause > 0) this.pause -= dt;
        else if (W.auto) { k |= K.FIRE; this.fireHold++; const lim = dist > 25 ? 3 : d.burst; if (p.shots >= lim) { this.pause = 0.25 + Math.random() * 0.25; this.fireHold = 0; } }
        else { this.tap = !this.tap; if (this.tap) k |= K.FIRE; if (W.kind === 'sniper' && !p.scoped && dist > 8) k = (k & ~K.FIRE) | (this.tap ? K.ALT : 0); }
      }
    } else {
      this.retreat = this.retreat && !!this.path;
      if (this.last && s.time - this.lastT < 7) {
        const gk = s.world.nearestNav(this.last[0], this.last[1]);
        if (gk !== this.goal) this.setGoal(gk);
        if (!this.path || this.pi >= this.path.length) this.last = null;
      }
      if (!this.path || this.pi >= this.path.length) {
        this.retreat = false;
        if (this.hold > 0) { this.hold -= dt; this.lookT -= dt; if (this.lookT <= 0) { this.lookT = 1 + Math.random() * 2; this.lookYaw = this.yaw + (Math.random() - 0.5) * 2.5; } }
        else this.pickGoal();
      }
      if (this.path && this.pi < this.path.length) moveTo = this.next();
      const a = p.ammo[p.inv[p.slot]], WW = WEAPONS[p.inv[p.slot]];
      if (a && WW && a[0] < WW.mag * 0.4 && a[1] > 0 && p.reloadT <= 0) k |= K.RELOAD;
      if (p.slot !== 1 && p.inv[1]) sl = 1; else if (!p.inv[1] && p.slot !== 2) sl = 2;
      wantPitch = 0;
      if (this.lookYaw != null) { wantYaw = this.lookYaw; if (Math.abs(angDiff(this.lookYaw, this.yaw)) < 0.05 && moveTo) this.lookYaw = null; }
    }
    if (moveTo) {
      const dx = moveTo[0] - p.x, dz = moveTo[1] - p.z, l = Math.hypot(dx, dz);
      if (!t && this.lookYaw == null && l > 0.1) wantYaw = Math.atan2(-dx, -dz);
      if (l > 0.15) {
        const my = Math.atan2(-dx, -dz), rel = angDiff(my, this.yaw);
        const f = Math.cos(rel), sd = -Math.sin(rel);
        if (f > 0.38) k |= K.W; else if (f < -0.38) k |= K.S;
        if (sd > 0.38) k |= K.D; else if (sd < -0.38) k |= K.A;
      }
      // stuck detection
      this.stuckT += dt;
      if (this.stuckT > 1.2) { const sp = this.stuckPos; if (sp && Math.hypot(sp[0] - p.x, sp[1] - p.z) < 0.4) { k |= K.JUMP; if (this.path) { this.pi++; } if (Math.random() < 0.4) this.path = null; } this.stuckPos = [p.x, p.z]; this.stuckT = 0; }
    }
    // turn toward wanted angles at limited speed
    const maxT = d.turn * D2R * dt * (t ? 1 : 0.7);
    const dy = angDiff(wantYaw, this.yaw); this.yaw += Math.max(-maxT, Math.min(maxT, dy));
    const dp = wantPitch - this.pitch; this.pitch += Math.max(-maxT, Math.min(maxT, dp));
    p.input = { k, yaw: this.yaw, pitch: this.pitch, sl };
  }
  next() {
    const p = this.p, w = this.sim.world;
    while (this.pi < this.path.length) {
      const c = w.center(this.path[this.pi]);
      if (Math.hypot(c[0] - p.x, c[2] - p.z) < 0.7) this.pi++; else break;
    }
    if (this.pi >= this.path.length) return null;
    const c = w.center(this.path[this.pi]); return [c[0], c[2]];
  }
}
