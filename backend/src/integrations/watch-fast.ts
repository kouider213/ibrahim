// DZARYX SUR LA MONTRE (29/11, Kouider : « je dois pouvoir utiliser Dzaryx, FORME et le vocal parfaitement à partir de ma montre »).
// La montre passe par le même raccourci Siri « Dzaryx » (POST /api/jarvis/siri). Ici :
//  1) reconnaître la montre (champ « appareil » du raccourci = « Apple Watch », ou l'en-tête User-Agent watchOS) ;
//  2) à la salle, pendant une séance en direct : les phrases courtes de séance (« 60 kilos 12 », « suivant », « il me reste quoi »,
//     « séance finie ») vont DIRECT au coach de salle, sans passer par l'IA → réponse en moins d'une seconde, poignet levé ;
//  3) réponse raccourcie pour l'écran et le haut-parleur de la montre.

const NUM = '(\\d+(?:[.,]\\d+)?)';
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").replace(/[.!?…]+\s*$/, '').replace(/\s+/g, ' ').trim();
const n = (s: string | undefined) => (s ? Number(s.replace(',', '.')) : undefined);

/** La requête vient-elle de l'Apple Watch ? */
export function fromWatch(body: Record<string, unknown>, ua: string, query: Record<string, unknown> = {}): boolean {
  const v = [body['appareil'], body['device'], body['src'], body['modele'], body['model'], query['src']].map(x => String(x ?? '')).join(' ');
  return /watch|montre/i.test(v) || /watch ?os|apple ?watch/i.test(ua);
}

/** Phrase de séance reconnue → op du coach de salle (gym-live liveTool). */
export function parseGymPhrase(raw: string): Record<string, unknown> | null {
  const t = norm(raw);
  if (t.length > 70) return null;
  if (/\b(seance|entrainement|muscu) (finie|terminee|fini)\b|\bj'ai fini (la|ma) seance\b|\bfin de (la )?seance\b/.test(t)) return { op: 'stop' };
  if (/\bcardio (fini|termine|fait)\b/.test(t)) return { op: 'cardio_done' };
  if (/\b(machine (est )?prise|je passe (cet|l')exercice|passe (cet|l')exercice|on saute)\b/.test(t)) return { op: 'skip' };
  if (/\b(exercice suivant|suivant|j'ai fini (cet|l')exercice|exercice (fini|termine))\b/.test(t) && !/\d/.test(t)) return { op: 'next' };
  if (/\b(il me reste quoi|qu'est-ce qu'il me reste|c'est quoi (la suite|apres)|prochain exercice|ou j'en suis|il reste combien)\b/.test(t)) return { op: 'status' };
  // « 60 kilos 12 », « 60 kg 12 reps », « 12 reps à 60 », « 12 fois 60 kilos », « 3 séries de 10 à 40 kg »
  let m = new RegExp(`^(?:serie )?${NUM} ?(?:kg|kilos?|kilogrammes?)\\b[ ,]*(?:et |pour |x |fois )?(\\d{1,2})(?: ?(?:reps?|repetitions?|fois))?$`).exec(t);
  if (m) return { op: 'set', kg: n(m[1]), reps: n(m[2]) };
  m = new RegExp(`^(?:serie )?(\\d{1,2}) ?(?:reps?|repetitions?|fois)\\b[ ,]*(?:a |avec |de )?${NUM}(?: ?(?:kg|kilos?))?$`).exec(t);
  if (m) return { op: 'set', reps: n(m[1]), kg: n(m[2]) };
  m = new RegExp(`^(\\d) series? de (\\d{1,2})(?: ?(?:reps?|repetitions?))? (?:a|avec) ${NUM} ?(?:kg|kilos?)?$`).exec(t);
  if (m) return { op: 'set', sets: n(m[1]), reps: n(m[2]), kg: n(m[3]) };
  if (/^(serie (faite|finie|terminee)|j'ai fait (ma|la|une) serie|serie)$/.test(t)) return { op: 'set' };
  return null;
}

/** Texte du coach → phrase à dire (sans emojis, sans consignes entre crochets). */
export function toSpeech(txt: string, max = 260): string {
  const clean = txt.replace(/\[[^\]]*\]/g, '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu, '')
    .replace(/[*_#`>|]/g, '').replace(/\bKouider\b/gi, 'Kwider').split('\n').map(l => l.trim()).filter(Boolean).join('. ').replace(/\.\s*\./g, '.').replace(/\s{2,}/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return (end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`).trim();
}

/** Séance en cours + phrase de séance → réponse immédiate, sans IA. null = pas pour nous. */
export async function gymFast(text: string, watch: boolean): Promise<{ say: string; listen?: boolean } | null> {
  const op = parseGymPhrase(text);
  if (!op) return null;
  const g = await import('./gym-live.js');
  if (!(await g.liveActive())) return null;   // pas de séance en direct : le cerveau gère (il peut démarrer la séance)
  const out = await g.liveTool(op);
  console.log(`[watch] salle ${String(op['op'])}${watch ? ' (montre)' : ''} en direct, sans IA`);
  // pas de micro rouvert : il est entre deux séries, il relève le poignet quand il veut
  return { say: toSpeech(out, watch ? 220 : 320) };
}
