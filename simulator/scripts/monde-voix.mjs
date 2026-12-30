// Fabrique les voix de « Mon monde » (gratuit, voix neuronales Microsoft). Usage : npx tsx scripts/monde-voix.mjs [clé…]
// Ne refait que ce qui manque, sauf si des clés sont données.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { allLines } from '../src/monde/words.ts';
const { MsEdgeTTS, OUTPUT_FORMAT } = createRequire(new URL('../../backend/package.json', import.meta.url))('msedge-tts');
const VOICE = { fr: 'fr-FR-VivienneMultilingualNeural', dz: 'ar-DZ-AminaNeural' }, only = process.argv.slice(2);
const jobs = [];
for (const [k, [fr, dz]] of Object.entries(allLines())) for (const [l, t] of [['fr', fr], ['dz', dz]]) {
  const f = new URL(`../public/monde/v/${l}/${k}.mp3`, import.meta.url).pathname;
  if (t && (only.length ? only.includes(k) : !fs.existsSync(f))) jobs.push({ l, t, f });
}
console.log(jobs.length, 'voix à faire');
let bad = 0;
async function one(j) {
  for (let i = 0; i < 4; i++) try {
    const tts = new MsEdgeTTS(); await tts.setMetadata(VOICE[j.l], OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(j.t, { rate: j.l === 'fr' ? '-12%' : '-14%', pitch: j.l === 'fr' ? '+8%' : '+4%' });
    const ch = []; await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('timeout')), 20000); audioStream.on('data', c => ch.push(c)); audioStream.on('end', () => { clearTimeout(t); ok(); }); audioStream.on('error', no); });
    try { tts.close(); } catch { /* */ }
    const b = Buffer.concat(ch); if (b.length < 1500) throw new Error('vide');
    fs.writeFileSync(j.f + '.tmp', b);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', j.f + '.tmp', '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.06,loudnorm=I=-16:TP=-1.5', '-ar', '24000', '-ac', '1', '-b:a', '40k', j.f]);
    fs.unlinkSync(j.f + '.tmp'); return;
  } catch (e) { if (i === 3) { bad++; console.log('KO', j.f, e.message); } await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
}
await Promise.all(Array.from({ length: 5 }, async () => { for (let j; (j = jobs.shift());) await one(j); }));
console.log('fini, échecs :', bad); process.exit(0);
