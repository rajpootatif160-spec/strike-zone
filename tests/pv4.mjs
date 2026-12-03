import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1400, height: 700 } });
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('CERR', m.text()));
for (const [name, qs] of JSON.parse(process.argv[2])) {
  await p.goto('http://localhost:4331/preview.html?' + qs); await p.waitForFunction(() => window.ready, null, { timeout: 120000 });
  await p.evaluate(() => window.step(40)); if (name === 'info') console.log(JSON.stringify(await p.evaluate(() => window.info())));
  await p.screenshot({ path: `/workspace/fps-shots/v4dev/${name}.png`, timeout: 120000 });
}
await b.close();
