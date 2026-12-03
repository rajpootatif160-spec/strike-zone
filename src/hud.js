// DOM HUD: health/armor/ammo/money, crosshair, kill feed, timer, scores, minimap, damage indicators,
// scoreboard, buy menu, chat, banners, match end.
import { WEAPONS, NADES, GEAR, SHOP, itemInfo } from './weapons.js';
import { T, CELL } from './world.js';
import { TEAM_NAME } from './sim.js';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WICON = { knife: '🔪', he: '💥', p9: 'P9', hawk: 'H50', viper: 'SMG', breacher: 'SG', falcon: 'AR', tempest: 'TR', longbow: 'SNP' };
export class HUD {
  constructor(root) { this.root = root; }
  build(world, myTeam) {
    this.world = world; this.myTeam = myTeam;
    this.root.innerHTML = `
    <div id="mm"><canvas id="mmc"></canvas></div>
    <div id="top"><div class="tsc R"><b id="scR">0</b><span>${TEAM_NAME.R}</span><div class="pips" id="pR"></div></div><div id="clock"><div id="tm">0:00</div><div id="rd">Round 1</div></div><div class="tsc G"><b id="scG">0</b><span>${TEAM_NAME.G}</span><div class="pips" id="pG"></div></div></div>
    <div id="feed"></div>
    <div id="xh"><i class="l"></i><i class="r"></i><i class="u"></i><i class="d"></i><i class="dot"></i></div>
    <div id="hm"><i></i><i></i><i></i><i></i></div>
    <div id="dmg"></div>
    <div id="banner"><div id="bt"></div><div id="bs"></div></div>
    <div id="hint"></div>
    <div id="bl"><span>❤</span><b id="hp">100</b><span class="ar">⛨</span><b id="ar">0</b></div>
    <div id="money">$<b id="mn">800</b></div>
    <div id="br"><div id="wn">P9 Sidearm</div><div><b id="mag">15</b><span id="res">/ 60</span></div><div id="slots"></div></div>
    <div id="chat"><div id="chatlog"></div><input id="chatin" maxlength="120" placeholder="Say something… (Enter to send, Esc to cancel)"></div>
    <div id="spec"></div>
    <div id="toast"></div><div id="ann"></div><div id="qc"><div class="qs u"></div><div class="qs r"></div><div class="qs d"></div><div class="qs l"></div><div class="qh">hold Z · move mouse · release</div></div>
    <div id="fps"></div>
    <div id="scope"><div class="ring"></div></div>
    <div id="blind"></div><div id="hurt"></div>
    <div id="sb" class="ov"></div>
    <div id="buy" class="ov"></div>
    <div id="touch"><div id="tjoy"><div id="tknob"></div></div><button data-t="fire" class="tb fire">FIRE</button><button data-t="jump" class="tb jump">JUMP</button><button data-t="crouch" class="tb crouch">DUCK</button><button data-t="reload" class="tb rel">R</button><button data-t="swap" class="tb swap">⇄</button><button data-t="buy" class="tb buyb">$</button><button data-t="score" class="tb scb">☰</button></div>`;
    this.el = {}; for (const id of ['scR', 'scG', 'pR', 'pG', 'tm', 'rd', 'feed', 'xh', 'hm', 'dmg', 'banner', 'bt', 'bs', 'hint', 'hp', 'ar', 'mn', 'wn', 'mag', 'res', 'slots', 'chatlog', 'chatin', 'spec', 'toast', 'fps', 'scope', 'blind', 'hurt', 'sb', 'buy', 'mmc', 'chat', 'money', 'ann', 'qc']) this.el[id] = $('#' + id, this.root);
    // minimap prerender
    const S = 4, cv = this.el.mmc; cv.width = world.w * S; cv.height = world.h * S; this.mmS = S;
    const bg = document.createElement('canvas'); bg.width = cv.width; bg.height = cv.height; const x = bg.getContext('2d');
    for (let j = 0; j < world.h; j++) for (let i = 0; i < world.w; i++) {
      const k = j * world.w + i, t = world.type[k];
      x.fillStyle = t === T.WALL || t === T.TALL ? 'rgba(25,28,36,0.95)' : t === T.FLOOR ? (world.site[k] ? (world.site[k] === 1 ? 'rgba(255,110,70,0.55)' : 'rgba(255,210,70,0.5)') : 'rgba(150,160,175,0.55)') : t === T.PLAT || t === T.RAMP ? 'rgba(190,200,215,0.7)' : 'rgba(95,100,112,0.8)';
      x.fillRect(i * S, j * S, S, S);
    }
    x.font = 'bold 14px system-ui'; x.fillStyle = '#fff'; x.textAlign = 'center';
    for (const L of ['A', 'B']) { const p = world.sites[L]; if (!p.length) continue; let sx = 0, sz = 0; p.forEach((q) => { sx += q[0]; sz += q[1]; }); x.fillText(L, sx / p.length / CELL * S, sz / p.length / CELL * S + 5); }
    this.mmBg = bg; this.mmX = cv.getContext('2d');
    this.feedItems = []; this.dmgItems = [];
    if (matchMedia('(pointer: coarse)').matches) this.root.classList.add('touchmode');
  }
  setText(el, v) { if (el._v !== v) { el._v = v; el.textContent = v; } }
  update(v) {
    const e = this.el;
    this.setText(e.scR, v.score[0]); this.setText(e.scG, v.score[1]);
    const t = Math.max(0, Math.ceil(v.timer)); this.setText(e.tm, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    e.tm.classList.toggle('low', v.phase === 'live' && t <= 10); e.tm.classList.toggle('freeze', v.phase === 'freeze');
    this.setText(e.rd, v.rdText ? v.rdText : v.mode === 'tdm' ? `Team Deathmatch · first to ${v.killLimit}` : v.phase === 'freeze' ? `Round ${v.round} · BUY PHASE` : `Round ${v.round} · first to ${v.toWin}`);
    const pips = (team) => v.players.filter((p) => p.team === team).map((p) => `<i class="${p.alive ? 'on' : ''}"></i>`).join('');
    const pr = pips('R'), pg = pips('G'); if (e.pR._v !== pr) { e.pR._v = pr; e.pR.innerHTML = pr; } if (e.pG._v !== pg) { e.pG._v = pg; e.pG.innerHTML = pg; }
    const m = v.me;
    if (m) {
      this.setText(e.hp, m.hp); this.setText(e.ar, m.ar); e.hp.parentNode.classList.toggle('low', m.hp <= 25);
      this.setText(e.mn, m.$); e.money.classList.toggle('canbuy', !!m.buy);
      const wid = m.sl === 4 ? null : m.inv[m.sl - 1] || 'knife', W = WEAPONS[wid];
      this.setText(e.wn, m.sl === 4 ? NADES[m.ns].name + ` ×${m.nd[m.ns]}` : W.name);
      const a = m.am[wid]; this.setText(e.mag, a ? (v.rl ? '··' : a[0]) : m.sl === 4 ? '' : '∞'); this.setText(e.res, a ? '/ ' + a[1] : '');
      e.mag.classList.toggle('low', !!a && a[0] <= (W.mag * 0.2));
      const sl = `${[1, 2, 3].map((s) => m.inv[s - 1] ? `<span class="${m.sl === s ? 'on' : ''}">${s} ${WICON[m.inv[s - 1]] || ''}</span>` : '').join('')}${m.nd.he + m.nd.flash + m.nd.smoke ? `<span class="${m.sl === 4 ? 'on' : ''}">4 ${m.nd.he ? '●' : ''}${m.nd.flash ? '◌' : ''}${m.nd.smoke ? '☁' : ''}</span>` : ''}`;
      if (e.slots._v !== sl) { e.slots._v = sl; e.slots.innerHTML = sl; }
      e.blind.style.opacity = Math.min(1, (m.bl || 0) / 1.6).toFixed(2);
      e.scope.style.display = m.sc ? 'block' : 'none'; e.xh.style.display = m.sc || !m.al || wid === null ? 'none' : 'block';
      if (wid === 'longbow' && !m.sc) e.xh.style.display = 'none';
      this.root.classList.toggle('dead', !m.al);
    }
    // crosshair spread
    const gap = Math.round(5 + v.spread * 520);
    if (e.xh._g !== gap) { e.xh._g = gap; e.xh.style.setProperty('--g', gap + 'px'); }
    this.setText(e.spec, v.spec || ''); e.spec.style.display = v.spec ? 'block' : 'none';
    this.setText(e.hint, v.hint || ''); e.hint.style.display = v.hint ? 'block' : 'none';
    // damage indicators
    const now = performance.now();
    for (const d of this.dmgItems) { const age = (now - d.t) / 1000; d.el.style.opacity = Math.max(0, 1 - age); d.el.style.transform = `rotate(${(d.ang - v.yaw) * -180 / Math.PI}deg)`; if (age > 1) d.el.remove(); }
    this.dmgItems = this.dmgItems.filter((d) => now - d.t < 1000);
    if (v.mode === 'ffa') { const a = this.root.querySelector('.tsc.R span'), b2 = this.root.querySelector('.tsc.G span'); if (a && a.textContent !== 'Bots · best') { a.textContent = 'Bots · best'; b2.textContent = 'Players · best'; } }
    this.minimap(v);
  }
  announce(text, cls = '') { const d = document.createElement('div'); d.className = 'an ' + cls; d.textContent = text; this.el.ann.appendChild(d); setTimeout(() => d.remove(), 1900); while (this.el.ann.children.length > 3) this.el.ann.firstChild.remove(); }
  quick(on, labels, sel) { const q = this.el.qc; q.classList.toggle('open', !!on); if (!on) return; const s = q.querySelectorAll('.qs'); s.forEach((el, i) => { el.textContent = labels[i]; el.classList.toggle('sel', i === sel); }); }
  minimap(v) {
    const x = this.mmX, S = this.mmS, w = this.world; x.clearRect(0, 0, x.canvas.width, x.canvas.height); x.drawImage(this.mmBg, 0, 0);
    const P = (px) => px / CELL * S;
    for (const p of v.players) {
      if (!p.alive || p.id === v.myId) continue;
      const mate = p.team === v.myTeam; if (!mate && !p.spotted) continue;
      x.fillStyle = mate ? (p.team === 'R' ? '#ffb070' : '#7ec8ff') : '#ff3b3b'; x.beginPath(); x.arc(P(p.x), P(p.z), mate ? 3 : 3.5, 0, 7); x.fill();
    }
    if (v.obj) {
      const C = { R: '#ff8a3d', G: '#3d8bff', '': '#ffffff' };
      (v.obj.O || []).forEach((z, i) => { if (v.mode === 'hp' && i !== v.obj.hi) return; x.strokeStyle = C[z[4] || '']; x.lineWidth = 2; x.beginPath(); x.arc(P(z[0]), P(z[1]), Math.max(4, P(z[3])), 0, 7); x.stroke(); x.fillStyle = C[z[4] || ''] + '55'; x.fill(); x.fillStyle = '#fff'; x.font = 'bold 10px system-ui'; x.textAlign = 'center'; x.fillText(z[8], P(z[0]), P(z[1]) + 3); });
      (v.obj.T || []).forEach((t) => { x.fillStyle = t[4] === v.myTeam ? '#35e0ff' : '#ff3030'; x.fillRect(P(t[1]) - 2, P(t[3]) - 2, 4, 4); });
    }
    if (v.obj && v.obj.B) { const B = v.obj.B; if (B[0] === 'planted' || B[0] === 'dropped' || (B[0] === 'carried' && v.myTeam === 'R')) { x.fillStyle = B[0] === 'planted' ? (Math.sin(performance.now() / 120) > 0 ? '#ff2020' : '#ffd23a') : '#ffd23a'; x.beginPath(); x.arc(P(B[1]), P(B[3]), 5, 0, 7); x.fill(); x.fillStyle = '#000'; x.font = 'bold 8px system-ui'; x.textAlign = 'center'; x.fillText('B', P(B[1]), P(B[3]) + 3); } }
    if (v.cam) { x.save(); x.translate(P(v.cam[0]), P(v.cam[2])); x.rotate(-v.yaw); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(0, -6); x.lineTo(4, 4); x.lineTo(-4, 4); x.closePath(); x.fill(); x.restore(); }
  }
  feed(by, to, w, hs, myId) {
    const d = document.createElement('div'); d.className = 'kf' + (by?.id === myId || to?.id === myId ? ' me' : '');
    d.innerHTML = by && by !== to ? `<span class="${by.team}">${esc(by.name)}</span><em>${WICON[w] || w}${hs ? ' <b class="hs">◎</b>' : ''}</em><span class="${to.team}">${esc(to.name)}</span>` : `<em>☠</em><span class="${to?.team}">${esc(to?.name || '?')}</span>`;
    this.el.feed.prepend(d); setTimeout(() => d.classList.add('fade'), 6000); setTimeout(() => d.remove(), 7000);
    while (this.el.feed.children.length > 6) this.el.feed.lastChild.remove();
  }
  feedText(t) { const d = document.createElement('div'); d.className = 'kf'; d.innerHTML = `<em>${esc(t)}</em>`; this.el.feed.prepend(d); setTimeout(() => d.remove(), 6000); }
  hit(hs, kill) { const h = this.el.hm; h.className = 'show' + (hs ? ' hs' : '') + (kill ? ' kill' : ''); clearTimeout(this._hm); this._hm = setTimeout(() => (h.className = ''), kill ? 420 : 200); h.style.animation = 'none'; void h.offsetWidth; h.style.animation = ''; }
  damage(ang) { const d = document.createElement('div'); d.className = 'di'; d.innerHTML = '<i></i>'; this.el.dmg.appendChild(d); this.dmgItems.push({ el: d, ang, t: performance.now() }); this.el.hurt.classList.remove('on'); void this.el.hurt.offsetWidth; this.el.hurt.classList.add('on'); }
  banner(t, s = '', ms = 2200) { this.el.bt.textContent = t; this.el.bs.textContent = s; this.el.banner.classList.add('show'); clearTimeout(this._bn); this._bn = setTimeout(() => this.el.banner.classList.remove('show'), ms); }
  toast(t) { const e = this.el.toast; e.textContent = t; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
  fps(v) { this.el.fps.textContent = v == null ? '' : v + ' FPS'; this.el.fps.style.display = v == null ? 'none' : 'block'; }
  chatLine(from, team, text) {
    const d = document.createElement('div'); d.innerHTML = from ? `<b class="${team}">${esc(from)}:</b> ${esc(text)}` : `<i>${esc(text)}</i>`; this.el.chatlog.appendChild(d);
    while (this.el.chatlog.children.length > 7) this.el.chatlog.firstChild.remove(); setTimeout(() => d.classList.add('old'), 9000);
  }
  scoreboard(show, roster, players, myId, extra = '') {
    const e = this.el.sb; if (!show) { e.classList.remove('show'); return; }
    const alive = new Map(players.map((p) => [p.id, p.alive]));
    const table = (team) => {
      const rows = roster.filter((r) => r[2] === team).sort((a, b) => b[4] - a[4] || a[5] - b[5]);
      return `<div class="sbt ${team}"><h3>${TEAM_NAME[team]} <span>${rows.length} players</span></h3><table><tr><th>Name</th><th>K</th><th>D</th><th>HS</th><th>DMG</th><th>$</th><th>Ping</th></tr>${rows.map((r) => `<tr class="${r[0] === myId ? 'me' : ''} ${alive.get(r[0]) === false ? 'deadr' : ''}"><td>${esc(r[1])}${r[3] ? '' : ' <small>👤</small>'}</td><td>${r[4]}</td><td>${r[5]}</td><td>${r[6]}</td><td>${r[9]}</td><td>${team === this.myTeam ? '$' + r[7] : '—'}</td><td>${r[3] ? 'BOT' : r[8]}</td></tr>`).join('')}</table></div>`;
    };
    e.innerHTML = `<div class="sbw">${extra}<div class="sbcols">${table('R')}${table('G')}</div><div class="sbh">Hold Tab for scores</div></div>`; e.classList.add('show');
  }
  buyMenu(open, m, onBuy, onClose, mode) {
    const e = this.el.buy; if (!open) { e.classList.remove('show'); return; }
    const owned = (id) => m.inv.includes(id) || (id === 'kevlar' && m.ar >= 100) || (id === 'helmet' && m.hm && m.ar >= 100) || (NADES[id] && m.nd[id] >= NADES[id].max);
    const price = (id) => id === 'helmet' && m.ar >= 100 ? 350 : itemInfo(id).price;
    const desc = (id) => { const w = WEAPONS[id]; if (w) return `${w.dmg}${w.pellets ? '×' + w.pellets : ''} dmg · ${w.mag} rds · ${Math.round(60 / w.rate)} rpm`; if (id === 'he') return 'Explodes after 1.6s, big damage'; if (id === 'flash') return 'Blinds anyone looking at it'; if (id === 'smoke') return 'Blocks vision for 16s'; if (id === 'kevlar') return 'Body armor, absorbs damage'; return 'Armor + helmet protects your head'; };
    e.innerHTML = `<div class="buyw"><div class="buyh"><h2>Shop</h2><div class="cash">$${m.$}</div><div class="bt">${m.buy ? 'Buy time open' : 'Buy time is over'}</div><button class="x">✕</button></div>
      <div class="buyc">${SHOP.map((c) => `<div class="cat"><h4>${c.cat}</h4>${c.items.map((id) => { const own = owned(id), p = price(id), cant = !m.buy || own || m.$ < p; return `<button class="item ${own ? 'own' : ''}" data-id="${id}" ${cant ? 'disabled' : ''}><b>${itemInfo(id).name}</b><span class="p">$${p}</span><small>${own ? 'Owned' : desc(id)}</small></button>`; }).join('')}</div>`).join('')}</div>
      <div class="buyf">Knife is always free. Kill rewards: $300 (rifles/pistols), $600 SMG, $900 shotgun, $1500 knife. ${mode !== 'elim' ? 'You can buy for 12s after each respawn.' : 'Round win $3250, loss $1400+.'} Press B to close.</div></div>`;
    e.querySelectorAll('.item').forEach((b) => (b.onclick = () => onBuy(b.dataset.id)));
    e.querySelector('.x').onclick = onClose; e.classList.add('show');
  }
}
