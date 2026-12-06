import * as THREE from 'three';
// Client/host game controller: fixed-step sim (host) or prediction (client), rendering, HUD, events.
import { Sim, MODE_NAME, scoreLimitFor, TEAM_NAME } from './sim.js';
import { World } from './world.js';
import { getMap } from './maps.js';
import { move, DT, K, eyeH } from './movement.js';
import { WEAPONS, NADES } from './weapons.js';
import { ViewModel } from './render.js';
import { HUD } from './hud.js';
import { play } from './sound.js';
const D2R = Math.PI / 180;
const lerpA = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };

export class Game {
  constructor(app, o) {
    this.app = app; this.o = o; this.role = o.role; this.cfg = o.cfg; this.myId = o.myId; this.net = o.net; this.myTeam = o.myTeam;
    this.R = app.renderer; this.input = app.input; this.hud = new HUD(app.hudRoot);
    this.acc = 0; this.last = performance.now(); this.sendN = 0; this.seq = 0; this.pending = []; this.outbox = []; this.snaps = [];
    this.roster = []; this.names = new Map(); this.phase = 'wait'; this.timer = 0; this.score = [0, 0]; this.round = 0;
    this.slotReq = 0; this.slotReqT = 0; this.lastSlot = 3; this.spec = null; this.buyOpen = false; this.chatOpen = false; this.sbOpen = false;
    this.cFireCd = 0; this.cShots = 0; this.cLast = -9; this.punch = [0, 0]; this.stepT = 0; this.otherSteps = new Map(); this.prevFire = false; this.spotT = 0; this.spotted = new Set();
    this.fpsOn = app.settings.fps; this.frames = 0; this.fpsT = performance.now(); this.over = null; this.blPrev = 0; this.prevMe = null;
  }
  start() {
    const cfg = this.cfg;
    if (this.role !== 'client') {
      this.sim = new Sim(cfg);
      for (const pl of this.o.players) { const p = this.sim.addPlayer({ id: pl.id, name: pl.name, team: pl.team }); if (pl.id !== this.myId) p.remote = true; }
      this.sim.fillBots(); this.sim.start(); this.world = this.sim.world; this.roster = this.sim.roster();
    } else { this.world = new World(getMap(cfg.map)); this.roster = this.o.roster || []; }
    this.rebuildNames(); { const me0 = this.sim?.players.get(this.myId); if (me0) this.myTeam = me0.team; }
    this.R.buildWorld(this.world); this.vm = this.app.vm || (this.app.vm = new ViewModel(this.R)); this.vm.cur = null;
    this.hud.build(this.world, this.myTeam); this.hud.fps(this.fpsOn ? 0 : null);
    const inp = this.input; inp.enabled = true; inp.blocked = false;
    inp.cb = {
      spray: () => this.spray(), qc: (a, v) => this.quickChat(a, v),
      scoreboard: (on) => { this.sbOpen = on === 'toggle' ? !this.sbOpen : on; this.drawScoreboard(); },
      buy: () => this.toggleBuy(), chat: () => this.openChat(), esc: () => this.app.pause(),
      fps: () => { this.fpsOn = !this.fpsOn; this.app.settings.fps = this.fpsOn; this.app.saveSettings(); this.hud.fps(this.fpsOn ? 0 : null); },
      lastWeapon: () => this.reqSlot(this.lastSlot), nade: () => this.reqSlot(4), wheel: (d) => this.cycle(d), unlock: () => {},
    };
    // chat input
    const ci = this.hud.el.chatin;
    ci.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { const t = ci.value.trim(); ci.value = ''; if (t) this.sendChat(t); this.closeChat(); } else if (e.key === 'Escape') this.closeChat(); };
    if (this.role === 'client') { const s = this.world.spawns[this.myTeam][0]; this.pred = { x: s[0], y: 0, z: s[1], vx: 0, vy: 0, vz: 0, og: true, cr: 0, yaw: 0, sl: 0, slc: 0 }; }
    const me = this.sim?.players.get(this.myId); if (me) { inp.yaw = me.yaw; inp.pitch = 0; }
    else { const s = this.world.spawns[this.myTeam][0]; inp.yaw = Math.atan2(-(this.world.W / 2 - s[0]), -(this.world.D / 2 - s[1])); inp.pitch = 0; }
    this.pumpI = setInterval(() => { try { this.pump(); } catch (err) { this.pumpErrs = (this.pumpErrs || 0) + 1; if (this.pumpErrs < 4) console.warn('sim error (recovered)', err); } }, 5);
    const loop = () => { if (this.stopped) return; this.raf = requestAnimationFrame(loop); try { this.frame(); } catch (err) { this.frameErrs = (this.frameErrs || 0) + 1; if (this.frameErrs < 4) console.warn('frame error (recovered)', err); } }; this.raf = requestAnimationFrame(loop);
    if (this.role !== 'client') this.onEvent({ k: 'round', n: 1, ph: 'freeze' });
  }
  stop() { this.stopped = true; clearInterval(this.pumpI); cancelAnimationFrame(this.raf); this.input.enabled = false; this.input.unlockPointer(); this.hud.root.innerHTML = ''; }
  rebuildNames() { this.names.clear(); for (const r of this.roster) this.names.set(r[0], { id: r[0], name: r[1], team: r[2], bot: r[3] }); }
  // ---------- fixed step ----------
  pump() {
    const now = performance.now();
    if (this.app.paused && this.role === 'solo') { this.last = now; return; } this.acc += Math.min(250, now - this.last); this.last = now;
    let n = 0; while (this.acc >= DT * 1000 && n++ < 15) { this.acc -= DT * 1000; this.fixed(); }
  }
  mv() { // my state view
    if (this.sim) { const p = this.sim.players.get(this.myId); return p ? this.sim.meView(p) : null; }
    return this.me || null;
  }
  reqSlot(s) {
    const m = this.mv(); if (!m) return;
    if (s === 4 && m.sl === 4) { const order = ['he', 'flash', 'smoke'], i = order.indexOf(m.ns); for (let k = 1; k <= 3; k++) { const n = order[(i + k) % 3]; if (m.nd[n] > 0) { this.nadeReq = n; this.nadeReqT = performance.now(); break; } } return; }
    if (s === 4 && !(m.nd.he + m.nd.flash + m.nd.smoke)) return; if (s < 4 && !m.inv[s - 1]) return;
    this.slotReq = s; this.slotReqT = performance.now();
  }
  cycle(d) { const m = this.mv(); if (!m) return; const av = [1, 2, 3, 4].filter((s) => s === 4 ? m.nd.he + m.nd.flash + m.nd.smoke > 0 : !!m.inv[s - 1]); const i = av.indexOf(m.sl); this.reqSlot(av[(i + d + av.length) % av.length]); }
  makeInput() {
    const inp = this.input; if (this.input.slotReq) { this.reqSlot(this.input.slotReq); this.input.slotReq = 0; }
    const now = performance.now();
    const sl = this.slotReq && now - this.slotReqT < 400 ? this.slotReq : 0;
    const ns = this.nadeReq && now - this.nadeReqT < 400 ? this.nadeReq : undefined;
    let k = inp.bits(); if (this.buyOpen || this.chatOpen) k &= (K.W | K.S | K.A | K.D | K.CROUCH | K.WALK);
    if (this.spec && (k & K.FIRE) && !this.prevSpecFire) this.nextSpec(); this.prevSpecFire = !!(k & K.FIRE);
    return { k, yaw: inp.yaw, pitch: inp.pitch, sl, ns };
  }
  fixed() {
    const inp = this.makeInput();
    if (this.sim) {
      const me = this.sim.players.get(this.myId);
      if (me) { me.input = inp; this.prevMe = [me.x, me.y, me.z, me.cr]; }
      for (const q of this.sim.players.values()) { q._px = q.x; q._py = q.y; q._pz = q.z; }
      this.sim.tick();
      const evs = this.sim.events.splice(0);
      for (const e of evs) this.onEvent(e);
      this.phase = this.sim.phase; this.timer = this.sim.timer; this.score = [this.sim.score.R, this.sim.score.G]; this.round = this.sim.round;
      this.sendN++;
      if (this.sendN % 30 === 0) { this.roster = this.sim.roster(); this.rebuildNames(); if (this.sbOpen) this.drawScoreboard(); }
      if (this.net) {
        (this.evBuf ||= []).push(...evs.filter((e) => e.k !== 'bounce' || Math.random() < 0.5));
        if (this.sendN % 3 === 0) { const ev = this.evBuf; this.evBuf = []; for (const id of this.net.conns.keys()) { const s = this.sim.snapshot(id); s.ev = ev; this.net.send(id, s); } }
        if (this.sendN % 30 === 0) this.net.broadcast({ t: 'r', r: this.roster });
      }
    } else {
      inp.seq = ++this.seq; this.pending.push(inp); if (this.pending.length > 120) this.pending.shift();
      const m = this.me;
      if (m && m.al && this.pred) { move(this.world, this.pred, inp, DT, this.speedMul(m), this.frozen()); this.pred.yaw = inp.yaw; }
      this.outbox.push([inp.seq, inp.k, +inp.yaw.toFixed(4), +inp.pitch.toFixed(4), inp.sl, inp.ns || 0]);
      if (this.seq % 2 === 0) { this.net.send('host', { t: 'i', c: this.outbox }); this.outbox = []; }
      if (this.seq % 60 === 0) this.net.send('host', { t: 'ping', ts: performance.now() });
      this.predictFire(inp, m);
    }
  }
  frozen() { return this.phase === 'freeze' || this.phase === 'over' || this.phase === 'wait'; }
  speedMul(m) { const W = m.sl === 4 ? null : WEAPONS[m.inv[m.sl - 1]] || WEAPONS.knife; return (W ? W.speed : 1) * (m.sc ? 0.55 : 1); }
  // client-side predicted muzzle/viewmodel effects (server decides hits)
  predictFire(inp, m) {
    if (this.cFireCd > 0) this.cFireCd -= DT;
    const t = performance.now() / 1000;
    if (t - this.cLast > 0.1) { const d = Math.exp(-DT * 9); this.punch[0] *= d; this.punch[1] *= d; }
    const fire = !!(inp.k & K.FIRE), edge = fire && !this.prevFire; this.prevFire = fire;
    if (!m || !m.al || this.frozen() || m.sl === 4 || m.rl > 0 || inp.sl) return;
    const wid = m.inv[m.sl - 1] || 'knife', W = WEAPONS[wid];
    if (t - this.cLast > (W.rate || 0.1) + 0.28) this.cShots = 0;
    if (this.cFireCd > 0 || !(W.auto ? fire : edge)) return;
    if (W.kind === 'knife') { this.cFireCd = W.rate; this.vm.knife(); play('knife', 0.6); return; }
    const a = m.am[wid]; if (!a || a[0] - (this.cFired || 0) <= 0) return;
    this.cFired = (this.cFired || 0) + 1; this.cFireCd = W.rate; this.cLast = t;
    const pat = W.pattern[Math.min(this.cShots, W.pattern.length - 1)]; this.cShots++;
    this.punch[0] = Math.min(12, this.punch[0] + pat[1] * 0.55); this.punch[1] += pat[0] * 0.55;
    this.vm.fire(W.kind); play(W.sound, 0.85); this.kickAdd(W.kind);
    const e = this.eyePos(); this.shotFx(true, e, inp.yaw, inp.pitch, W); const yaw = inp.yaw + this.punch[1] * D2R, pitch = inp.pitch + this.punch[0] * D2R;
    const d = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    const h = this.world.ray(e[0], e[1], e[2], d[0], d[1], d[2], 150), L = h ? h.t : 150;
    this.R.tracer(this.vmMuzzle(this.muzzleWorld(e, inp.yaw, inp.pitch)), [e[0] + d[0] * L, e[1] + d[1] * L, e[2] + d[2] * L]);
  }
  // muzzle light, drifting smoke and an ejected shell for every shot
  shotFx(me, e, yaw, pitch, W) {
    const R = this.R, k = W.kind; if (k === 'knife') return;
    if (me) {
      const r = [Math.cos(yaw), 0, -Math.sin(yaw)], f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)], mz = this.vmMuzzle(this.muzzleWorld(e, yaw, pitch));
      R.muzzleLight(mz, k === 'sniper' || k === 'shotgun' ? 1.4 : 1);
      if (Math.random() < 0.7) R.puff([mz[0] + f[0] * 0.1, mz[1] + 0.02, mz[2] + f[2] * 0.1], 0xb8b8b8, 0.16, 0.7, 0.25);
      if (k !== 'sniper' || true) { const p0 = [e[0] + r[0] * 0.2 + f[0] * 0.3, e[1] - 0.14 + f[1] * 0.3, e[2] + r[2] * 0.2 + f[2] * 0.3]; R.eject(p0, [r[0] * (1.6 + Math.random()) + f[0] * -0.2, 1.7 + Math.random() * 0.8, r[2] * (1.6 + Math.random()) + f[2] * -0.2], k === 'shotgun'); }
    } else {
      R.muzzleLight([e[0], e[1] - 0.2, e[2]], 0.8);
      const a = Math.random() * 6.28; R.eject([e[0], e[1] - 0.25, e[2]], [Math.cos(a) * 1.5, 1.6, Math.sin(a) * 1.5], k === 'shotgun');
    }
  }
  kickAdd(kind) { const C = this.cf || (this.cf = { bob: 0, land: 0, roll: 0, dip: 0, sp: 0, og: true, vy: 0, fovk: 0 }); C.kick = Math.min(0.06, (C.kick || 0) + (kind === 'sniper' ? 0.04 : kind === 'shotgun' ? 0.03 : kind === 'pistol' ? 0.012 : 0.007)); C.shake = Math.min(1, (C.shake || 0) + (kind === 'sniper' || kind === 'shotgun' ? 0.8 : 0.25)); }
  eyePos() {
    if (this.sim) { const p = this.sim.players.get(this.myId); if (!p) return [0, 0, 0]; return [p.x, p.y + eyeH(p), p.z]; }
    const p = this.pred; return [p.x, p.y + eyeH(p), p.z];
  }
  // world point that lines up on screen with the viewmodel's barrel tip (vm and world cameras have different FOVs)
  vmMuzzle(fallback) {
    const ndc = this.vm?.muzzleNDC?.(this._mz ||= new THREE.Vector3()); if (!ndc || !Number.isFinite(ndc.x) || !this.vm.root.visible) return fallback;
    const cam = this.R.cam; cam.updateMatrixWorld(); const p = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(cam), o = cam.position;
    const d = p.sub(o).normalize().multiplyScalar(0.9); return [o.x + d.x, o.y + d.y, o.z + d.z];
  }
  muzzleWorld(e, yaw, pitch) { const r = [Math.cos(yaw), 0, -Math.sin(yaw)], f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]; return [e[0] + r[0] * 0.18 + f[0] * 0.6, e[1] - 0.16 + f[1] * 0.6, e[2] + r[2] * 0.18 + f[2] * 0.6]; }
  // ---------- networking (client side) ----------
  onSnap(s) {
    this.snaps.push({ t: performance.now(), s }); if (this.snaps.length > 40) this.snaps.shift();
    this.phase = s.ph; this.timer = s.tm; this.score = s.sc; this.round = s.rd;
    if (s.me) {
      const prevAmmo = this.me && this.me.am; this.me = s.me; this.cFired = 0;
      const m = s.me;
      if (!this.pred || !m.al) this.pred = { x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, og: m.og, cr: m.cr, yaw: 0, sl: m.sd || 0, slc: m.slc || 0 };
      else {
        const p = this.pred; Object.assign(p, { x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, og: m.og, cr: m.cr, sl: m.sd || 0, slc: m.slc || 0 });
        this.pending = this.pending.filter((i) => i.seq > m.ack);
        const sm = this.speedMul(m), fr = this.frozen();
        for (const i of this.pending) move(this.world, p, i, DT, sm, fr);
      }
      if (this.myTeam !== m.team) { this.myTeam = m.team; }
    }
    if (s.ev) for (const e of s.ev) this.onEvent(e);
  }
  onNet(m) {
    if (m.t === 's') this.onSnap(m);
    else if (m.t === 'r') { this.roster = m.r; this.rebuildNames(); if (this.sbOpen) this.drawScoreboard(); }
    else if (m.t === 'pong') this.rtt = performance.now() - m.ts;
    else if (m.t === 'chat') { this.hud.chatLine(m.from, m.team, m.text); play('chat', 0.6); }
    else if (m.t === 'spray') this.applySpray(m);
  }
  // host: messages from a remote player
  onRemote(id, m) {
    const p = this.sim.players.get(id); if (!p) return;
    if (m.t === 'i') { for (const c of m.c) { p.q.push({ seq: c[0], k: c[1], yaw: c[2], pitch: c[3], sl: c[4], ns: c[5] || undefined }); } if (p.q.length > 30) p.q.splice(0, p.q.length - 30); }
    else if (m.t === 'buy') this.sim.buy(id, m.item);
    else if (m.t === 'ping') { this.net.send(id, { t: 'pong', ts: m.ts }); p.rtt = m.rtt || p.rtt; }
    else if (m.t === 'rtt') p.rtt = m.v;
    else if (m.t === 'spray') { this.applySpray(m); this.net.broadcast(m); }
  }
  // ---------- events ----------
  att(x, z) { const e = this.camPos || this.eyePos(); const d = Math.hypot(x - e[0], z - e[2]); return Math.max(0, 1 / (1 + d * 0.09) - 0.04); }
  who(id) { return this.names.get(id) || { id, name: id, team: '?' }; }
  onEvent(e) {
    const me = e.id === this.myId, host = !!this.sim;
    switch (e.k) {
      case 'shot': {
        const W = WEAPONS[e.w]; (this.shotCount ||= {})[e.id] = (this.shotCount[e.id] || 0) + 1;
        if (me) { if (host) { this.vm.fire(W.kind); play(W.sound, 0.85); this.kickAdd(W.kind); this.shotFx(true, this.eyePos(), this.input.yaw, this.input.pitch, W); } }
        else { this.R.muzzle(e.id); play(W.sound, this.att(e.o[0], e.o[2])); this.shotFx(false, e.o, 0, 0, W); }
        e.e.forEach((end, i) => {
          if ((!me || host) && i < 3) this.R.tracer(me ? this.vmMuzzle(this.muzzleWorld(this.eyePos(), this.input.yaw, this.input.pitch)) : this.R.botMuzzle(e.id, [e.o[0], e.o[1] - 0.2, e.o[2]]), end, me ? 0xffe08a : 0xffd070);
          if (end[3]) { this.R.decal(end, end[3]); if (i < 3) { this.R.puff(end, 0xb0a898, 0.25, 0.35, 0.4); this.R.impact(end, end[3]); } }
          if (end[4]) this.R.puff(end, 0xaa1010, 0.35, 0.35, -0.3);
        });
        break; }
      case 'hit':
        if (e.by === this.myId) { this.hud.hit(e.hs, false); play(e.hs ? 'head' : 'hit', 0.9); }
        if (e.to === this.myId) { const c = this.eyePos(); this.hud.damage(Math.atan2(-(e.fx - c[0]), -(e.fz - c[2]))); play('hurt', 0.7); }
        break;
      case 'kill': {
        const by = this.who(e.by), to = this.who(e.to); this.hud.feed(e.by ? by : null, to, e.w, e.hs, this.myId);
        (this.killLog ||= []).push({ by: by.name, to: to.name, w: e.w, hs: e.hs });
        this.R.ragdoll(e.to, e.ax ?? e.x, e.az ?? e.z, e.hs);
        if (e.by === this.myId && e.to !== this.myId) { this.announceKill(e);
          play('kill', 0.9); this.hud.hit(e.hs, true); const rw = WEAPONS[e.w]?.reward ?? 300; this.hud.toast(`+ $${rw}  ·  ${e.hs ? 'Headshot kill' : 'Kill'}`); }
        if (e.to === this.myId) { this.hud.banner('You died', e.by && e.by !== e.to ? `Killed by ${by.name} (${WEAPONS[e.w]?.name || e.w})` : '', 2500); this.diedAt = performance.now(); this.spec = null; }
        break; }
      case 'bomb': this.bombEvent(e); break;
      case 'tag': { if (e.by === this.myId) { play('tag', 0.9); this.hud.announce(e.ok ? 'KILL CONFIRMED' : 'TAG DENIED', e.ok ? 'sm' : 'pt'); } else play('tag', this.att(e.x, e.z) * 0.5); break; }
      case 'flag': this.hud.announce(e.team ? `${TEAM_NAME[e.team].toUpperCase()} CAPTURED ${e.n}` : `${e.n} NEUTRALIZED`, e.team === this.myTeam ? 'sm' : 'pt'); play('point', 0.8); break;
      case 'zone': this.hud.announce(`HARDPOINT MOVED · ${e.n}`, 'pt'); play('point', 0.8); break;
      case 'knife': if (me && host) this.vm.knife(); if (!me || host) play(e.hit ? 'knifehit' : 'knife', me ? 0.7 : this.att(...this.posOf(e.id))); break;
      case 'reload': play('reload', me ? 0.8 : this.att(...this.posOf(e.id)) * 0.5); if (me) { this.cShots = 0; } break;
      case 'throw': play('throw', me ? 0.7 : this.att(...this.posOf(e.id))); break;
      case 'bounce': play('bounce', this.att(e.x, e.z) * 0.6); break;
      case 'boom': this.R.explosion([e.x, e.y + 0.3, e.z], e.t); play(e.t, this.att(e.x, e.z)); break;
      case 'dry': if (me) play('dry'); break;
      case 'buy': if (me) { play('buy', 0.8); if (this.buyOpen) this.renderBuy(); } break;
      case 'spawn': if (me) { this.vm.cur = null; this.spec = null; this.cShots = 0; this.punch = [0, 0]; if (this.role === 'client') this.pending = []; } break;
      case 'round': this.hud.banner(`Round ${e.n}`, this.cfg.mode !== 'elim' ? MODE_NAME[this.cfg.mode] : 'Buy phase · press B to open the shop', 2600); play('round', 0.8); break;
      case 'phase': if (e.ph === 'live') { this.hud.banner('GO!', this.cfg.mode === 'elim' ? 'Eliminate the enemy team' : ({ ffa: 'Every player for themselves', kc: 'Collect tags to confirm kills', hp: 'Hold the hill', dom: 'Capture and hold flags', tdm: 'Team Deathmatch' })[this.cfg.mode], 1100); play('go', 0.7); if (this.buyOpen && this.cfg.mode !== 'tdm') {} } break;
      case 'roundEnd': this.hud.banner(`${TEAM_NAME[e.win]} win the round`, ({ elim: 'Enemy team eliminated', time: 'Time ran out', bomb: 'The bomb exploded', defuse: 'The bomb was defused' })[e.reason] || '', 3500); play(e.win === this.myTeam ? 'win' : 'lose', 0.8); break;
      case 'over': this.over = e; setTimeout(() => this.app.matchEnd(this, e), 1600); this.hud.banner(e.win ? `${TEAM_NAME[e.win]} win the match!` : 'Draw!', `${e.sc.R} – ${e.sc.G}`, 3000); play(e.win === this.myTeam ? 'win' : 'lose'); break;
      case 'left': this.hud.feedText(`${e.name} left the game`); break;
    }
  }
  posOf(id) { const p = this.renderList?.find((q) => q.id === id); return p ? [p.x, p.z] : [9999, 9999]; }
  // ---------- UI helpers ----------
  toggleBuy() { if (this.chatOpen) return; this.buyOpen = !this.buyOpen; if (this.buyOpen) { this.input.unlockPointer(); this.input.blocked = true; this.renderBuy(); } else this.closeBuy(); }
  closeBuy() { this.buyOpen = false; this.hud.buyMenu(false); this.input.blocked = false; this.input.lock(); }
  renderBuy() { const m = this.mv(); if (!m) return; this.hud.buyMenu(true, m, (id) => this.buy(id), () => this.closeBuy(), this.cfg.mode); }
  buy(id) { if (this.sim) { if (!this.sim.buy(this.myId, id)) play('deny'); this.renderBuy(); } else { this.net.send('host', { t: 'buy', item: id }); setTimeout(() => this.buyOpen && this.renderBuy(), 160); } }
  openChat() { if (this.buyOpen) return; this.chatOpen = true; this.input.blocked = true; this.hud.el.chat.classList.add('open'); setTimeout(() => this.hud.el.chatin.focus(), 0); }
  closeChat() { this.chatOpen = false; this.input.blocked = false; this.hud.el.chat.classList.remove('open'); this.hud.el.chatin.blur(); }
  sendChat(text) {
    const nm = this.who(this.myId).name;
    if (this.net && this.role === 'client') this.net.send('host', { t: 'chat', text });
    else { this.hud.chatLine(nm, this.myTeam, text); play('chat', 0.6); this.net?.broadcast({ t: 'chat', from: nm, team: this.myTeam, text }); }
  }
  drawScoreboard() { this.hud.scoreboard(this.sbOpen, this.roster, this.renderList || [], this.myId, `<div class="sbhead">${this.world.map.name} · ${MODE_NAME[this.cfg.mode] || 'Elimination'} · <span class="R">${this.score[0]}</span> : <span class="G">${this.score[1]}</span></div>`); }
  bombEvent(e) {
    const H = this.hud, mine = this.myTeam, nm = e.id ? this.who(e.id).name : '';
    if (e.a === 'plant') { H.announce(`BOMB PLANTED · SITE ${e.site}`, mine === 'R' ? 'sm' : 'big'); play('go', 0.8); }
    else if (e.a === 'defused') { H.announce('BOMB DEFUSED', mine === 'G' ? 'sm' : 'pt'); play('win', 0.6); }
    else if (e.a === 'explode') { H.announce('BOMB EXPLODED', 'big'); }
    else if (e.a === 'pickup') { H.feedText(`${nm} picked up the bomb`); if (e.id === this.myId) H.toast('You have the bomb · hold E on a site to plant'); }
    else if (e.a === 'drop') H.feedText('The bomb was dropped');
    else if (e.a === 'planting' && e.id === this.myId) play('click', 0.6);
    else if (e.a === 'beep') play('beep', this.att(e.x, e.z) * 1.2);
  }
  bombHint(m, alive) {
    const B = this.obj?.B; if (!B || !alive || this.phase !== 'live') return '';
    const [st, , , , site, t, carrier, pp, dp] = B;
    if (st === 'planted') { if (this.myTeam === 'G') return dp > 0 ? `Defusing… ${Math.round(dp * 100)}%` : `Bomb planted at ${site}: stand next to it and hold E to defuse (${Math.ceil(t)}s)`; return `Defend the bomb at ${site} · ${Math.ceil(t)}s`; }
    if (this.myTeam === 'R') { if (carrier === this.myId) return pp > 0 ? `Planting… ${Math.round(pp * 100)}%` : st === 'carried' ? 'You have the bomb: stand on a bomb site and hold E to plant' : ''; if (st === 'dropped') return 'The bomb is on the ground: pick it up'; }
    return '';
  }
  announceKill(e) {
    const mk = e.mk | 0, sp = e.sp | 0, H = this.hud;
    const names = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'MULTI KILL', 5: 'RAMPAGE' };
    if (mk >= 2) { H.announce(names[Math.min(mk, 5)] + (mk > 5 ? ' ×' + mk : ''), mk >= 4 ? 'big' : ''); play('streak', 0.9); }
    else if (sp === 5) { H.announce('KILLING SPREE', ''); play('streak', 0.8); } else if (sp === 10) { H.announce('UNSTOPPABLE', 'big'); play('streak', 0.9); } else if (sp === 15) { H.announce('GODLIKE', 'big'); play('streak', 0.9); }
  }
  quickChat(a, v) {
    const L = ['Nice shot!', 'Follow me', 'Enemy spotted!', 'Need help!']; this.qcLabels = ['Nice shot', 'Follow me', 'Enemy spotted', 'Need help'];
    if (a === 'open') { this.hud.quick(true, this.qcLabels, -1); return; }
    if (a === 'move') { this.hud.quick(true, this.qcLabels, v); return; }
    this.hud.quick(false);
    if ((a === 'release' || a === 'pick') && v >= 0) { this.sendChat('⚑ ' + L[v]); play('chat', 0.6); }
  }
  spray() {
    if (!this.mv()?.al) return; const e = this.eyePos(), yaw = this.input.yaw, pitch = this.input.pitch;
    const d = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)], h = this.world.ray(e[0], e[1], e[2], d[0], d[1], d[2], 4.5);
    if (!h) return; const now = performance.now(); if (now - (this.sprayT || 0) < 700) return; this.sprayT = now;
    const m = { t: 'spray', p: [+(e[0] + d[0] * h.t).toFixed(2), +(e[1] + d[1] * h.t).toFixed(2), +(e[2] + d[2] * h.t).toFixed(2)], n: h.n, d: ((this.spraySel = ((this.spraySel ?? -1) + 1) % 6)) };
    this.applySpray(m, true);
    if (this.role === 'client') this.net.send('host', m); else this.net?.broadcast(m);
  }
  applySpray(m, mine) { this.R.spray(m.p, m.n, m.d); play('spray', mine ? 0.5 : 0.25); }
  rdText() {
    const mode = this.cfg.mode; if (mode === 'elim') { const B = this.obj?.B; return B && B[0] === 'planted' ? `Round ${this.round} · BOMB PLANTED ${B[4]} · ${Math.ceil(B[5])}s` : null; } const lim = scoreLimitFor(this.cfg), o = this.obj;
    let s = `${MODE_NAME[mode]} · first to ${lim}`;
    if (mode === 'hp' && o && o.O?.[o.hi]) s += ` · Hill ${o.O[o.hi][8]} moves in ${o.ht}s`;
    return s;
  }
  nextSpec() {
    const mates = (this.renderList || []).filter((p) => p.alive && p.id !== this.myId && (p.team === this.myTeam || !(this.renderList || []).some((q) => q.alive && q.team === this.myTeam && q.id !== this.myId)));
    if (!mates.length) { this.spec = null; return; } const i = mates.findIndex((p) => p.id === this.spec); this.spec = mates[(i + 1) % mates.length].id;
  }
  // ---------- render frame ----------
  players() {
    if (this.sim) { const a = Math.min(1, this.acc / (DT * 1000)); // render other players between the last two fixed steps (smooth at any frame rate)
      const L = (p, k, pk) => (p[pk] == null || Math.abs(p.x - p._px) + Math.abs(p.z - p._pz) > 1.5 ? p[k] : p[pk] + (p[k] - p[pk]) * a);
      return [...this.sim.players.values()].map((p) => ({ id: p.id, name: p.name, team: p.team, x: L(p, 'x', '_px'), y: L(p, 'y', '_py'), z: L(p, 'z', '_pz'), yaw: p.yaw, pitch: p.pitch, cr: p.cr, alive: p.alive, hp: p.hp, rl: p.reloadT > 0, w: p.slot === 4 ? 'nade_' + p.nadeSel : p.inv[p.slot] })); }
    // client: interpolate 100 ms in the past
    const S = this.snaps; if (!S.length) return [];
    const rt = performance.now() - 105; let a = S[0], b = S[0];
    for (let i = S.length - 1; i >= 0; i--) if (S[i].t <= rt) { a = S[i]; b = S[i + 1] || S[i]; break; }
    const t = b === a ? 0 : Math.min(1, (rt - a.t) / (b.t - a.t));
    const am = new Map(a.s.P.map((p) => [p[0], p]));
    return b.s.P.map((q) => {
      const p = am.get(q[0]) || q, n = this.who(q[0]);
      return { id: q[0], name: n.name, team: n.team, x: p[1] + (q[1] - p[1]) * t, y: p[2] + (q[2] - p[2]) * t, z: p[3] + (q[3] - p[3]) * t, yaw: lerpA(p[4], q[4], t), pitch: p[5] + (q[5] - p[5]) * t, cr: q[9], alive: !!(q[6] & 1), hp: q[7], rl: !!(q[6] & 16), w: q[8] };
    });
  }
  frame() {
    const now = performance.now(), dt = Math.min(0.1, (now - (this.lastF || now)) / 1000); this.lastF = now;
    const list = this.players(); this.renderList = list;
    const m = this.mv(); const inp = this.input;
    // my position
    let eye, alive = m && m.al, myp = null;
    if (this.sim) { const p = this.sim.players.get(this.myId); myp = p; if (p) { const a = Math.min(1, this.acc / (DT * 1000)), pv = this.prevMe || [p.x, p.y, p.z, p.cr]; const cr = pv[3] + (p.cr - pv[3]) * a; eye = [pv[0] + (p.x - pv[0]) * a, pv[1] + (p.y - pv[1]) * a + eyeH({ cr }), pv[2] + (p.z - pv[2]) * a]; } }
    else if (this.pred) { const p = this.pred; eye = [p.x, p.y + eyeH(p), p.z]; const me = list.find((q) => q.id === this.myId); if (me) { me.x = p.x; me.y = p.y; me.z = p.z; me.cr = p.cr; me.yaw = inp.yaw; } }
    // camera
    let yaw = inp.yaw, pitch = inp.pitch, specName = '';
    if (!alive) {
      if (this.spec && !list.find((p) => p.id === this.spec && p.alive)) this.spec = null;
      if (!this.spec && (!this.diedAt || now - this.diedAt > 2000)) this.nextSpec();
      const sp = list.find((p) => p.id === this.spec);
      if (sp) { eye = [sp.x, sp.y + eyeH(sp), sp.z]; yaw = sp.yaw; pitch = sp.pitch; specName = `Spectating ${sp.name} · click for next`; }
      else if (eye) { /* stay at death spot looking around */ }
      else eye = [this.world.W / 2, 30, this.world.D / 2];
    }
    if (!eye) eye = [this.world.W / 2, 30, this.world.D / 2];
    const punch = this.sim ? (myp ? [myp.punchP, myp.punchY] : [0, 0]) : this.punch;
    const scoped = alive && m && m.sc;
    // movement feel: smooth bob, slide tilt/dip, landing kick
    const C = this.cf || (this.cf = { bob: 0, land: 0, roll: 0, dip: 0, sp: 0, og: true, vy: 0, fovk: 0 });
    { const pp = this.sim ? myp : this.pred, sp2 = pp ? Math.hypot(pp.vx, pp.vz) : 0, og2 = pp ? pp.og : true, sl = pp && pp.sl > 0 ? 1 : 0;
      C.sp += (sp2 - C.sp) * Math.min(1, dt * 8);
      if (og2 && !C.og && C.vy < -3) { C.land = Math.min(0.09, -C.vy * 0.007); this.vm.sw = Math.max(this.vm.sw, 0.25); play('step', 0.5); }
      if (sl && !C.wasSl) play('slide', 0.6); C.wasSl = sl;
      C.og = og2; C.vy = pp ? pp.vy : 0;
      C.land += (0 - C.land) * Math.min(1, dt * 9); C.kick = (C.kick || 0) * Math.exp(-dt * 12); C.shake = (C.shake || 0) * Math.exp(-dt * 14);
      if (og2 && alive) C.bob += dt * C.sp * 1.55;
      const bobAmp = og2 && alive && !sl ? Math.min(1, C.sp / 5) : 0;
      C.dip += ((sl ? 0.2 : 0) - C.dip) * Math.min(1, dt * 14);
      const rollT = sl ? 0.07 : (pp && alive ? -(app_strafe(this.input)) * 0.012 * Math.min(1, C.sp / 5) : 0);
      C.roll += (rollT - C.roll) * Math.min(1, dt * 10);
      C.fovk += ((alive ? Math.max(0, C.sp - 5) * 0.9 + (sl ? 4 : 0) : 0) - C.fovk) * Math.min(1, dt * 6);
      eye = [eye[0], eye[1] - C.land - C.dip + Math.sin(C.bob * 2) * 0.016 * bobAmp, eye[2]];
      this.camRoll = C.roll + Math.cos(C.bob) * 0.0045 * bobAmp; }
    this.R.cam.position.set(eye[0], eye[1], eye[2]);
    this.R.cam.rotation.set(pitch + (alive ? punch[0] * 0.5 * D2R : 0) + C.land * 0.6 + (alive ? (C.kick || 0) : 0), yaw + (alive ? punch[1] * 0.5 * D2R + (Math.random() - 0.5) * (C.shake || 0) * 0.006 : 0), this.camRoll || 0, 'YXZ');
    const fov = (scoped ? WEAPONS.longbow.scope : this.app.settings.fov * (1 - 0.22 * (this.vm?.ads || 0))) + (scoped ? 0 : C.fovk);
    if (Math.abs(this.R.cam.fov - fov) > 0.01) { this.R.cam.fov = fov; this.R.cam.updateProjectionMatrix(); }
    inp.zoom = scoped ? 0.3 : 1 - 0.2 * (this.vm?.ads || 0); // slower mouse while aiming down sights
    this.camPos = eye;
    // models
    const showList = list.map((p) => (p.id === this.spec ? { ...p, id: '__spec_hidden' + p.id } : p));
    this.R.syncPlayers(list, alive ? this.myId : this.spec || this.myId, dt, this.myTeam);
    if (this.spec) { const mm = this.R.models.get(this.spec); if (mm) mm.g.visible = false; }
    // objectives (zones / tags)
    const mode = this.cfg.mode; this.obj = this.sim ? this.sim.objView() : this.snaps[this.snaps.length - 1]?.s || null; this.R.syncBomb(this.obj?.B, now / 1000);
    if (mode === 'hp' || mode === 'dom' || mode === 'kc') { this.R.syncObjectives(this.obj?.O, this.obj?.T, mode, this.obj?.hi, this.myTeam, now / 1000); }
    // nades / smokes
    if (this.sim) { this.R.syncNades(this.sim.nades.map((n) => [n.id, n.type, n.x, n.y, n.z])); this.R.syncSmokes(this.sim.smokes.map((s) => [s.x, s.y, s.z, s.t])); }
    else { const s = this.snaps[this.snaps.length - 1]?.s; if (s) { this.R.syncNades(s.N); this.R.syncSmokes(s.S); } }
    // footsteps
    const mySp = this.sim ? (myp ? Math.hypot(myp.vx, myp.vz) : 0) : this.pred ? Math.hypot(this.pred.vx, this.pred.vz) : 0;
    const myOg = this.sim ? myp?.og : this.pred?.og;
    if (alive && myOg && mySp > 3.2) { this.stepT -= dt; if (this.stepT <= 0) { this.stepT = 0.36; play('step', 0.35); } }
    for (const p of list) {
      if (!p.alive || p.id === this.myId) continue; const st = this.otherSteps.get(p.id) || { x: p.x, z: p.z, t: 0 };
      const sp = Math.hypot(p.x - st.x, p.z - st.z) / Math.max(dt, 1e-3); st.x = p.x; st.z = p.z; st.t -= dt;
      if (sp > 3.4 && st.t <= 0) { st.t = 0.37; play('step', this.att(p.x, p.z) * 0.8); } this.otherSteps.set(p.id, st);
    }
    // spotting enemies for the minimap
    if (now - this.spotT > 120 && eye) { this.spotT = now; this.spotted.clear(); for (const p of list) if (p.alive && p.team !== this.myTeam && this.world.los(eye, [p.x, p.y + 1.3, p.z])) this.spotted.add(p.id); }
    for (const p of list) p.spotted = this.spotted.has(p.id);
    // viewmodel
    if (m) { const wid = m.sl === 4 ? 'nade_' + m.ns : m.inv[m.sl - 1] || 'knife'; this.vm.set(wid, this.myTeam); if (m.sl !== this.curSlot) { if (this.curSlot) this.lastSlot = this.curSlot; this.curSlot = m.sl; if (this.slotReq === m.sl) this.slotReq = 0; } }
    this.vm.root.visible = !!alive;
    this.vm.update(dt, mySp, m && m.rl > 0, scoped, alive && !!(this.input.mouse & 2)); this.vm.root.rotation.z = (this.cf?.roll || 0) * 2.5; this.vm.root.position.y = -(this.cf?.dip || 0) * 0.35;
    // flash blindness ring
    if (m && m.bl > 1.4 && this.blPrev <= 1.4) play('ring', 0.8); this.blPrev = m ? m.bl : 0;
    // HUD
    let spread = 0.01;
    if (m && alive) { const W = m.sl === 4 ? null : WEAPONS[m.inv[m.sl - 1]] || WEAPONS.knife; if (W && W.spread) { spread = (W.kind === 'sniper' && m.sc) ? W.scopedSpread : W.spread; spread += Math.min(1, mySp / 5) * W.moveSpread; if (!myOg) spread += 0.12; if ((this.sim ? myp.cr : this.pred.cr) > 0.5) spread *= 0.75; const sh = this.sim ? myp.shots : this.cShots; if (W.auto) spread += Math.min(sh, 12) * 0.0018; } }
    let hint = '';
    if (m && m.buy && !this.buyOpen && alive) hint = 'Press B to open the shop';
    if (m && !alive && this.cfg.mode !== 'elim' && m.rs > 0) hint = `Respawning in ${Math.ceil(m.rs)}…`;
    else if (m && !alive && this.cfg.mode === 'elim' && this.phase === 'live') hint = 'Waiting for the next round';
    if (m && m.pr && alive) hint = 'Spawn protection';
    if (!this.input.locked && !this.buyOpen && !this.chatOpen && !this.app.paused && !this.over && !matchMedia('(pointer: coarse)').matches) hint = 'Click to aim with the mouse';
    { const bh = this.bombHint(m, alive); if (bh && !hint) hint = bh; }
    this.hud.update({ score: this.score, timer: this.timer, phase: this.phase, round: this.round, mode: this.cfg.mode, toWin: this.cfg.toWin, killLimit: this.cfg.killLimit, players: list, me: m, spread, yaw, myId: this.myId, myTeam: this.myTeam, cam: eye, spec: specName, hint, rl: m && m.rl > 0, obj: this.obj, rdText: this.rdText() });
    if (this.buyOpen && m && !m.buy && this._buyWas) this.renderBuy(); this._buyWas = m?.buy;
    this.R.updateFx(dt); this.R.render(dt);
    this.frames++; if (now - this.fpsT > 500) { this.fps = Math.round(this.frames * 1000 / (now - this.fpsT)); this.frames = 0; this.fpsT = now; if (this.fpsOn) this.hud.fps(this.fps); }
  }
}

function app_strafe(inp) { const k = inp.keys; return (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0); }
