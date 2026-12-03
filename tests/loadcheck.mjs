import { chromium } from 'playwright';
const U = process.env.URL; const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e))); const bad = []; p.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
await p.goto(U); await p.waitForSelector('#solo'); await p.click('#solo'); await p.waitForSelector('#go'); await p.click('#go'); await p.waitForFunction(() => __sz.state().phase === 'freeze', null, { timeout: 40000 }); await p.waitForTimeout(2500);
console.log('models', await p.evaluate(() => [...__sz.game().R.models.values()].length), 'errors', errs, 'bad', bad); await b.close();
