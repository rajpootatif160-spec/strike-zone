// Headless end-to-end test (Chromium + SwiftShader WebGL).  URL=<site> node tests/e2e.mjs
import { chromium } from 'playwright';
import fs from 'fs';
const URL = process.env.URL || 'http://localhost:4319/';
const SHOTS = process.env.SHOTS || '/workspace/fps-shots/';
fs.mkdirSync(SHOTS, { recursive: true });
const log = (...a) => console.log('[e2e]', ...a);
const results = []; const ok = (name, cond, extra = '') => { results.push([name, !!cond]); log(cond ? 'PASS' : 'FAIL', name, typeof extra === 'string' ? extra : JSON.stringify(extra)); };
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];
const watch = (p, tag) => { p.on('pageerror', (e) => errs.push(tag + ' pageerror: ' + e)); p.on('console', (m) => { if (m.type() === 'error') log(tag, 'console.error:', m.text()); }); };
const S = (p) => p.evaluate(() => __sz.state());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function pulseFire(p, n, aimId, gap = 210, stop) { for (let i = 0; i < n; i++) { if (aimId) await p.evaluate((id) => __sz.aimAt(id), aimId); await p.evaluate(() => __sz.fire(true)); await wait(70); await p.evaluate(() => __sz.fire(false)); await wait(gap); if (stop && await stop()) return i + 1; } return n; }

