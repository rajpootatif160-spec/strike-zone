import { loadModels } from './models.js';
import { move as mvStep, K as MK, DT as MDT } from './movement.js';
import './style.css';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { Net, roomLink } from './net.js';
import { MAPS, getMap, THEMES } from './maps.js';
import { TEAM_NAME } from './sim.js';
import { unlock, setVolume, play } from './sound.js';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ui = $('#ui');
const DEF = { sens: 1.6, fov: 85, vol: 0.7, shadows: true, scale: 1, fps: false, quality: 'auto' };
const settings = Object.assign({}, DEF, JSON.parse(localStorage.getItem('sz.settings') || '{}'));
const qOverride = new URLSearchParams(location.search).get('q'); if (qOverride && ['low', 'med', 'high', 'auto'].includes(qOverride)) settings.quality = qOverride;
const isMobile = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
if (isMobile && !localStorage.getItem('sz.settings')) { settings.shadows = false; settings.scale = 0.7; }
const app = {
  settings, paused: false, game: null, net: null, lobby: null,
  saveSettings() { localStorage.setItem('sz.settings', JSON.stringify(settings)); },
  pause() { if (!app.game || app.game.over) return; if (app.game.buyOpen) return app.game.closeBuy(); if (app.game.chatOpen) return app.game.closeChat(); app.paused = true; app.input.unlockPointer(); showPause(); },
  matchEnd: (g, e) => showEnd(g, e),
};
app.renderer = new Renderer($('#cv')); app.renderer.apply(settings); setVolume(settings.vol);
app.input = new Input($('#cv'), settings); app.hudRoot = $('#hud');
app.input.enableTouch($('#hud'));
document.addEventListener('pointerlockchange', () => { const g = app.game; if (g && !document.pointerLockElement && !g.buyOpen && !g.chatOpen && !g.over && !app.paused && !g.stopped && !g.justLocked) app.pause(); });
let name = localStorage.getItem('sz.name') || 'Player' + Math.floor(Math.random() * 900 + 100);
const elo = () => JSON.parse(localStorage.getItem('sz.elo') || '{"r":1200,"w":0,"l":0}');
const setup = Object.assign({ map: 'dune', mode: 'elim', difficulty: 'normal', toWin: 8, killLimit: 40, teamSize: 5, team: 'G' }, JSON.parse(localStorage.getItem('sz.setup') || '{}'));
const saveSetup = () => localStorage.setItem('sz.setup', JSON.stringify(setup));

// ---------- map thumbnails ----------
const thumbCache = {};
function thumb(id) {
  if (thumbCache[id]) return thumbCache[id];
  const m = getMap(id), th = m.theme, g = m.grid, S = 3, cv = document.createElement('canvas'); cv.width = g[0].length * S; cv.height = g.length * S; const x = cv.getContext('2d');
  for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++) {
    const c = g[j][i]; x.fillStyle = c === '#' ? th.wall[2] : c === 'H' ? th.tall[1] : c === 'A' ? '#e2694f' : c === 'B' ? '#e8c14f' : c === 'R' ? '#d98a4a' : c === 'G' ? '#4a8ad9' : '.'.includes(c) ? th.floor[1] : 'p<>^v'.includes(c) ? th.plat[1] : th.crate[1];
    x.fillRect(i * S, j * S, S, S);
  }
  return (thumbCache[id] = cv.toDataURL());
}
function mapPicker(sel, editable, onPick) {
  return `<div class="maps">${MAPS.map((m) => `<button class="mapc ${m.id === sel ? 'sel' : ''}" data-map="${m.id}" ${editable ? '' : 'disabled'}><img src="${thumb(m.id)}" alt=""><div><b>${m.name}</b><small>${m.blurb}</small></div></button>`).join('')}</div>`;
}
const chips = (key, opts, cur, editable = true) => `<div class="chips" data-key="${key}">${opts.map(([v, l]) => `<button class="chip ${String(v) === String(cur) ? 'on' : ''}" data-v="${v}" ${editable ? '' : 'disabled'}>${l}</button>`).join('')}</div>`;
function optionsHTML(c, editable) {
  return `<div class="opts">
    <label>Mode</label>${chips('mode', [['ffa', 'Free For All'], ['tdm', 'Team Deathmatch'], ['kc', 'Kill Confirmed'], ['hp', 'Hardpoint'], ['dom', 'Domination'], ['duel', '2v2 Duel'], ['elim', 'Elimination + shop']], c.mode, editable)}
    ${['tdm', 'ffa'].includes(c.mode) ? `<label>Kill limit</label>${chips('killLimit', [[25, '25'], [40, '40'], [60, '60']], c.killLimit, editable)}` : c.mode === 'elim' ? `<label>Rounds to win</label>${chips('toWin', [[3, '3'], [5, '5'], [8, '8'], [13, '13']], c.toWin, editable)}` : `<label>Objective</label><div class="muted">${({ kc: 'Collect dog tags: enemy tags confirm, ally tags deny. First to 30.', hp: 'Hold the rotating hill. First to 200 points.', dom: 'Capture and hold 3 flags. First to 150 points.', duel: '2v2 team deathmatch, first to 15 kills.' })[c.mode]}</div>`}
    <label>Bots</label>${chips('difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], c.difficulty, editable)}
    ${c.mode === 'ffa' ? `<label>Players in match</label>${chips('ffaSize', [[6, '6'], [8, '8'], [10, '10']], c.ffaSize || 8, editable)}` : c.mode === 'duel' ? '' : `<label>Team size</label>${chips('teamSize', [[2, '2v2'], [3, '3v3'], [4, '4v4'], [5, '5v5']], c.teamSize, editable)}`}
  </div>`;
}
function wireOpts(root, obj, after) {
  root.querySelectorAll('.chips').forEach((c) => c.querySelectorAll('.chip').forEach((b) => (b.onclick = () => { const k = c.dataset.key; const v = b.dataset.v; obj[k] = isNaN(+v) ? v : +v; play('click'); after(); })));
  root.querySelectorAll('.mapc').forEach((b) => (b.onclick = () => { obj.map = b.dataset.map; play('click'); after(); }));
}

