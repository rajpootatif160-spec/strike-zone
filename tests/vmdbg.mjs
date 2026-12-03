import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => console.log('ERR', String(e))); p.on('console', (m) => m.type() === 'error' && console.log('CE', m.text()));
await p.goto('http://localhost:4331/?q=low'); await p.click('#solo'); await p.click('#go');
await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 120000 }); await p.evaluate(() => { __sz.freezeBots(true); __sz.skipFreeze(); }); await p.waitForTimeout(3000);
console.log(await p.evaluate(() => JSON.stringify({ a: __szGame.vm.adsPos, h: __szGame.vm.hipPos, t: __szGame.vm.top, sy: __szGame.vm.swY, sx: __szGame.vm.swX, ads: __szGame.vm.ads, sw: __szGame.vm.sw, k: __szGame.vm.kick }))); console.log(await p.evaluate(() => { const vm = __szGame.vm, r = vm.root; const o = []; r.traverse((x) => { if (x.isMesh) o.push([x.name, x.visible, x.getWorldPosition(new x.position.constructor()).toArray().map((v) => +v.toFixed(3))].join(' ')); }); return JSON.stringify({ vis: r.visible, cur: vm.cur, gp: vm.gun?.position.toArray(), n: o.length, first: o.slice(0, 8), parent: r.parent?.type, scene: r.parent === __szGame.R.vmScene }); }));
await b.close();