/* ================= SOLO ================= */
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 760 } }); const p = await ctx.newPage(); watch(p, 'solo');
  await p.goto(URL, { waitUntil: 'load' }); await p.waitForSelector('#solo');
  await p.fill('#nm', 'Atif'); await p.waitForTimeout(300);
  await p.screenshot({ path: SHOTS + '01-main-menu.png' });
  ok('page loaded (main menu visible)', await p.isVisible('#solo'));
  await p.click('#solo'); await p.waitForSelector('#go');
  await p.click('.mapc[data-map="dune"]'); await p.click('.chips[data-key="mode"] .chip[data-v="elim"]'); await p.click('.chips[data-key="difficulty"] .chip[data-v="normal"]'); await p.click('.chips[data-key="team"] .chip[data-v="G"]'); await p.click('.chips[data-key="toWin"] .chip[data-v="8"]');
  const nMaps = await p.locator('.mapc').count(); ok('map picker lists maps', nMaps >= 10, `${nMaps} maps`);
  await p.screenshot({ path: SHOTS + '02-map-picker.png' });
  await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 20000 });
  let st = await S(p); ok('solo match started 5v5 in buy phase', st.players.length === 10 && st.phase === 'freeze', { players: st.players.length, phase: st.phase, money: st.me.money });
  // shop
  await p.keyboard.press('KeyB'); await p.waitForSelector('#buy.show'); await p.waitForTimeout(300); await p.screenshot({ path: SHOTS + '03-shop-buy-phase.png' });
  await p.click('#buy .item[data-id="kevlar"]'); await p.waitForTimeout(300);
  st = await S(p); ok('shop: bought Kevlar during buy phase', st.me.ar === 100 && st.me.money === 150, { armor: st.me.ar, money: st.me.money });
  await p.keyboard.press('KeyB');
  const botBuys = await p.evaluate(() => [...__sz.sim().players.values()].filter((q) => q.bot).map((q) => ({ n: q.name, armor: q.armor, inv: q.inv[1] || q.inv[2], $: q.money })));
  ok('bots bought gear', botBuys.some((x) => x.armor > 0 || x.inv !== 'p9'), botBuys.slice(0, 3));
  await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForFunction(() => __sz.state().phase === 'live');
  // wall collision
  const probe = await p.evaluate(() => __sz.wallProbe());
  await p.evaluate((pr) => __sz.teleport(pr.x, pr.z, 0), probe); await p.waitForTimeout(200);
  const z0 = (await S(p)).me.eye[2];
  await p.keyboard.down('KeyW'); let minZ = 1e9; for (let i = 0; i < 15; i++) { await p.waitForTimeout(100); minZ = Math.min(minZ, (await S(p)).me.eye[2]); } await p.keyboard.up('KeyW');
  const z1 = (await S(p)).me.eye[2];
  ok('local player moved with W key', z0 - z1 > 0.8, { z0: +z0.toFixed(2), z1: +z1.toFixed(2) });
  ok('wall collision: player stopped at the wall face (radius 0.38)', minZ >= probe.wallFaceZ + 0.36, { wallFaceZ: probe.wallFaceZ, closestZ: +minZ.toFixed(3), wallCell: probe.cell });
  // bot in view, damage + kill
  const setupShot = await p.evaluate(() => {
    const s = __sz.sim(), w = s.world; const pts = [...w.spawns.G].sort((a, b) => a[1] - b[1] || a[0] - b[0]); const row = pts.filter((q) => q[1] === pts[pts.length - 1][1]);
    const a = row[0], bpt = row[row.length - 1]; const bot = [...s.players.values()].find((q) => q.team === 'R' && q.alive);
    __sz.teleport(a[0], a[1], -Math.PI / 2); __sz.placeBot(bot.id, bpt[0], bpt[1], Math.PI / 2); return { bot: bot.id, name: bot.name, dist: bpt[0] - a[0] };
  });
  await p.waitForTimeout(300); await p.evaluate((id) => __sz.aimAt(id), setupShot.bot); await p.waitForTimeout(600);
  await p.screenshot({ path: SHOTS + '04-ingame-hud-bot-in-view.png' });
  const hp0 = (await S(p)).players.find((q) => q.id === setupShot.bot).hp;
  await pulseFire(p, 2, setupShot.bot); await p.waitForTimeout(200);
  const hp1 = (await S(p)).players.find((q) => q.id === setupShot.bot).hp;
  ok('firing reduces a bot\'s health', hp1 < hp0, { bot: setupShot.name, distM: setupShot.dist, hpBefore: hp0, hpAfter: hp1 });
  await pulseFire(p, 30, setupShot.bot, 210, async () => !(await S(p)).players.find((q) => q.id === setupShot.bot).alive);
  await p.waitForTimeout(400);
  st = await S(p); const kf = st.feed.find((k) => k.to === setupShot.name);
  ok('bot killed and kill appears in kill feed', !!kf && kf.by === 'Atif', { feed: st.feed, killFeedDom: await p.textContent('#feed') });
  await p.screenshot({ path: SHOTS + '05-killfeed-after-kill.png' });
  // bots move and shoot
  await p.evaluate(() => __sz.freezeBots(false));
  const pos0 = Object.fromEntries((await S(p)).players.filter((q) => q.id !== 'me').map((q) => [q.id, [q.x, q.z]]));
  let botShots = 0, moved = 0; const t0 = Date.now(); let shotShot = false;
  while (Date.now() - t0 < 60000) {
    await p.waitForTimeout(1000); st = await S(p);
    botShots = Object.entries(st.shots).filter(([id]) => id !== 'me').reduce((a, [, n]) => a + n, 0);
    moved = st.players.filter((q) => pos0[q.id] && Math.hypot(q.x - pos0[q.id][0], q.z - pos0[q.id][1]) > 3).length;
    if (botShots > 0 && !shotShot) { shotShot = true; }
    if (moved >= 4 && botShots >= 5) break;
  }
  ok('bots navigate (moved > 3 m)', moved >= 4, `${moved} bots moved`);
  ok('bots shoot', botShots >= 5, { botShots, feed: st.feed.length + ' kills so far', elapsedS: Math.round((Date.now() - t0) / 1000) });
  await p.screenshot({ path: SHOTS + '06-bots-in-action.png' });
  await p.keyboard.down('Tab'); await p.waitForTimeout(400); await p.screenshot({ path: SHOTS + '07-scoreboard-tab.png' });
  ok('Tab scoreboard shows both teams', (await p.textContent('#sb')).includes('Raiders') && (await p.textContent('#sb')).includes('Guardians'));
  await p.keyboard.up('Tab');
  // drive to match end: Guardians on match point, then eliminate the remaining Raiders through the normal damage path
  await p.evaluate(() => { const s = __sz.sim(); s.score.G = s.cfg.toWin - 1; });
  await p.waitForFunction(() => __sz.state().phase === 'live' || __sz.state().phase === 'post', null, { timeout: 30000 });
  await p.evaluate(() => { const s = __sz.sim(); if (s.phase !== 'live') return; const me = s.players.get('me'); for (const q of s.players.values()) if (q.team === 'R' && q.alive) { q.protectT = 0; s.damage(q, me.alive ? me : [...s.players.values()].find((x) => x.team === 'G'), 500, true, 'falcon', 1); } });
  await p.waitForSelector('.end', { timeout: 30000 }); await p.waitForTimeout(500);
  await p.screenshot({ path: SHOTS + '08-match-end-scoreboard.png' });
  const endTxt = await p.textContent('.end');
  ok('match end screen with K/D + headshots', /VICTORY|DEFEAT|DRAW/.test(endTxt) && endTxt.includes('K/D') && endTxt.includes('HS'), endTxt.slice(0, 90));
  await ctx.close();
}

