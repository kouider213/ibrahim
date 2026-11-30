const { chromium } = require('./node_modules/playwright-core');
const fs = require('fs');
const FPS = 30, DUR = Number(process.argv[2] || 34.0), only = process.argv[3] ? process.argv[3].split(',').map(Number) : null;
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.goto('file://' + __dirname + '/' + (process.env.HTML || 'comp_built.html'), { waitUntil: 'networkidle' });
  console.log('preloaded', await p.evaluate(() => window.preload()));
  fs.mkdirSync(process.env.OUT || 'out', { recursive: true });
  const frames = only ?? [...Array(Math.round(DUR * FPS)).keys()].slice(Number(process.env.START||0));
  const t0 = Date.now();
  const memAvail = () => { const m = fs.readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/); return m ? +m[1] / 1024 : 99999; };
  for (const [k, f] of frames.entries()) {
    if (k % 20 === 0) { let warned = false; while (memAvail() < 2000) { if (!warned) { console.log('PAUSE mémoire', Math.round(memAvail()), 'Mo'); warned = true; } await new Promise(r => setTimeout(r, 15000)); } }
    const t = only ? f : f / FPS;
    await p.evaluate(t => window.render(t), t);
    await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await p.screenshot({ path: only ? `${process.env.OUT || '.'}/test_${String(t).replace('.', '_')}.jpg` : `${process.env.OUT || 'out'}/${String(f).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 });
    if (k % 100 === 0) console.log(k, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  await b.close();
})();