// ---------- screens ----------
function screen(html, cls = '') { ui.className = 'show ' + cls; ui.innerHTML = html; return ui; }
function hideUI() { ui.className = ''; ui.innerHTML = ''; }
const notice = isMobile ? `<div class="notice">📱 Strike Zone plays best on a desktop or laptop with a mouse and keyboard. Basic touch controls are included.</div>` : '';
function home() {
  leaveNet(); stopGame();
  const e = elo();
  screen(`<div class="home">
    <div class="logo"><span>STRIKE</span><b>ZONE</b></div>
    <div class="tag">Tactical 5v5 browser shooter · ${MAPS.length} maps · bots & online play</div>${notice}
    <div class="namebox"><label>Your name</label><input id="nm" maxlength="16" value="${esc(name)}"><div class="elo">Rating <b>${e.r}</b> · ${e.w}W ${e.l}L</div></div>
    <div class="big"><button id="play" class="primary playnow">⚡ PLAY NOW<small>instant Free-For-All vs bots · random map</small></button></div>
    <div class="big"><button id="solo">🎯 Custom match (modes, maps, shop)</button><button id="host">🔗 Create online room</button></div>
    <div class="small"><button id="set">⚙ Settings</button><button id="how">❓ How to play</button><button id="credits">📜 Credits</button></div>
    <div class="foot">Original game · CC0 / CC BY models (see Credits) · synthesized sounds · Three.js + PeerJS</div></div>`, 'menu');
  $('#nm').oninput = (ev) => { name = ev.target.value.trim().slice(0, 16) || 'Player'; localStorage.setItem('sz.name', name); };
  $('#play').onclick = quickPlay;
  $('#solo').onclick = () => { unlock(); soloSetup(); };
  $('#host').onclick = () => { unlock(); hostRoom(); };
  $('#set').onclick = () => settingsModal(home);
  $('#how').onclick = () => howTo(home);
  $('#credits').onclick = () => credits(home);
}
function quickPlay() {
  unlock(); app.playT0 = performance.now(); const map = MAPS[(Math.random() * MAPS.length) | 0].id;
  startGame({ role: 'solo', cfg: { map, mode: 'ffa', difficulty: 'normal', toWin: 8, killLimit: 25, teamSize: 5, ffaSize: 8 }, myId: 'me', myTeam: 'G', players: [{ id: 'me', name, team: 'G' }], quick: true });
}
function soloSetup() {
  const draw = () => {
    screen(`<div class="panel wide"><div class="ph"><h2>Play vs Bots</h2><button class="back">← Back</button></div>
      <div class="cols"><div class="left"><h3>Map</h3>${mapPicker(setup.map, true)}</div>
      <div class="right"><h3>Match</h3>${optionsHTML(setup, true)}<label>Your team</label>${chips('team', [['R', 'Raiders'], ['G', 'Guardians']], setup.team)}
      <button id="go" class="primary">Start match</button></div></div></div>`, 'menu');
    wireOpts(ui, setup, () => { saveSetup(); draw(); });
    $('.back').onclick = home;
    $('#go').onclick = () => { unlock(); saveSetup(); startGame({ role: 'solo', cfg: cfgFrom(setup), myId: 'me', myTeam: setup.team, players: [{ id: 'me', name, team: setup.team }] }); };
  };
  draw();
}
const cfgFrom = (s) => s.mode === 'duel' ? { map: s.map, mode: 'tdm', difficulty: s.difficulty, toWin: s.toWin, killLimit: 15, teamSize: 2, preset: 'duel' } : { map: s.map, mode: s.mode, difficulty: s.difficulty, toWin: s.toWin, killLimit: s.killLimit, teamSize: s.teamSize, ffaSize: s.ffaSize || 8 };
let modelsReady = false; const modelsP = loadModels().then(() => { modelsReady = true; }).catch((e) => { modelsReady = true; console.warn('models', e); });
function startGame(o) { if (modelsReady) startGame2(o); else { document.body.classList.add('loading'); modelsP.then(() => startGame2(o)); } }
function startGame2(o) {
  stopGame(); hideUI(); app.paused = false;
  const g = new Game(app, { ...o, net: o.role === 'solo' ? null : app.net }); app.game = g; g.start();
  if (o.quick && app.playT0) { const t0 = app.playT0; app.playT0 = 0; requestAnimationFrame(() => requestAnimationFrame(() => { const ms = Math.round(performance.now() - t0); window.__loadMs = ms; g.hud.toast(`⚡ Loaded in ${(ms / 1000).toFixed(2)} s`); const lt = document.querySelector('#fps'); })); }
  window.__szGame = g;
  if (!isMobile) app.input.lock();
}
function stopGame() { if (app.game) { app.game.stop(); app.game = null; } }
function showPause() {
  const online = app.game?.role !== 'solo';
  screen(`<div class="panel small"><h2>Paused</h2>${online ? '<p class="muted">The match keeps running online.</p>' : ''}<button id="res" class="primary">Resume</button><button id="pset">Settings</button><button id="ctl">Controls</button><button id="quit">Leave match</button></div>`, 'pause');
  $('#res').onclick = resume; $('#pset').onclick = () => settingsModal(showPause); $('#ctl').onclick = () => howTo(showPause);
  $('#quit').onclick = () => { if (app.net && app.game?.role === 'host') app.net.broadcast({ t: 'bye' }); home(); };
}
function resume() { hideUI(); app.paused = false; if (app.game) { app.game.justLocked = true; setTimeout(() => app.game && (app.game.justLocked = false), 300); app.input.lock(); } }
function settingsModal(back) {
  const s = settings;
  screen(`<div class="panel small"><h2>Settings</h2>
    <label>Mouse sensitivity <b id="sv">${s.sens.toFixed(2)}</b></label><input type="range" id="sens" min="0.2" max="5" step="0.05" value="${s.sens}">
    <label>Field of view <b id="fv">${s.fov}°</b></label><input type="range" id="fov" min="65" max="110" step="1" value="${s.fov}">
    <label>Volume <b id="vv">${Math.round(s.vol * 100)}%</b></label><input type="range" id="vol" min="0" max="1" step="0.05" value="${s.vol}">
    <label>Resolution scale <b id="rv">${Math.round(s.scale * 100)}%</b></label><input type="range" id="scale" min="0.5" max="1" step="0.05" value="${s.scale}">
    <label>Graphics <b id="qv">${s.quality === 'auto' ? 'Auto (' + ['Low', 'Medium', 'High'][app.renderer.ql] + ')' : s.quality}</b></label><select id="qual"><option value="auto">Auto – picks by FPS</option><option value="low">Low – fastest</option><option value="med">Medium – PBR + bloom</option><option value="high">High – + ambient occlusion</option></select>
    <label class="ck"><input type="checkbox" id="sh" ${s.shadows ? 'checked' : ''}> Shadows</label>
    <label class="ck"><input type="checkbox" id="fp" ${s.fps ? 'checked' : ''}> Show FPS counter (F2)</label>
    <button id="ok" class="primary">Done</button></div>`, app.game ? 'pause' : 'menu');
  const upd = () => { s.sens = +$('#sens').value; s.fov = +$('#fov').value; s.vol = +$('#vol').value; s.scale = +$('#scale').value; s.shadows = $('#sh').checked; s.quality = $('#qual').value; s.fps = $('#fp').checked;
    $('#sv').textContent = s.sens.toFixed(2); $('#fv').textContent = s.fov + '°'; $('#vv').textContent = Math.round(s.vol * 100) + '%'; $('#rv').textContent = Math.round(s.scale * 100) + '%';
    setVolume(s.vol); app.renderer.apply({ shadows: s.shadows, scale: s.scale, quality: s.quality }); if (app.game) { app.game.fpsOn = s.fps; app.game.hud.fps(s.fps ? 0 : null); } app.saveSettings(); };
  $('#qual').value = s.quality; ui.querySelectorAll('input').forEach((i) => (i.oninput = upd)); $('#qual').onchange = upd;
  $('#ok').onclick = back;
}
function credits(back) {
  const row = (w, a, l, u) => `<div><h4>${w}</h4><p>${a} · <b>${l}</b>${u ? ` · <span class="cred-url">${u}</span>` : ''}</p></div>`;
  screen(`<div class="panel"><h2>Credits</h2><div class="how">
    ${row('Viper SMG model', '"MP5 Submachine Gun" by Rotuma (Sketchfab), re-compressed', 'CC BY 4.0', 'sketchfab.com/3d-models/mp5-submachine-gun-a73b61932a0e4eecb5db5c63c158aa24')}
    ${row('Tempest carbine model', '"Classic M4" by SpatialNeglect (Sketchfab), re-compressed', 'CC BY 4.0', 'sketchfab.com/3d-models/classic-m4-31a6d8c46eae4750bcf3458dee2d4b45')}
    ${row('Other weapons', 'Poly Haven / Mateusz Sadek (pistol), Styloo, Lamoot, Vinrax, TMC; packaged by zees-games/fc-weapons; Kenney (grenades)', 'CC0')}
    ${row('Soldiers', 'Mixamo character and animations (Adobe), via the three.js examples', 'Mixamo licence')}
    ${row('Textures, sky, props', 'ambientCG, Poly Haven (Greg Zaal and others)', 'CC0')}
    ${row('Code', 'Original. Built with Three.js, PeerJS, meshoptimizer (MIT)', 'MIT libs')}
  </div><button id="ok" class="primary">Back</button></div>`, app.game ? 'pause' : 'menu');
  $('#ok').onclick = back;
}
function howTo(back) {
  screen(`<div class="panel"><h2>How to play</h2><div class="how">
    <div><h4>Move</h4><p><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Space</kbd> jump · <kbd>C</kbd> crouch · <kbd>Shift</kbd> sprint · <kbd>X</kbd> walk quietly</p></div>
    <div><h4>Shoot</h4><p>Mouse to aim · <kbd>Left click</kbd> fire · <kbd>Right click</kbd> aim down sights (tighter spread), scope (sniper) or heavy stab (knife) · <kbd>R</kbd> reload</p></div>
    <div><h4>Weapons</h4><p><kbd>1</kbd> primary · <kbd>2</kbd> pistol · <kbd>3</kbd> knife · <kbd>4</kbd>/<kbd>G</kbd> grenades (press again to cycle) · <kbd>Q</kbd> last weapon · mouse wheel</p></div>
    <div><h4>Match</h4><p><kbd>B</kbd> shop during buy time · <kbd>Tab</kbd> scoreboard · <kbd>Enter</kbd> chat · <kbd>Esc</kbd> menu · <kbd>F2</kbd> FPS</p></div>
    <div><h4>Rules</h4><p><b>Elimination:</b> each round starts with a 15s buy phase. Wipe out the other team to win the round; if time runs out the team with more players alive wins (ties go to the Guardians). Dead players return next round. <b>Team Deathmatch:</b> respawn after 3s with 2.5s spawn protection; first team to the kill limit wins.</p></div>
    <div><h4>Money</h4><p>Start with $800. Kills pay $300 (SMG $600, shotgun $900, knife $1500). Round win $3250, loss $1400 (+$500 per loss in a row). Survivors keep their gear. Headshots do 4× damage; a helmet protects your head.</p></div>
  </div><button id="ok" class="primary">Got it</button></div>`, app.game ? 'pause' : 'menu');
  $('#ok').onclick = back;
}
function showEnd(g, e) {
  if (app.game !== g) return;
  app.input.unlockPointer();
  const roster = g.sim ? g.sim.roster() : g.roster, mine = roster.find((r) => r[0] === g.myId);
  const won = e.win === g.myTeam;
  // local Elo
  const E = elo(), opp = { easy: 1000, normal: 1300, hard: 1600 }[g.cfg.difficulty] || 1300, exp = 1 / (1 + 10 ** ((opp - E.r) / 400));
  const delta = e.win ? Math.round(32 * ((won ? 1 : 0) - exp)) : 0; E.r += delta; if (e.win) won ? E.w++ : E.l++; localStorage.setItem('sz.elo', JSON.stringify(E));
  const mvp = [...roster].sort((a, b) => b[4] - a[4] || b[9] - a[9])[0];
  const row = (r) => `<tr class="${r[0] === g.myId ? 'me' : ''}"><td>${esc(r[1])}${r[0] === mvp[0] ? ' ⭐' : ''}</td><td>${r[4]}</td><td>${r[5]}</td><td>${(r[4] / Math.max(1, r[5])).toFixed(2)}</td><td>${r[6]}</td><td>${r[4] ? Math.round(r[6] / r[4] * 100) : 0}%</td><td>${r[9]}</td></tr>`;
  const tbl = (t) => `<div class="sbt ${t}"><h3>${TEAM_NAME[t]} <span>${e.sc[t]}</span></h3><table><tr><th>Name</th><th>K</th><th>D</th><th>K/D</th><th>HS</th><th>HS%</th><th>DMG</th></tr>${roster.filter((r) => r[2] === t).sort((a, b) => b[4] - a[4]).map(row).join('')}</table></div>`;
  const ffaTbl = () => `<div class="sbt G"><h3>Free For All</h3><table><tr><th>Name</th><th>K</th><th>D</th><th>K/D</th><th>HS</th><th>HS%</th><th>DMG</th></tr>${[...roster].sort((a, b) => b[4] - a[4]).map(row).join('')}</table></div>`;
  const ffa = g.cfg.mode === 'ffa';
  const canRestart = g.role !== 'client';
  screen(`<div class="panel wide end"><div class="result ${won ? 'win' : e.win ? 'lose' : ''}">${e.win ? (won ? 'VICTORY' : 'DEFEAT') : 'DRAW'}</div>
    <div class="sub">${ffa ? `Free For All · best bot ${e.sc.R} – best player ${e.sc.G}` : `${TEAM_NAME.R} ${e.sc.R} – ${e.sc.G} ${TEAM_NAME.G}`} · ${g.world.map.name} · MVP ${esc(mvp[1])}</div>
    ${mine ? `<div class="mystats"><div><b>${mine[4]}</b>Kills</div><div><b>${mine[5]}</b>Deaths</div><div><b>${(mine[4] / Math.max(1, mine[5])).toFixed(2)}</b>K/D</div><div><b>${mine[6]}</b>Headshots</div><div><b>${E.r}</b>Rating ${delta >= 0 ? '+' : ''}${delta}</div></div>` : ''}
    <div class="sbcols">${ffa ? ffaTbl() : tbl('R') + tbl('G')}</div>
    <div class="row">${canRestart ? '<button id="again" class="primary">Play again</button>' : '<span class="muted">Waiting for the host to start another match…</span>'}${g.role === 'host' ? '<button id="lob">Back to lobby</button>' : ''}<button id="menu">Main menu</button></div></div>`, 'pause end');
  if ($('#again')) $('#again').onclick = () => { if (g.role === 'solo') startGame(g.o); else hostStart(); };
  if ($('#lob')) $('#lob').onclick = () => { stopGame(); app.lobby.started = false; app.net.broadcast({ t: 'lobby', lobby: app.lobby }); lobbyScreen(); };
  $('#menu').onclick = () => { if (g.role === 'host') app.net?.broadcast({ t: 'bye' }); home(); };
}
function errorScreen(msg) { stopGame(); leaveNet(); screen(`<div class="panel small"><h2>Connection</h2><p>${esc(msg)}</p><button id="ok" class="primary">Main menu</button></div>`, 'menu'); $('#ok').onclick = () => { history.replaceState(null, '', location.pathname); home(); }; }
function leaveNet() { if (app.net) { app.net.destroy(); app.net = null; } app.lobby = null; }

