// Host-authoritative game simulation (no DOM). Runs on the host for solo and online play.
import { World, CELL } from './world.js';
import { getMap } from './maps.js';
import { move, DT, K, eyeH, bodyH, RADIUS, HEAD_R, HEAD_Y } from './movement.js';
import { WEAPONS, NADES, GEAR, ECON, HEAD_MUL, LEG_MUL } from './weapons.js';
import { BotBrain, botBuy } from './bots.js';

const BOT_NAMES = ['Viper', 'Echo', 'Nomad', 'Rook', 'Blaze', 'Ghost', 'Talon', 'Raven', 'Onyx', 'Jinx', 'Kilo', 'Mako', 'Rift', 'Sable', 'Tank', 'Zephyr', 'Bolt', 'Cipher', 'Dune', 'Flint'];
export const TEAM_NAME = { R: 'Raiders', G: 'Guardians' };
const D2R = Math.PI / 180;
const r2 = (v) => Math.round(v * 100) / 100;

export const MODE_NAME = { elim: 'Elimination rounds', tdm: 'Team Deathmatch', ffa: 'Free For All', kc: 'Kill Confirmed', hp: 'Hardpoint', dom: 'Domination' };
export const scoreLimitFor = (c) => c.scoreLimit || ({ tdm: c.killLimit, ffa: Math.min(c.killLimit || 25, 25), kc: 30, hp: 200, dom: 150 })[c.mode] || c.killLimit;
export const BOT_SPEED = 0.82; // bots move a little slower than a running player (5 m/s looked like sprinting on realistic models)
export class Sim {
  constructor(cfg) {
    this.cfg = Object.assign({ map: 'dune', mode: 'elim', toWin: 8, killLimit: 40, timeLimit: 480, difficulty: 'normal', teamSize: 5, buyTime: 15, roundTime: 115 }, cfg);
    this.resp = this.cfg.mode !== 'elim'; this.ffa = this.cfg.mode === 'ffa'; this.cfg.scoreLimit = scoreLimitFor(this.cfg);
    this.zones = []; this.bomb = null; this.tags = []; this.tagId = 1; this.hpIdx = 0; this.hpT = 0; this.streakEv = [];
    this.map = getMap(this.cfg.map); this.world = new World(this.map);
    this.players = new Map(); this.events = []; this.nades = []; this.smokes = [];
    this.tickN = 0; this.time = 0; this.score = { R: 0, G: 0 }; this.round = 0; this.phase = 'wait'; this.timer = 0;
    this.lossStreak = { R: 0, G: 0 }; this.nadeId = 1; this.botN = 0; this.frozenBots = false; this.plan = 'A';
  }
  ev(e) { this.events.push(e); }
  addPlayer({ id, name, team, bot = false }) {
    if (this.ffa) team = bot ? 'R' : 'G';
    const p = { id, name: (name || 'Player').slice(0, 16), team, bot, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, og: true, cr: 0,
      alive: false, hp: 100, armor: 0, helmet: false, money: this.resp ? ECON.tdmStart : ECON.start, inv: { 1: null, 2: 'p9', 3: 'knife' }, ammo: {}, nades: { he: 0, flash: 0, smoke: 0 },
      slot: 2, prevSlot: 3, nadeSel: 'he', fireCd: 0, reloadT: 0, switchT: 0, shots: 0, lastShot: -9, punchP: 0, punchY: 0, scoped: false, blindT: 0, protectT: 0, respawnT: 0, buyT: 0,
      kills: 0, deaths: 0, hs: 0, dmg: 0, prevK: 0, input: { k: 0, yaw: 0, pitch: 0, sl: 2 }, q: [], ack: 0, rtt: 0, hist: [], lastHit: null };
    this.giveAmmo(p, 'p9');
    if (bot) p.brain = new BotBrain(this, p);
    this.players.set(id, p);
    if (this.phase === 'live' && this.resp) p.respawnT = 1;
    return p;
  }
  removePlayer(id) { const p = this.players.get(id); if (!p) return; this.players.delete(id); this.ev({ k: 'left', id, name: p.name }); }
  fillBots() { // keep each team at teamSize using bots
    if (this.ffa) { const total = this.cfg.ffaSize || 8, hum = [...this.players.values()].filter((p) => !p.bot).length; let bots = [...this.players.values()].filter((p) => p.bot); while (bots.length < total - hum) { const nm = BOT_NAMES[this.botN++ % BOT_NAMES.length]; bots.push(this.addPlayer({ id: 'b' + this.botN, name: 'BOT ' + nm, team: 'R', bot: true })); } while (bots.length > total - hum && bots.length) this.players.delete(bots.pop().id); return; }
    for (const t of ['R', 'G']) {
      const list = [...this.players.values()].filter((p) => p.team === t);
      let n = list.length;
      while (n < this.cfg.teamSize) { const nm = BOT_NAMES[this.botN++ % BOT_NAMES.length]; this.addPlayer({ id: 'b' + this.botN, name: 'BOT ' + nm, team: t, bot: true }); n++; }
      if (n > this.cfg.teamSize) { const bots = list.filter((p) => p.bot); while (n > this.cfg.teamSize && bots.length) { this.players.delete(bots.pop().id); n--; } }
    }
  }
  giveAmmo(p, wid) { const w = WEAPONS[wid]; if (w && w.mag) p.ammo[wid] = [w.mag, w.reserve]; }
  start() { this.round = 0; this.score = { R: 0, G: 0 }; for (const p of this.players.values()) { p.kills = p.deaths = p.hs = p.dmg = 0; } if (this.resp) this.startTDM(); else this.startRound(); this.initObjectives(); }
  foe(a, b) { return this.ffa ? a.id !== b.id : a.team !== b.team; }
  spawnPoints(team) { return this.ffa ? [...this.world.spawns.R, ...this.world.spawns.G] : this.world.spawns[team]; }
  spawn(p, pt) {
    p.x = pt[0] + (Math.random() - 0.5) * 0.4; p.z = pt[1] + (Math.random() - 0.5) * 0.4; p.y = 0; p.vx = p.vy = p.vz = 0; p.og = true; p.cr = 0;
    // face toward map centre
    const cx = this.world.W / 2, cz = this.world.D / 2; p.yaw = Math.atan2(-(cx - p.x), -(cz - p.z)); p.pitch = 0;
    p.input.yaw = p.yaw; p.input.pitch = 0;
    p.alive = true; p.hp = 100; p.blindT = 0; p.scoped = false; p.reloadT = 0; p.switchT = 0; p.shots = 0; p.punchP = p.punchY = 0;
    p.slot = p.inv[1] ? 1 : 2; p.input.sl = p.slot; p.lastHit = null; p.hist.length = 0;
    if (p.brain) p.brain.reset();
    this.ev({ k: 'spawn', id: p.id });
  }
  resetLoadout(p) { p.inv = { 1: null, 2: 'p9', 3: 'knife' }; p.ammo = {}; this.giveAmmo(p, 'p9'); p.nades = { he: 0, flash: 0, smoke: 0 }; p.armor = 0; p.helmet = false; }
  startRound() {
    this.round++; this.phase = 'freeze'; this.timer = this.cfg.buyTime; this.nades = []; this.smokes = []; this.plan = Math.random() < 0.5 ? 'A' : 'B';
    for (const t of ['R', 'G']) {
      const pts = [...this.spawnPoints(t)].sort(() => Math.random() - 0.5);
      let i = 0;
      for (const p of this.players.values()) {
        if (p.team !== t) continue;
        if (this.round === 1) { p.money = ECON.start; this.resetLoadout(p); }
        else if (!p.alive) this.resetLoadout(p);
        else for (const wid of [p.inv[1], p.inv[2]]) if (wid) { const w = WEAPONS[wid]; const a = p.ammo[wid]; if (a) { a[1] = Math.min(w.reserve, a[1] + (w.mag - a[0])); a[0] = w.mag; a[1] = w.reserve; } }
        this.spawn(p, pts[(i++ * 3) % pts.length]);
        if (p.bot) botBuy(this, p);
      }
    }
    // bomb: a random Raider carries it
    this.bomb = null;
    if (this.cfg.mode === 'elim' && this.cfg.bomb !== false) { const rs = [...this.players.values()].filter((q) => q.team === 'R' && q.alive); if (rs.length) { const c = rs[(Math.random() * rs.length) | 0]; this.bomb = { st: 'carried', carrier: c.id, x: c.x, y: c.y, z: c.z, site: '', t: 0, plp: 0, dfp: 0 }; } }
    this.ev({ k: 'round', n: this.round, ph: 'freeze' });
  }
  siteAt(p) { const w = this.world, i = Math.floor(p.x / CELL), j = Math.floor(p.z / CELL); if (i < 0 || j < 0 || i >= w.w || j >= w.h) return ''; const v = w.site[j * w.w + i]; return v === 1 ? 'A' : v === 2 ? 'B' : ''; }
  bombTick(dt) {
    const b = this.bomb; if (!b || b.st === 'done') return; const P = [...this.players.values()];
    const still = (p) => Math.hypot(p.vx, p.vz) < 1.6 && p.og;
    if (b.st === 'carried') { const c = this.players.get(b.carrier); if (!c || !c.alive) { b.st = 'dropped'; b.plp = 0; if (c) { b.x = c.x; b.y = c.y; b.z = c.z; } this.ev({ k: 'bomb', a: 'drop' }); } else { b.x = c.x; b.y = c.y; b.z = c.z; } }
    if (b.st === 'dropped') { for (const p of P) if (p.alive && p.team === 'R' && Math.hypot(p.x - b.x, p.z - b.z) < 1.3) { b.st = 'carried'; b.carrier = p.id; this.ev({ k: 'bomb', a: 'pickup', id: p.id }); break; } }
    if (b.st === 'carried') {
      const c = this.players.get(b.carrier), site = c && this.siteAt(c);
      if (c && site && (c.input.k & K.USE) && still(c) && this.phase === 'live') { if (b.plp === 0) this.ev({ k: 'bomb', a: 'planting', id: c.id }); b.plp += dt; if (b.plp >= 3.2) { b.st = 'planted'; b.site = site; b.t = 40; b.x = c.x; b.z = c.z; b.y = c.y; b.plp = 0; this.ev({ k: 'bomb', a: 'plant', site, id: c.id }); } } else b.plp = 0;
    } else if (b.st === 'planted') {
      b.t -= dt; b.beep = (b.beep || 0) - dt; if (b.beep <= 0) { b.beep = Math.max(0.12, b.t / 30); this.ev({ k: 'bomb', a: 'beep', x: r2(b.x), z: r2(b.z) }); }
      const df = P.find((p) => p.alive && p.team === 'G' && (p.input.k & K.USE) && still(p) && Math.hypot(p.x - b.x, p.z - b.z) < 1.9);
      if (df) { if (b.dfp === 0) this.ev({ k: 'bomb', a: 'defusing', id: df.id }); b.dfp += dt; if (b.dfp >= 5) { b.st = 'done'; this.ev({ k: 'bomb', a: 'defused', id: df.id }); df.money = Math.min(ECON.max, df.money + 300); this.endRound('G', 'defuse'); return; } } else b.dfp = 0;
      if (b.t <= 0) { b.st = 'done'; this.ev({ k: 'boom', t: 'he', x: r2(b.x), y: r2(b.y + 0.3), z: r2(b.z) }); this.ev({ k: 'bomb', a: 'explode' }); for (const q of P) { if (!q.alive) continue; const d = Math.hypot(q.x - b.x, q.z - b.z); if (d < 14) this.damage(q, null, 140 * (1 - d / 14), false, 'he', 0.4); } this.endRound('R', 'bomb'); }
    }
  }
  startTDM() {
    this.phase = 'freeze'; this.timer = this.ffa ? 1.5 : 5; this.round = 1;
    for (const p of this.players.values()) { p.money = ECON.tdmStart; this.resetLoadout(p); this.respawnTDM(p); }
  }
  respawnTDM(p) {
    const pts = this.spawnPoints(p.team); let best = pts[0], bd = -1;
    for (let n = 0; n < 6; n++) { const pt = pts[(Math.random() * pts.length) | 0]; let md = 1e9; for (const q of this.players.values()) if (q.alive && this.foe(q, p)) md = Math.min(md, (q.x - pt[0]) ** 2 + (q.z - pt[1]) ** 2); if (md > bd) { bd = md; best = pt; } }
    this.spawn(p, best); p.protectT = 2.5; p.buyT = 12; p.respawnT = 0;
    if (p.bot) botBuy(this, p);
  }
  canBuy(p) { if (!p.alive) return false; if (this.resp) return p.buyT > 0 && this.phase !== 'over'; return this.phase === 'freeze' || (this.phase === 'live' && this.cfg.roundTime - this.timer < 20); }
  buy(id, item) {
    const p = this.players.get(id); if (!p || !this.canBuy(p)) return false;
    const w = WEAPONS[item], n = NADES[item], g = GEAR[item];
    let price;
    if (w && w.price) { if (p.inv[w.slot] === item) return false; price = w.price; if (p.money < price) return false; p.inv[w.slot] = item; this.giveAmmo(p, item); p.prevSlot = p.slot; p.slot = w.slot; p.switchT = 0.6; p.reloadT = 0; p.scoped = false; }
    else if (n) { if (p.nades[item] >= n.max) return false; price = n.price; if (p.money < price) return false; p.nades[item]++; }
    else if (item === 'kevlar') { if (p.armor >= 100) return false; price = g.price; if (p.money < price) return false; p.armor = 100; }
    else if (item === 'helmet') { if (p.armor >= 100 && p.helmet) return false; price = p.armor >= 100 ? 350 : g.price; if (p.money < price) return false; p.armor = 100; p.helmet = true; }
    else return false;
    p.money -= price; this.ev({ k: 'buy', id, item }); return true;
  }
  curW(p) { if (p.slot === 4) return null; return WEAPONS[p.inv[p.slot]] || WEAPONS.knife; }
  hasSlot(p, s) { return s === 4 ? (p.nades.he + p.nades.flash + p.nades.smoke) > 0 : !!p.inv[s]; }
  // ---------- main tick ----------
  tick() {
    this.tickN++; this.time += DT;
    const mode = this.cfg.mode;
    if (this.phase !== 'wait' && this.phase !== 'over') this.timer -= DT;
    for (const p of this.players.values()) {
      if (p.bot && !this.frozenBots) p.brain.update(DT);
      if (p.bot && this.frozenBots) p.input = { k: 0, yaw: p.yaw, pitch: p.pitch, sl: p.slot };
      if (p.remote) {
        if (p.q.length > 10) p.q.splice(0, p.q.length - 10);
        let n = p.q.length > 3 ? 2 : p.q.length > 0 ? 1 : 0;
        if (n === 0) this.stepPlayer(p, { ...p.input, k: p.input.k & ~(K.JUMP | K.RELOAD) }, DT);
        while (n-- > 0) { const inp = p.q.shift(); p.input = inp; p.ack = inp.seq; this.stepPlayer(p, inp, DT); }
      } else this.stepPlayer(p, p.input, DT);
      if (p.blindT > 0) p.blindT -= DT; if (p.protectT > 0) p.protectT -= DT; if (p.buyT > 0) p.buyT -= DT;
      if (this.resp && !p.alive && p.respawnT > 0 && this.phase !== 'over') { p.respawnT -= DT; if (p.respawnT <= 0) this.respawnTDM(p); }
      p.hist.push([this.tickN, p.x, p.y, p.z, p.cr, p.alive]); if (p.hist.length > 30) p.hist.shift();
    }
    // keep players from overlapping each other
    const al = [...this.players.values()].filter((p) => p.alive);
    for (let i = 0; i < al.length; i++) for (let j = i + 1; j < al.length; j++) {
      const a = al[i], b = al[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = RADIUS * 2;
      if (d < min && d > 1e-4 && Math.abs(a.y - b.y) < 1.6) { const push = (min - d) / 2, nx = dx / d, nz = dz / d; [a.x, a.z] = this.world.collide(a.x - nx * push, a.z - nz * push, a.y, RADIUS); [b.x, b.z] = this.world.collide(b.x + nx * push, b.z + nz * push, b.y, RADIUS); }
    }
    this.updateNades();
    // phase logic
    if (this.phase === 'freeze' && this.timer <= 0) { this.phase = 'live'; this.timer = this.resp ? this.cfg.timeLimit : this.cfg.roundTime; this.ev({ k: 'phase', ph: 'live' }); }
    else if (this.phase === 'live') {
      if (this.resp) {
        this.modeTick(DT);
        const lim = this.cfg.scoreLimit;
        if (this.phase === 'live' && (this.score.R >= lim || this.score.G >= lim || this.timer <= 0)) this.endMatch(this.score.R === this.score.G ? null : this.score.R > this.score.G ? 'R' : 'G');
      } else {
        const alive = { R: 0, G: 0 }, tot = { R: 0, G: 0 };
        for (const p of this.players.values()) { tot[p.team]++; if (p.alive) alive[p.team]++; }
        this.bombTick(DT); const bp = this.bomb && this.bomb.st === 'planted';
        if (this.phase !== 'live') { /* round already ended by the bomb */ }
        else if (bp) { if (tot.G && alive.G === 0) this.endRound('R', 'elim'); }
        else if (tot.R && tot.G && (alive.R === 0 || alive.G === 0)) this.endRound(alive.R === 0 ? 'G' : 'R', 'elim');
        else if (this.timer <= 0) this.endRound(this.bomb ? 'G' : alive.R > alive.G ? 'R' : 'G', 'time');
      }
    } else if (this.phase === 'post' && this.timer <= 0) {
      if (this.score.R >= this.cfg.toWin || this.score.G >= this.cfg.toWin) this.endMatch(this.score.R > this.score.G ? 'R' : 'G'); else this.startRound();
    }
  }
  endRound(win, reason) {
    this.phase = 'post'; this.timer = 5; this.score[win]++;
    const lose = win === 'R' ? 'G' : 'R';
    this.lossStreak[win] = 0;
    const lossCash = Math.min(ECON.lossMax, ECON.loss + ECON.lossStep * this.lossStreak[lose]); this.lossStreak[lose]++;
    for (const p of this.players.values()) p.money = Math.min(ECON.max, p.money + (p.team === win ? ECON.win : lossCash));
    this.ev({ k: 'roundEnd', win, reason, sc: { ...this.score } });
  }
  endMatch(win) { this.phase = 'over'; this.timer = 0; this.winner = win; this.ev({ k: 'over', win, sc: { ...this.score } }); }
  stepPlayer(p, inp, dt) {
    if (!p.alive) return;
    p.yaw = inp.yaw; p.pitch = Math.max(-1.5, Math.min(1.5, inp.pitch));
    const frozen = this.phase === 'freeze' || this.phase === 'over' || this.phase === 'wait';
    const w = this.curW(p);
    const sm = (w ? w.speed : 1) * (p.scoped ? 0.55 : 1) * (p.bot ? BOT_SPEED : 1);
    move(this.world, p, inp, dt, sm, frozen);
    // weapon timers
    if (p.fireCd > 0) p.fireCd -= dt; if (p.switchT > 0) p.switchT -= dt;
    if (this.time - p.lastShot > 0.1) { const d = Math.exp(-dt * 9); p.punchP *= d; p.punchY *= d; }
    if (this.time - p.lastShot > (w ? w.rate || 0.1 : 0.1) + 0.28) p.shots = 0;
    if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) { const wid = p.inv[p.slot], a = p.ammo[wid], ww = WEAPONS[wid]; if (a) { const take = Math.min(ww.mag - a[0], a[1]); a[0] += take; a[1] -= take; } p.reloadT = 0; } }
    // slot switch
    const sl = inp.sl | 0;
    if (sl && sl !== p.slot && this.hasSlot(p, sl)) {
      if (sl === 4 && p.slot === 4) { /* cycle handled by nadeSel */ }
      p.prevSlot = p.slot; p.slot = sl; p.switchT = sl === 3 ? 0.3 : 0.55; p.reloadT = 0; p.scoped = false; p.shots = 0;
    }
    if (inp.ns && p.nades[inp.ns] > 0) p.nadeSel = inp.ns;
    if (p.slot === 4 && p.nades[p.nadeSel] <= 0) p.nadeSel = ['he', 'flash', 'smoke'].find((n) => p.nades[n] > 0) || 'he';
    const fire = !!(inp.k & K.FIRE), alt = !!(inp.k & K.ALT);
    const fireEdge = fire && !(p.prevK & K.FIRE), altEdge = alt && !(p.prevK & K.ALT);
    p.prevK = inp.k;
    if (frozen || p.switchT > 0) return;
    if (p.slot === 4) { if (fireEdge && p.fireCd <= 0) this.throwNade(p); return; }
    const wid = p.inv[p.slot] || 'knife', W = WEAPONS[wid];
    if ((inp.k & K.RELOAD) && W.mag && p.reloadT <= 0) { const a = p.ammo[wid]; if (a && a[0] < W.mag && a[1] > 0) { p.reloadT = W.reload; p.scoped = false; this.ev({ k: 'reload', id: p.id, w: wid }); } }
    if (W.kind === 'sniper' && altEdge && p.reloadT <= 0) p.scoped = !p.scoped;
    p.ads = alt && W.kind !== 'sniper' && W.kind !== 'knife' && p.reloadT <= 0; // aim down sights: tighter spread
    if (W.kind === 'knife') { if ((fire || alt) && p.fireCd <= 0) this.knife(p, alt && !fire); return; }
    if (p.reloadT > 0) return;
    const a = p.ammo[wid];
    if ((W.auto ? fire : fireEdge) && p.fireCd <= 0) {
      if (!a || a[0] <= 0) { if (a && a[1] > 0) { p.reloadT = W.reload; this.ev({ k: 'reload', id: p.id, w: wid }); } else if (fireEdge) this.ev({ k: 'dry', id: p.id }); return; }
      a[0]--; p.fireCd = W.rate; this.shoot(p, W);
      if (W.kind === 'sniper') p.scoped = false;
    }
  }
  spreadOf(p, W) {
    const sp = Math.hypot(p.vx, p.vz);
    let s = (W.kind === 'sniper' && p.scoped) ? W.scopedSpread : W.spread;
    s += Math.min(1, sp / 5) * W.moveSpread; if (!p.og) s += 0.12; if (p.cr > 0.5) s *= 0.75; if (p.ads) s *= 0.7;
    if (W.auto) s += Math.min(p.shots, 12) * 0.0018;
    return s;
  }
  eye(p) { return [p.x, p.y + eyeH(p), p.z]; }
  shoot(p, W) {
    p.protectT = 0; p.lastShot = this.time;
    const pat = W.pattern[Math.min(p.shots, W.pattern.length - 1)]; p.shots++;
    const yaw = p.yaw + (p.punchY * 1.0) * D2R, pitch = p.pitch + p.punchP * D2R;
    p.punchP += pat[1] * 0.55; p.punchY += pat[0] * 0.55; if (p.punchP > 12) p.punchP = 12;
    const spread = this.spreadOf(p, W), o = this.eye(p);
    const n = W.pellets || 1, dmgMap = new Map(), ends = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
      const yy = yaw + Math.cos(a) * r, pp = pitch + Math.sin(a) * r;
      const d = [-Math.sin(yy) * Math.cos(pp), Math.sin(pp), -Math.cos(yy) * Math.cos(pp)];
      const h = this.traceShot(p, o, d, 150);
      if (h.p) { const e = dmgMap.get(h.p.id) || { p: h.p, dmg: 0, part: h.part, t: h.t }; let dm = W.dmg * Math.pow(W.falloff, h.t / 10) * (h.part === 'head' ? HEAD_MUL : h.part === 'leg' ? LEG_MUL : 1); e.dmg += dm; if (h.part === 'head') e.part = 'head'; dmgMap.set(h.p.id, e); }
      ends.push([r2(h.x), r2(h.y), r2(h.z), h.n ? h.n : 0, h.p ? 1 : 0]);
    }
    this.ev({ k: 'shot', id: p.id, w: W.id, o: o.map(r2), e: ends });
    for (const e of dmgMap.values()) this.damage(e.p, p, e.dmg, e.part === 'head', W.id, W.pen);
  }
  // trace with simple lag compensation for remote shooters
  traceShot(p, o, d, maxT) {
    const wh = this.world.ray(o[0], o[1], o[2], d[0], d[1], d[2], maxT);
    let best = wh ? wh.t : maxT, hit = null, part = null;
    const rewind = p.remote ? Math.min(14, Math.round((p.rtt / 2000 + 0.1) * 60)) : 0;
    for (const q of this.players.values()) {
      if (q === p || !this.foe(q, p)) continue;
      let st = q.alive ? [q.x, q.y, q.z, q.cr] : null;
      if (rewind && q.hist.length) { const hh = q.hist[Math.max(0, q.hist.length - 1 - rewind)]; st = hh[5] ? [hh[1], hh[2], hh[3], hh[4]] : null; }
      if (!st || !q.alive) continue;
      const r = hitPlayer(o, d, st, best); if (r && r.t < best) { best = r.t; hit = q; part = r.part; }
    }
    const x = o[0] + d[0] * best, y = o[1] + d[1] * best, z = o[2] + d[2] * best;
    return { t: best, p: hit, part, x, y, z, n: !hit && wh && best === wh.t ? wh.n : null };
  }
  knife(p, stab) {
    const W = WEAPONS.knife; p.fireCd = stab ? 1.0 : W.rate; p.protectT = 0;
    const o = this.eye(p), d = [-Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch)];
    let hit = null, best = W.range;
    for (const q of this.players.values()) { if (q === p || !this.foe(q, p) || !q.alive) continue; const r = hitPlayer(o, d, [q.x, q.y, q.z, q.cr], best, 0.25); if (r) { best = r.t; hit = q; } }
    this.ev({ k: 'knife', id: p.id, hit: hit ? 1 : 0 });
    if (hit) { // backstab bonus
      const fwd = [-Math.sin(hit.yaw), -Math.cos(hit.yaw)], to = [hit.x - p.x, hit.z - p.z], back = fwd[0] * to[0] + fwd[1] * to[1] > 0;
      this.damage(hit, p, (stab ? W.dmg2 : W.dmg) * (back ? 2.5 : 1), false, 'knife', 0.85);
    }
  }
  damage(t, by, dmg, hs, wid, pen = 0.7, part) {
    if (!t.alive || t.protectT > 0 || this.phase === 'over') return;
    if (t.armor > 0 && (!hs || t.helmet)) { const red = dmg * pen; const lost = (dmg - red) * 0.5; t.armor = Math.max(0, t.armor - lost); dmg = red; if (t.armor <= 0) t.helmet = false; }
    dmg = Math.max(1, Math.round(dmg)); const real = Math.min(dmg, t.hp);
    t.hp -= dmg; if (by) by.dmg += real;
    t.lastHit = { by: by?.id, x: by?.x ?? t.x, z: by?.z ?? t.z, t: this.time };
    this.ev({ k: 'hit', by: by?.id, to: t.id, d: real, hs: hs ? 1 : 0, fx: r2(by?.x ?? t.x), fz: r2(by?.z ?? t.z) });
    if (t.brain && by) t.brain.onHit(by);
    if (t.hp <= 0) this.kill(t, by, wid, hs);
  }
  kill(t, by, wid, hs) {
    t.hp = 0; t.alive = false; t.deaths++; t.scoped = false;
    const enemyKill = by && this.foe(by, t), mode = this.cfg.mode;
    let streak = 0;
    if (enemyKill) {
      by.kills++; if (hs) by.hs++;
      const rw = WEAPONS[wid]?.reward ?? 300; by.money = Math.min(ECON.max, by.money + rw);
      if (mode === 'tdm') this.score[by.team]++;
      // killstreak announcer (multi-kill within 4 s, and spree counter)
      by.spree = (by.spree || 0) + 1; by.mk = (this.time - (by.lastKillT ?? -9) < 4 ? (by.mk || 1) + 1 : 1); by.lastKillT = this.time;
      streak = by.mk >= 2 ? by.mk : 0;
      if (mode === 'ffa') { const top = { R: 0, G: 0 }; for (const q of this.players.values()) top[q.team] = Math.max(top[q.team], q.kills); this.score.R = top.R; this.score.G = top.G; }
    }
    t.spree = 0; t.mk = 0;
    if (this.resp) t.respawnT = this.ffa ? 2 : 3;
    if (mode === 'kc') this.tags.push({ id: this.tagId++, x: t.x, y: t.y, z: t.z, team: t.team, killer: by && enemyKill ? by.team : (t.team === 'R' ? 'G' : 'R'), t: 30, victim: t.id });
    t.ragVel = [(t.vx || 0) * 0.5, 0, (t.vz || 0) * 0.5];
    this.ev({ k: 'kill', by: by?.id, to: t.id, w: wid, hs: hs ? 1 : 0, x: r2(t.x), y: r2(t.y), z: r2(t.z), mk: streak, sp: enemyKill ? by.spree : 0, ax: r2(by?.x ?? t.x), az: r2(by?.z ?? t.z) });
  }
  // ---------- objectives / modes ----------
  initObjectives() {
    const w = this.world, mode = this.cfg.mode; this.zones = []; if (mode !== 'hp' && mode !== 'dom') return;
    const cell = (k) => w.center(k); const nav = w.navCells;
    const cen = (arr) => { let x = 0, z = 0; arr.forEach((q) => { x += q[0]; z += q[1]; }); return [x / arr.length, z / arr.length]; };
    const near = (pt) => { const k = w.nearestNav(pt[0], pt[1]); const c = k >= 0 ? cell(k) : pt; return [c[0], c[2] ?? c[1]]; };
    const pts = [];
    if (w.sites.A.length) pts.push(near(cen(w.sites.A))); if (w.sites.B.length) pts.push(near(cen(w.sites.B)));
    pts.push(near([w.W / 2, w.D / 2]));
    if (mode === 'hp') { // extra rotation points: lane midpoints between spawns and centre
      const r0 = cen(w.spawns.R), g0 = cen(w.spawns.G); pts.push(near([(r0[0] * 0.3 + g0[0] * 0.7 + w.W / 2 * 0) , (r0[1] * 0.3 + g0[1] * 0.7)])); pts.push(near([(r0[0] * 0.7 + g0[0] * 0.3), (r0[1] * 0.7 + g0[1] * 0.3)]));
    }
    // dedupe points that are too close
    const out = []; for (const p of pts) if (out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 7)) out.push(p);
    const names = ['A', 'B', 'C', 'D', 'E'];
    const take = mode === 'dom' ? out.slice(0, 3) : out;
    this.zones = take.map((p, i) => ({ x: p[0], z: p[1], y: w.ground(p[0], p[1], 5), r: mode === 'hp' ? 5.5 : 4.5, v: 0, owner: null, n: names[i], R: 0, G: 0 }));
    this.hpIdx = (Math.random() * this.zones.length) | 0; this.hpT = 40; this.acc = { R: 0, G: 0 };
  }
  modeTick(dt) {
    const mode = this.cfg.mode;
    if (mode === 'kc') {
      for (let i = this.tags.length - 1; i >= 0; i--) {
        const g = this.tags[i]; g.t -= dt; let done = false;
        if (g.t <= 0) { this.tags.splice(i, 1); continue; }
        for (const p of this.players.values()) {
          if (!p.alive || Math.hypot(p.x - g.x, p.z - g.z) > 1.3 || Math.abs(p.y - g.y) > 2) continue;
          if (p.team === g.killer) { this.score[g.killer]++; p.tagsC = (p.tagsC || 0) + 1; this.ev({ k: 'tag', ok: 1, by: p.id, team: g.killer, x: r2(g.x), z: r2(g.z) }); done = true; }
          else if (p.team === g.team) { this.ev({ k: 'tag', ok: 0, by: p.id, team: p.team, x: r2(g.x), z: r2(g.z) }); done = true; }
          if (done) break;
        }
        if (done) this.tags.splice(i, 1);
      }
    } else if (mode === 'hp' || mode === 'dom') {
      for (const z of this.zones) { z.R = z.G = 0; }
      for (const p of this.players.values()) { if (!p.alive) continue; for (const z of this.zones) if (Math.hypot(p.x - z.x, p.z - z.z) < z.r && Math.abs(p.y - z.y) < 3) z[p.team]++; }
      if (mode === 'hp') {
        this.hpT -= dt; if (this.hpT <= 0) { this.hpIdx = (this.hpIdx + 1) % this.zones.length; this.hpT = 40; this.ev({ k: 'zone', i: this.hpIdx, n: this.zones[this.hpIdx].n }); }
        const z = this.zones[this.hpIdx]; z.owner = z.R && !z.G ? 'R' : z.G && !z.R ? 'G' : null; z.contested = !!(z.R && z.G);
        if (z.owner) { this.acc[z.owner] += dt; while (this.acc[z.owner] >= 1) { this.acc[z.owner] -= 1; this.score[z.owner]++; } }
      } else {
        for (const z of this.zones) {
          const d = Math.max(-2, Math.min(2, z.R - z.G)); if (d) z.v = Math.max(-1, Math.min(1, z.v + d * dt * 0.28)); else if (!z.R && !z.G && z.owner === null) z.v *= 0.995;
          const no = z.v >= 1 ? 'R' : z.v <= -1 ? 'G' : z.owner;
          if (no !== z.owner) { z.owner = no; this.ev({ k: 'flag', n: z.n, team: no }); }
          if (z.owner) { this.acc[z.owner] += dt * 0.5; while (this.acc[z.owner] >= 1) { this.acc[z.owner] -= 1; this.score[z.owner]++; } }
        }
      }
    }
  }
  // ---------- grenades ----------
  throwNade(p) {
    const type = p.nadeSel; if (p.nades[type] <= 0) return;
    p.nades[type]--; p.fireCd = 0.8; p.protectT = 0;
    const o = this.eye(p), cp = Math.cos(p.pitch), sp = 15;
    const d = [-Math.sin(p.yaw) * cp, Math.sin(p.pitch) + 0.12, -Math.cos(p.yaw) * cp];
    this.nades.push({ id: this.nadeId++, type, x: o[0] + d[0] * 0.5, y: o[1] - 0.1, z: o[2] + d[2] * 0.5, vx: d[0] * sp + p.vx, vy: d[1] * sp + p.vy * 0.5, vz: d[2] * sp + p.vz, t: NADES[type].fuse, owner: p.id, rest: 0 });
    this.ev({ k: 'throw', id: p.id, t: type });
    if (p.nades.he + p.nades.flash + p.nades.smoke === 0) { p.slot = p.prevSlot && p.prevSlot !== 4 && this.hasSlot(p, p.prevSlot) ? p.prevSlot : (p.inv[1] ? 1 : 2); p.switchT = 0.4; }
  }
  updateNades() {
    const w = this.world;
    for (const n of this.nades) {
      for (let s = 0; s < 2; s++) {
        const dt = DT / 2; n.vy -= 13 * dt;
        let nx = n.x + n.vx * dt, ny = n.y + n.vy * dt, nz = n.z + n.vz * dt;
        const solid = (x, z, y) => { const k = w.idx(x, z); if (k < 0) return true; const b = w.box(k); if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) return false; return w.surf(k, x, z) > y; };
        if (solid(nx, n.z, ny)) { n.vx *= -0.45; nx = n.x; this.ev({ k: 'bounce', x: r2(n.x), z: r2(n.z) }); }
        if (solid(nx, nz, ny)) { n.vz *= -0.45; nz = n.z; }
        const g = w.ground(nx, nz, n.y + 0.2, 0.05);
        if (ny < g + 0.06) { ny = g + 0.06; if (n.vy < -1.5) this.ev({ k: 'bounce', x: r2(nx), z: r2(nz) }); n.vy = Math.abs(n.vy) > 1.5 ? -n.vy * 0.35 : 0; n.vx *= 0.75; n.vz *= 0.75; }
        n.x = nx; n.y = ny; n.z = nz;
      }
      n.t -= DT;
      if (n.t <= 0) this.explode(n);
    }
    this.nades = this.nades.filter((n) => n.t > 0);
    for (const s of this.smokes) s.t -= DT; this.smokes = this.smokes.filter((s) => s.t > 0);
  }
  explode(n) {
    const owner = this.players.get(n.owner), o = [n.x, n.y + 0.2, n.z];
    this.ev({ k: 'boom', t: n.type, x: r2(n.x), y: r2(n.y), z: r2(n.z) });
    if (n.type === 'smoke') { this.smokes.push({ x: n.x, y: n.y, z: n.z, t: 16, r: 4.3 }); return; }
    for (const q of this.players.values()) {
      if (!q.alive) continue;
      if (n.type === 'he') {
        const c = [q.x, q.y + 1.0, q.z], d = Math.hypot(c[0] - o[0], c[1] - o[1], c[2] - o[2]);
        if (d < 8 && this.world.los(o, c) && (!owner || this.foe(q, owner) || q === owner)) this.damage(q, owner, 98 * Math.pow(1 - d / 8, 1.2), false, 'he', 0.55);
      } else if (n.type === 'flash') {
        const e = this.eye(q), d = Math.hypot(e[0] - o[0], e[1] - o[1], e[2] - o[2]);
        if (d > 32 || !this.world.los(o, e) || this.smokeBlocks(o, e)) continue;
        const v = [-Math.sin(q.yaw) * Math.cos(q.pitch), Math.sin(q.pitch), -Math.cos(q.yaw) * Math.cos(q.pitch)];
        const dot = ((o[0] - e[0]) * v[0] + (o[1] - e[1]) * v[1] + (o[2] - e[2]) * v[2]) / (d || 1);
        const dur = (dot > 0.5 ? 3.4 : dot > 0 ? 2.0 : 0.7) * (1 - d / 40);
        if (dur > q.blindT) q.blindT = dur;
      }
    }
  }
  smokeBlocks(a, b) {
    for (const s of this.smokes) {
      if (s.t < 0.5) continue; const r = s.r * Math.min(1, (16 - s.t) / 1.2 + 0.3);
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L2 = dx * dx + dy * dy + dz * dz || 1;
      let t = ((s.x - a[0]) * dx + (s.y + 1 - a[1]) * dy + (s.z - a[2]) * dz) / L2; t = Math.max(0, Math.min(1, t));
      const px = a[0] + dx * t - s.x, py = a[1] + dy * t - (s.y + 1), pz = a[2] + dz * t - s.z;
      if (px * px + py * py + pz * pz < r * r) return true;
    }
    return false;
  }
  objView() { return { B: this.bomb ? [this.bomb.st, r2(this.bomb.x), r2(this.bomb.y), r2(this.bomb.z), this.bomb.site, r2(this.bomb.t), this.bomb.carrier, r2(this.bomb.plp / 3.2), r2(this.bomb.dfp / 5)] : null, O: this.zones.map((z) => [z.x, z.z, z.y, z.r, z.owner || '', r2(z.v), z.R, z.G, z.n]), hi: this.hpIdx, ht: Math.round(this.hpT || 0), T: this.tags.map((g) => [g.id, r2(g.x), r2(g.y), r2(g.z), g.team, g.killer, Math.round(g.t)]) }; }
  // ---------- network views ----------
  snapshot(forId) {
    const P = []; for (const p of this.players.values()) {
      const w = p.slot === 4 ? 'nade_' + p.nadeSel : (p.inv[p.slot] || 'knife');
      P.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), (p.alive ? 1 : 0) | (p.cr > 0.5 ? 2 : 0) | (p.scoped ? 4 : 0) | (p.protectT > 0 ? 8 : 0) | (p.reloadT > 0 ? 16 : 0) | (p.sl > 0 ? 32 : 0), p.hp, w, r2(p.cr)]);
    }
    const s = { t: 's', n: this.tickN, ph: this.phase, tm: Math.max(0, Math.round(this.timer * 10) / 10), sc: [this.score.R, this.score.G], rd: this.round, P, ...this.objView(), N: this.nades.map((n) => [n.id, n.type, r2(n.x), r2(n.y), r2(n.z)]), S: this.smokes.map((x) => [r2(x.x), r2(x.y), r2(x.z), r2(x.t)]) };
    const me = this.players.get(forId); if (me) s.me = this.meView(me);
    return s;
  }
  meView(p) {
    return { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, og: p.og, cr: p.cr, sd: r2(p.sl || 0), slc: r2(p.slc || 0), ack: p.ack, hp: p.hp, ar: Math.round(p.armor), hm: p.helmet, $: p.money, inv: [p.inv[1], p.inv[2], p.inv[3]], am: p.ammo, nd: p.nades, ns: p.nadeSel, sl: p.slot, bl: r2(p.blindT), rl: r2(p.reloadT), buy: this.canBuy(p), rs: r2(p.respawnT), al: p.alive, sc: p.scoped, pp: r2(p.punchP), py: r2(p.punchY), team: p.team, pr: p.protectT > 0 };
  }
  roster() { return [...this.players.values()].map((p) => [p.id, p.name, p.team, p.bot ? 1 : 0, p.kills, p.deaths, p.hs, p.money, Math.round(p.rtt || 0), Math.round(p.dmg)]); }
}

