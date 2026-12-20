// Envoie le livre privé (/root/livre) dans le bucket Supabase privé « livre ». Contenu hors dépôt (repo public).
import fs from 'fs';
const { supabase } = await import('../src/integrations/supabase.js');
const D = '/root/livre', B = 'livre';
await supabase.storage.createBucket(B, { public: false }).catch(() => {});
const up = async (path: string, file: string, type: string) => {
  const { error } = await supabase.storage.from(B).upload(path, fs.readFileSync(file), { contentType: type, upsert: true });
  console.log(error ? `❌ ${path} ${error.message}` : `✅ ${path}`);
};
const idx = JSON.parse(fs.readFileSync(`${D}/index.json`, 'utf8'));
for (const c of idx.chapitres) delete c.voix;   // le texte lu n'est utile qu'ici
fs.writeFileSync(`${D}/index-public.json`, JSON.stringify(idx));
await up('index.json', `${D}/index-public.json`, 'application/json');
await up('livre.pdf', `${D}/livre.pdf`, 'application/pdf');
for (const f of fs.readdirSync(`${D}/audio`).filter(f => f.endsWith('.mp3')).sort()) await up(`audio/${f}`, `${D}/audio/${f}`, 'audio/mpeg');
const { data } = await supabase.storage.from(B).list('audio'); console.log('audios en ligne :', data?.length);
process.exit(0);