// ---------- online: host ----------
function hostRoom() {
  leaveNet();
  app.lobby = { cfg: cfgFrom(setup), players: [{ id: 'host', name, team: setup.team || 'R', host: true }], started: false, chat: [] };
  const net = new Net({
    open: (id) => { app.lobby.room = id; lobbyScreen(); },
    conn: () => {},
    msg: (id, m) => hostMsg(id, m),
    close: (id) => {
      const L = app.lobby; if (!L) return; const p = L.players.find((q) => q.id === id); L.players = L.players.filter((q) => q.id !== id);
      if (p) lobbyChat(null, `${p.name} left`);
      if (app.game && app.game.sim) { app.game.sim.removePlayer(id); app.game.sim.fillBots(); }
      net.broadcast({ t: 'lobby', lobby: L }); if (!app.game) lobbyScreen();
    },
    error: (t) => errorScreen('Could not create the room (' + t + '). Check your connection and try again.'),
  });
  app.net = net; net.host();
  screen(`<div class="panel small"><h2>Creating room…</h2><p class="muted">Connecting to the matchmaking server.</p></div>`, 'menu');
}
function lobbyChat(from, text, team) { const L = app.lobby; L.chat.push({ from, text, team }); if (L.chat.length > 30) L.chat.shift(); app.net?.broadcast({ t: 'lobby', lobby: L }); if (!app.game) lobbyScreen(); }
function hostMsg(id, m) {
  const L = app.lobby; if (!L) return;
  if (m.t === 'hello') {
    if (L.players.length >= 10) { app.net.send(id, { t: 'full' }); return; }
    const cnt = (t) => L.players.filter((p) => p.team === t).length;
    const team = m.team && cnt(m.team) < 5 ? m.team : cnt('R') <= cnt('G') ? 'R' : 'G';
    L.players.push({ id, name: String(m.name || 'Player').slice(0, 16), team });
    app.net.send(id, { t: 'welcome', id }); lobbyChat(null, `${String(m.name).slice(0, 16)} joined`);
    if (app.game && app.game.sim) { // late join: drop in (spawns next round / respawn in TDM)
      const g = app.game; const p = g.sim.addPlayer({ id, name: m.name, team }); p.remote = true; g.sim.fillBots();
      app.net.send(id, { t: 'start', cfg: g.cfg, roster: g.sim.roster(), team });
    }
    return;
  }
  const p = L.players.find((q) => q.id === id); if (!p) return;
  if (m.t === 'team' && !app.game) { if (L.players.filter((q) => q.team === m.team).length < 5) p.team = m.team; app.net.broadcast({ t: 'lobby', lobby: L }); lobbyScreen(); }
  else if (m.t === 'name') { p.name = String(m.name).slice(0, 16); app.net.broadcast({ t: 'lobby', lobby: L }); if (!app.game) lobbyScreen(); }
  else if (m.t === 'chat') {
    const text = String(m.text).slice(0, 120);
    if (app.game) { app.game.hud.chatLine(p.name, p.team, text); play('chat', 0.6); app.net.broadcast({ t: 'chat', from: p.name, team: p.team, text }); }
    else lobbyChat(p.name, text, p.team);
  }
  else if (app.game && app.game.sim) app.game.onRemote(id, m);
}
function hostStart() {
  const L = app.lobby; L.started = true;
  const players = L.players.map((p) => ({ id: p.id, name: p.name, team: p.team }));
  const me = players.find((p) => p.id === 'host');
  startGame({ role: 'host', cfg: { ...L.cfg }, myId: 'host', myTeam: me.team, players });
  const roster = app.game.sim.roster();
  for (const p of players) if (p.id !== 'host') app.net.send(p.id, { t: 'start', cfg: L.cfg, roster, team: p.team });
}
// ---------- online: guest ----------
function joinScreen(room) {
  screen(`<div class="home"><div class="logo"><span>STRIKE</span><b>ZONE</b></div><div class="tag">You've been invited to an online match</div>${notice}
    <div class="namebox"><label>Your name</label><input id="nm" maxlength="16" value="${esc(name)}"></div>
    <div class="big"><button id="join" class="primary">Join match</button><button id="cancel">Cancel</button></div><div id="st" class="muted"></div></div>`, 'menu');
  $('#nm').oninput = (ev) => { name = ev.target.value.trim().slice(0, 16) || 'Player'; localStorage.setItem('sz.name', name); };
  $('#cancel').onclick = () => { history.replaceState(null, '', location.pathname); home(); };
  $('#join').onclick = () => { unlock(); joinRoom(room); $('#st').textContent = 'Connecting…'; $('#join').disabled = true; };
}
function joinRoom(room) {
  leaveNet();
  const net = new Net({
    open: () => net.send('host', { t: 'hello', name }),
    msg: (_, m) => {
      if (m.t === 'welcome') { app.myId = m.id; }
      else if (m.t === 'full') errorScreen('This room is full (10 players).');
      else if (m.t === 'lobby') { app.lobby = m.lobby; if (!app.game) lobbyScreen(); }
      else if (m.t === 'start') { const g0 = app.game; startGame({ role: 'client', cfg: m.cfg, myId: app.myId, myTeam: m.team, roster: m.roster }); }
      else if (m.t === 'bye') errorScreen('The host ended the match.');
      else if (app.game) { app.game.onNet(m); if (m.t === 'pong') net.send('host', { t: 'rtt', v: app.game.rtt }); }
    },
    close: () => errorScreen('The host left the game. The match has ended.'),
    error: (t) => errorScreen(t === 'notfound' ? 'Could not find this match. The host may have closed it.' : 'Connection problem: ' + t),
  });
  app.net = net; net.join(room);
}
// ---------- lobby (both) ----------
function lobbyScreen() {
  const L = app.lobby; if (!L) return; const isHost = app.net?.role === 'host'; const myId = isHost ? 'host' : app.myId;
  const link = L.room ? roomLink(L.room) : '';
  const col = (t) => `<div class="tcol ${t}"><h4>${TEAM_NAME[t]} <span>${L.players.filter((p) => p.team === t).length}/5</span></h4>${L.players.filter((p) => p.team === t).map((p) => `<div class="pl ${p.id === myId ? 'me' : ''}">${p.host ? '👑 ' : ''}${esc(p.name)}</div>`).join('')}${Array(Math.max(0, L.cfg.teamSize - L.players.filter((p) => p.team === t).length)).fill('<div class="pl bot">🤖 Bot</div>').join('')}<button class="jt" data-t="${t}">Join ${TEAM_NAME[t]}</button></div>`;
  const prevChat = $('#lchatin')?.value || '';
  screen(`<div class="panel wide lobby"><div class="ph"><h2>Online lobby</h2><button class="back">Leave</button></div>
    ${isHost ? `<div class="link"><input readonly id="lk" value="${esc(link)}"><button id="copy">Copy link</button></div><p class="muted">Send this link to friends (up to 10 players). Empty slots are filled with bots.</p>` : `<p class="muted">Waiting for the host to start the match…</p>`}
    <div class="cols"><div class="left"><h3>Map ${isHost ? '' : '(host picks)'}</h3>${mapPicker(L.cfg.map, isHost)}</div>
    <div class="right"><div class="teams">${col('R')}${col('G')}</div>${optionsHTML(L.cfg, isHost)}
    <div class="lchat"><div class="log">${L.chat.map((c) => c.from ? `<div><b class="${c.team}">${esc(c.from)}:</b> ${esc(c.text)}</div>` : `<div class="sys">${esc(c.text)}</div>`).join('')}</div><input id="lchatin" maxlength="120" placeholder="Chat… (Enter)"></div>
    ${isHost ? '<button id="start" class="primary">Start match</button>' : ''}</div></div></div>`, 'menu');
  const log = $('.lchat .log'); log.scrollTop = log.scrollHeight;
  const ci = $('#lchatin'); ci.value = prevChat; if (prevChat) ci.focus();
  ci.onkeydown = (e) => { if (e.key === 'Enter' && ci.value.trim()) { const t = ci.value.trim(); ci.value = ''; if (isHost) lobbyChat(name, t, L.players[0].team); else app.net.send('host', { t: 'chat', text: t }); } };
  $('.back').onclick = () => { if (isHost) app.net.broadcast({ t: 'bye' }); history.replaceState(null, '', location.pathname); home(); };
  ui.querySelectorAll('.jt').forEach((b) => (b.onclick = () => { if (isHost) { const me = L.players.find((p) => p.id === 'host'); if (L.players.filter((p) => p.team === b.dataset.t).length < 5) me.team = b.dataset.t; setup.team = me.team; saveSetup(); app.net.broadcast({ t: 'lobby', lobby: L }); lobbyScreen(); } else app.net.send('host', { t: 'team', team: b.dataset.t }); }));
  if (isHost) {
    $('#copy').onclick = () => { const i = $('#lk'); i.select(); navigator.clipboard?.writeText(i.value).catch(() => {}); $('#copy').textContent = 'Copied!'; };
    wireOpts(ui, L.cfg, () => { Object.assign(setup, L.cfg); saveSetup(); app.net.broadcast({ t: 'lobby', lobby: L }); lobbyScreen(); });
    $('#start').onclick = () => { unlock(); hostStart(); };
  }
}

