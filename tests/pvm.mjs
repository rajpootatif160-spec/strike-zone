import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1400, height: 700 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
for (const qs of process.argv.slice(2)) { await p.goto('http://localhost:4331/preview.html?' + qs); await p.waitForFunction(() => window.ready, null, { timeout: 120000 }); await p.waitForTimeout(300); await p.evaluate(() => window.step(20)); await p.screenshot({ path: `/workspace/fps-shots/v4dev/pvm-${qs.replace(/[^a-z0-9]+/g, '_')}.png` }); }
await b.close();
