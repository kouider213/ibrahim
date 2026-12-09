const { chromium } = require('./node_modules/playwright-core');
const fs = require('fs');
const FPS = 30, DUR = Number(process.argv[2] || 34.0), only = process.argv[3] ? process.argv[3].split(',').map(Number) : null;
const OUT = process.env.OUT || (only ? '.' : 'out');
const memAvail = () => { const m = fs.readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/); return m ? +m[1] / 1024 : 99999; };
const frameFile = (f) => only ? `${OUT}/test_${String(f).replace('.', '_')}.jpg` : `${OUT}/${String(f).padStart(5, '0')}.jpg`;

async function open() {
  // 09/12 : Chrome lancé sans bus D-Bus de session → il ne se range plus dans le « scope » systemd de l'utilisateur,
  // qui était tué à la déconnexion SSH (pub « POV Arrivée Aéroport Oran » coupée à 739/1134 images).
  const env = { ...process.env }; delete env.DBUS_SESSION_BUS_ADDRESS;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', env, args: ['--no-sandbox', '--allow-file-access-from-files', '--disable-dev-shm-usage'] });
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.goto('file://' + __dirname + '/' + (process.env.HTML || 'comp_built.html'), { waitUntil: 'networkidle' });
  console.log('preloaded', await p.evaluate(() => window.preload()));
  return { b, p };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const frames = only ?? [...Array(Math.round(DUR * FPS)).keys()].slice(Number(process.env.START || 0));
  const t0 = Date.now();
  let k = 0, fails = 0, s = null;
  while (k < frames.length) {
    try {
      if (!s) s = await open();
      const f = frames[k];
      // reprise : une image déjà faite (essai précédent) est sautée
      if (!only && fs.existsSync(frameFile(f)) && fs.statSync(frameFile(f)).size > 1000) { k++; continue; }
      if (k % 20 === 0) { let warned = false; while (memAvail() < 2000) { if (!warned) { console.log('PAUSE mémoire', Math.round(memAvail()), 'Mo'); warned = true; } await new Promise(r => setTimeout(r, 15000)); } }
      const t = only ? f : f / FPS;
      await s.p.evaluate(t => window.render(t), t);
      await s.p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await s.p.screenshot({ path: frameFile(f), type: 'jpeg', quality: 90 });
      if (k % 100 === 0) console.log(k, ((Date.now() - t0) / 1000).toFixed(0) + 's');
      k++;
    } catch (e) {
      fails++;
      console.log('CHROME TOMBÉ image', frames[k], 'essai', fails, String(e.message || e).slice(0, 200));
      try { await s?.b.close(); } catch {}
      s = null;
      if (fails > 4) { console.log('ABANDON après 5 plantages'); process.exit(2); }
      await new Promise(r => setTimeout(r, 5000));
    }
  }
  try { await s?.b.close(); } catch {}
})();