// ---------- test hooks (used by the headless e2e test) ----------
window.__sz = {
  // deterministic movement probe on the real map: runs, slides, jumps out of the slide
  slideJumpProbe() { const s = app.game.sim, me = s.players.get('me'), w = s.world; let st = null;
    for (let j = 1; j < w.h - 1 && !st; j++) for (let i = w.w - 2; i > 14 && !st; i--) { let ok = true; for (let d = 0; d <= 14 && ok; d++) for (const dj of [-1, 0, 1]) if (w.type[(j + dj) * w.w + i - d] !== 0) ok = false; if (ok) st = w.center(j * w.w + i); }
    const p = { ...me, x: st[0], z: st[2], y: st[1], vx: 0, vy: 0, vz: 0, yaw: Math.PI / 2, og: true, sl: 0, slc: 0, cr: 0, pc: false, hop: false };
    const run = MK.W | MK.SPRINT, out = []; let runSp = 0;
    for (let i = 0; i < 40; i++) { mvStep(s.world, p, { k: run, yaw: p.yaw }, MDT); runSp = Math.max(runSp, Math.hypot(p.vx, p.vz)); }
    mvStep(s.world, p, { k: run | MK.CROUCH, yaw: p.yaw }, MDT); const slid = p.sl > 0, slideSp = Math.hypot(p.vx, p.vz);
    for (let i = 0; i < 6; i++) mvStep(s.world, p, { k: run | MK.CROUCH, yaw: p.yaw }, MDT);
    const y0 = p.y; for (let i = 0; i < 30; i++) { mvStep(s.world, p, { k: run | MK.CROUCH | MK.JUMP, yaw: p.yaw }, MDT); out.push({ og: p.og, sp: Math.hypot(p.vx, p.vz), dy: p.y - y0 }); }
    return { start: [st[0], st[2]], runSp, slid, slideSp, air: out.filter((o) => !o.og).length, airSp: Math.max(...out.map((o) => o.sp)), peak: Math.max(...out.map((o) => o.dy)) }; },
  game: () => app.game, sim: () => app.game?.sim, lobby: () => app.lobby, room: () => app.lobby?.room && roomLink(app.lobby.room),
  state() {
    const g = app.game; if (!g) return { screen: ui.className };
    const m = g.mv(), list = g.renderList || [];
    return { screen: ui.className, phase: g.phase, timer: g.timer, round: g.round, score: g.score, myId: g.myId, myTeam: g.myTeam, me: m && { hp: m.hp, ar: m.ar, alive: m.al, money: m.$, slot: m.sl, ammo: m.am, inv: m.inv, eye: g.eyePos() }, players: list.map((p) => ({ id: p.id, name: p.name, team: p.team, x: +p.x.toFixed(2), z: +p.z.toFixed(2), hp: p.hp, alive: p.alive })), feed: g.killLog || [], fps: g.fps, shots: g.shotCount || {}, map: g.world.map.id };
  },
  setLook(yaw, pitch = 0) { app.input.yaw = yaw; app.input.pitch = pitch; },
  aimAt(id, dy = 1.25) { const g = app.game, p = (g.renderList || []).find((q) => q.id === id); if (!p) return false; const e = g.eyePos(); const dx = p.x - e[0], dz = p.z - e[2]; app.input.yaw = Math.atan2(-dx, -dz); app.input.pitch = Math.atan2(p.y + dy - e[1], Math.hypot(dx, dz)); return true; },
  fire(on) { app.input.forceFire = !!on; },
  skipFreeze() { const s = app.game?.sim; if (s && s.phase === 'freeze') s.timer = 0.01; },
  freezeBots(on) { const s = app.game?.sim; if (s) s.frozenBots = !!on; },
  teleport(x, z, yaw) { const s = app.game?.sim, p = s?.players.get(app.game.myId); if (!p) return; p.x = x; p.z = z; p.y = s.world.ground(x, z, 5); p.vx = p.vz = 0; if (yaw != null) app.input.yaw = yaw; },
  placeBot(id, x, z, yaw = 0) { const s = app.game?.sim, p = s?.players.get(id); if (!p) return; p.x = x; p.z = z; p.y = s.world.ground(x, z, 5); p.yaw = yaw; p.vx = p.vz = 0; if (p.brain) p.brain.yaw = yaw; },
  // find an open cell with a full-height wall directly to its -z side; returns {x,z,wallFaceZ}
  wallProbe() {
    const w = app.game.world;
    for (let j = 2; j < w.h - 2; j++) for (let i = 2; i < w.w - 2; i++) {
      const k = j * w.w + i, up = (j - 1) * w.w + i;
      if (w.type[k] === 0 && w.top[up] >= 4 && w.type[(j + 1) * w.w + i] === 0 && w.type[(j + 2) * w.w + i] === 0 && w.reach[k]) return { x: (i + 0.5) * 2, z: (j + 1.5) * 2, wallFaceZ: j * 2, cell: [i, j - 1] };
    }
  },
  setup, settings,
};

// ---------- boot ----------
const mm = location.hash.match(/room=([\w-]+)/);
if (mm) joinScreen(mm[1]); else home();
addEventListener('hashchange', () => { const x = location.hash.match(/room=([\w-]+)/); if (x && !app.game) joinScreen(x[1]); });
