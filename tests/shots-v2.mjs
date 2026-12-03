import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:4319/', OUT = process.env.SHOTS || '/workspace/fps-shots/';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(URL); await p.click('#solo'); await p.click('.mapc[data-map="dune"]'); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze');
await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(1500);
const shot = (n) => p.screenshot({ path: OUT + n });
const info = await p.evaluate(() => { const s = __sz.sim(), sp = s.world.spawns.G[0]; const ids = [...s.players.values()].filter((q) => q.id !== 'me'); return { sp, R: ids.filter((q) => q.team === 'R').map((q) => q.id), G: ids.filter((q) => q.team === 'G').map((q) => q.id), mine: s.players.get('me').team }; });
const [sx, sz] = info.sp; const foe = info.mine === 'G' ? info.R : info.G, friend = info.mine === 'G' ? info.G : info.R;
// 1) enemy close-up
await p.evaluate(([sx, sz, id]) => { __sz.teleport(sx, sz, -Math.PI / 2); __sz.placeBot(id, sx + 4, sz, Math.PI / 2); __sz.setLook(-Math.PI / 2, 0.02); }, [sx, sz, foe[0]]);
await p.waitForTimeout(1200); await shot('v2-enemy-closeup.png');
// 2) both teams side by side (a friendly and an enemy next to each other)
await p.evaluate(([sx, sz, a, f]) => { __sz.placeBot(a, sx + 6, sz - 1.1, Math.PI / 2); __sz.placeBot(f, sx + 6, sz + 1.1, Math.PI / 2); __sz.setLook(-Math.PI / 2, 0.02); }, [sx, sz, foe[0], friend[0]]);
await p.waitForTimeout(1200); await shot('v2-both-teams.png');
// 3) running + shooting bot mid-fight
await p.evaluate(([sx, sz, a]) => { __sz.placeBot(a, sx + 16, sz, Math.PI / 2); __sz.freezeBots(false); __sz.setLook(-Math.PI / 2, 0.02); }, [sx, sz, foe[0]]);
let n = 0; for (let i = 0; i < 20; i++) { await p.waitForTimeout(250); const sh = await p.evaluate(() => Object.values(__sz.state().shots || {}).reduce((a, c) => a + c, 0)); if (sh > 0) { await p.waitForTimeout(150); await shot('v2-bot-running-shooting.png'); n = 1; break; } }
if (!n) await shot('v2-bot-running-shooting.png');
// 4) death animation
await p.evaluate(([sx, sz, a]) => { __sz.freezeBots(true); __sz.placeBot(a, sx + 5, sz, Math.PI / 2); __sz.setLook(-Math.PI / 2, 0.02); }, [sx, sz, foe[1]]);
await p.waitForTimeout(800);
await p.evaluate((id) => { const s = __sz.sim(), q = s.players.get(id); s.damage(q, s.players.get('me'), 999, false, 'falcon'); }, foe[1]);
await p.waitForTimeout(1300); await shot('v2-death-anim.png');
// 5) first-person viewmodel (falcon rifle) + pistol
await p.evaluate(() => { __sz.freezeBots(true); __sz.teleport(...(__sz.sim().world.spawns.G[0]), -Math.PI / 2); }); await p.waitForTimeout(500); await shot('v2-viewmodel-pistol.png');
for (const w of ['falcon', 'longbow']) { await p.evaluate((w) => { const s = __sz.sim(), q = s.players.get('me'); q.inv[1] = w; s.giveAmmo(q, w); }, w); await p.keyboard.press('Digit1'); await p.waitForTimeout(1500); await shot(`v2-viewmodel-${w}.png`); }
console.log('errors', errs); await b.close();
