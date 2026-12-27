// 30/11 : voix Microsoft « Rémy » (l'ancienne voix des pubs) — gratuite, illimitée, prononce bien « Oran », « clé », « Fik ».
// node tts_edge.mjs <dossier_vo> <lignes.json>   lignes = [[k, texte, {rate, pitch}?], …] → <dossier_vo>/vo_<k>.mp3
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import fs from 'node:fs';
const [dir, file] = process.argv.slice(2);
const lines = JSON.parse(fs.readFileSync(file, 'utf8'));
for (const [id, text, tone] of lines) {
  let ok = false;
  for (let attempt = 0; attempt < 3 && !ok; attempt++) {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata('fr-FR-RemyMultilingualNeural', OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(text, { rate: tone?.rate ?? '+8%', pitch: tone?.pitch ?? '+0Hz' });
      const chunks = [];
      await new Promise((res, rej) => { audioStream.on('data', c => chunks.push(c)); audioStream.on('end', res); audioStream.on('error', rej); });
      if (!chunks.length) throw new Error('audio vide');
      fs.writeFileSync(`${dir}/vo_${id}.mp3`, Buffer.concat(chunks));
      tts.close?.(); ok = true; console.log(id, 'ok');
    } catch (e) { console.error(id, 'essai', attempt + 1, e?.message ?? e); await new Promise(r => setTimeout(r, 1500)); }
  }
  if (!ok) { console.error('ECHEC', id); process.exit(1); }
}
process.exit(0);