// ray vs player hitboxes at state st=[x,y,z,cr]
export function hitPlayer(o, d, st, maxT, pad = 0) {
  const [x, y, z, cr] = st, h = 1.8 - 0.55 * cr, hy = HEAD_Y * h / 1.8; // same head height the bots aim at (movement.headY)
  // head sphere (matches the soldier model's head), then body box below it
  let best = null;
  const hc = [x, y + hy, z], hr = HEAD_R + pad;
  const oc = [o[0] - hc[0], o[1] - hc[1], o[2] - hc[2]], b = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2], c = oc[0] ** 2 + oc[1] ** 2 + oc[2] ** 2 - hr * hr, disc = b * b - c;
  if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t > 0 && t < maxT) best = { t, part: 'head' }; }
  const r = 0.3 + pad, lo = [x - r, y, z - r], hi = [x + r, y + hy - 0.2, z + r]; // body box reaches into the head sphere: no gap at the neck/shoulders
  let t0 = 0, t1 = best ? best.t : maxT;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) { t0 = 1; t1 = 0; break; } continue; }
    let ta = (lo[a] - o[a]) / d[a], tb = (hi[a] - o[a]) / d[a]; if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) break;
  }
  if (t0 <= t1 && t0 > 0) { const hh = o[1] + d[1] * t0; best = { t: t0, part: hh < y + 0.6 * (1 - 0.3 * cr) ? 'leg' : 'body' }; }
  return best;
}