/* ================= MULTIPLAYER ================= */
{
  const cA = await b.newContext({ viewport: { width: 1280, height: 800 } }), cB = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const A = await cA.newPage(), B = await cB.newPage(); watch(A, 'host'); watch(B, 'guest');
  await A.goto(URL); await A.waitForSelector('#host'); await A.fill('#nm', 'AtifHost'); await A.click('#host');
  await A.waitForSelector('#lk', { timeout: 45000 }); const link = await A.inputValue('#lk'); log('share link:', link);
  ok('host created room with share link', /#room=strikezone-/.test(link), link);
  await B.goto(link); await B.waitForSelector('#join'); await B.fill('#nm', 'Friend'); await B.click('#join');
  await B.waitForSelector('.lobby', { timeout: 45000 });
  await A.waitForFunction(() => __sz.lobby().players.length === 2, null, { timeout: 30000 });
  await A.click('.jt[data-t="G"]'); await B.click('.jt[data-t="R"]');
  await A.waitForFunction(() => __sz.lobby().players.find((p) => p.name === 'Friend')?.team === 'R', null, { timeout: 15000 });
  await A.fill('#lchatin', 'hi friend'); await A.press('#lchatin', 'Enter'); await A.waitForTimeout(800);
  await A.evaluate(() => { document.activeElement?.blur(); document.querySelector('#ui').scrollTop = 0; }); await B.evaluate(() => { document.querySelector('#ui').scrollTop = 0; }); await A.screenshot({ path: SHOTS + '09-multiplayer-lobby-host.png' }); await B.screenshot({ path: SHOTS + '09b-multiplayer-lobby-guest.png' });
  ok('guest joined lobby through share link; teams picked; lobby chat', (await B.textContent('.lobby')).includes('AtifHost') && (await B.textContent('.lchat')).includes('hi friend'), await A.evaluate(() => __sz.lobby().players.map((p) => p.name + ':' + p.team)));
  const guestId = await A.evaluate(() => __sz.lobby().players.find((p) => p.name === 'Friend').id);
  await A.click('#start');
  await A.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 20000 });
  await B.waitForFunction(() => __sz.state().phase === 'freeze' && !!__sz.state().me, null, { timeout: 30000 });
  ok('both clients in the match', true, { host: (await S(A)).players.length + ' players', guestSees: (await S(B)).players.length + ' players' });
  await A.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); });
  await B.waitForFunction(() => __sz.state().phase === 'live', null, { timeout: 15000 });
  const place = async () => { await A.evaluate((gid) => { const s = __sz.sim(), w = s.world; const pts = [...w.spawns.G].sort((a, b) => a[1] - b[1] || a[0] - b[0]); const row = pts.filter((q) => q[1] === pts[pts.length - 1][1]); const a = row[0], c = row[row.length - 1]; __sz.teleport(a[0], a[1], -Math.PI / 2); __sz.placeBot(gid, c[0], c[1], Math.PI / 2); for (const q of s.players.values()) if (q.bot) { q.x = 4 + Math.random(); q.z = 4; } }, guestId); await wait(800); };
  await place();
  await B.evaluate(() => __sz.aimAt('host')); await A.evaluate((g) => __sz.aimAt(g), guestId); await wait(600);
  // position sync: guest moves (W), host sees it; host strafes (D), guest sees it
  const gOnHost0 = (await S(A)).players.find((q) => q.id === guestId), hOnGuest0 = (await S(B)).players.find((q) => q.id === 'host');
  await B.keyboard.down('KeyW'); await wait(1000); await B.keyboard.up('KeyW');
  await A.keyboard.down('KeyD'); await wait(1000); await A.keyboard.up('KeyD'); await wait(600);
  const gOnHost1 = (await S(A)).players.find((q) => q.id === guestId), hOnGuest1 = (await S(B)).players.find((q) => q.id === 'host');
  const gPred = (await S(B)).me.eye, hSelf = (await S(A)).me.eye;
  const dG = Math.hypot(gOnHost1.x - gOnHost0.x, gOnHost1.z - gOnHost0.z), dH = Math.hypot(hOnGuest1.x - hOnGuest0.x, hOnGuest1.z - hOnGuest0.z);
  ok('position sync: host sees guest move', dG > 1.5, { guestMovedOnHostM: +dG.toFixed(2), guestOwnPredicted: gPred.map((v) => +v.toFixed(2)), hostSees: [gOnHost1.x, gOnHost1.z] });
  ok('position sync: guest sees host move', dH > 1.5, { hostMovedOnGuestM: +dH.toFixed(2), hostSelf: hSelf.map((v) => +v.toFixed(2)), guestSees: [hOnGuest1.x, hOnGuest1.z] });
  await B.screenshot({ path: SHOTS + '10-two-player-guest-view.png' }); await A.screenshot({ path: SHOTS + '10b-two-player-host-view.png' });
  // hits both ways
  await place();
  const hostHp0 = (await S(A)).me.hp;
  await pulseFire(B, 8, 'host', 230, async () => (await S(A)).me.hp < hostHp0); await wait(500);
  const hostHp1 = (await S(A)).me.hp, guestShots = (await S(A)).shots[guestId] || 0;
  ok('guest shoots host: hit registers on host', hostHp1 < hostHp0, { hostHpBefore: hostHp0, hostHpAfter: hostHp1, guestShotsSeenByHost: guestShots });
  const gHp0 = (await S(B)).me.hp;
  await pulseFire(A, 8, guestId, 230, async () => (await S(B)).me.hp < gHp0); await wait(600);
  const gHp1 = (await S(B)).me.hp;
  ok('host shoots guest: hit registers on guest', gHp1 < gHp0, { guestHpBefore: gHp0, guestHpAfter: gHp1, guestFeed: (await S(B)).feed });
  await B.screenshot({ path: SHOTS + '11-guest-after-hits.png' });
  // in-game chat guest -> host
  await B.keyboard.press('Enter'); await B.waitForTimeout(200); await B.keyboard.type('gg wp'); await B.keyboard.press('Enter'); await A.waitForTimeout(1200);
  ok('in-game chat guest -> host', (await A.textContent('#chatlog')).includes('gg wp'), await A.textContent('#chatlog'));
  // host leaves -> guest gets a message
  await A.keyboard.press('Escape'); await A.waitForSelector('#quit'); await A.click('#quit');
  await B.waitForFunction(() => /host (ended|left)/i.test(document.querySelector('#ui')?.textContent || ''), null, { timeout: 20000 });
  ok('host leaving shows a message to the guest', true, await B.textContent('#ui .panel'));
  await B.screenshot({ path: SHOTS + '12-host-left-message.png' });
  await cA.close(); await cB.close();
}
await b.close();
ok('0 page errors', errs.length === 0, errs.join(' | ') || 'none');
const failed = results.filter((r) => !r[1]);
log(`SUMMARY: ${results.length - failed.length}/${results.length} passed${failed.length ? ' · FAILED: ' + failed.map((f) => f[0]).join('; ') : ''}`);
process.exit(failed.length ? 1 : 0);
