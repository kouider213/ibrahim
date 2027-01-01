/**
 * CE QU'UN AMI PROCHE AURAIT EN TÊTE AVANT DE PARLER (31/12).
 * La Conscience voyait l'agenda, les clients et le GPS, mais ni ses souvenirs, ni sa maladie, ni son cap, ni ses repas, ni ses séances à venir :
 * ses messages étaient justes mais génériques, et il ne répondait plus. Ici : tout ce contexte en un seul bloc, puis le contrôle
 * « deux faits vrais reliés » fait par le code (une phrase sans lien vérifié n'est pas envoyée).
 */
import { kvJson } from './ai-util.js';
import { localNow } from './morning-routine.js';

const flat = (t: string): string => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export interface Vue { annee: string | null; sante: string | null; souvenirs: string[]; a_redemander: string[]; son_cap: string | null; seances_a_venir: string | null; repas_prevus: string | null; habitudes_mesurees: string | null }
/** `snap` sert à choisir les bons souvenirs : ceux qui parlent des gens, lieux et sujets présents MAINTENANT. */
export async function lifeView(snap: Record<string, unknown>, sick: boolean): Promise<Vue> {
  const topics = [snap['agenda_4h'], snap['whatsapp_en_attente'], snap['promesses_dues'], snap['kouider_a_dit_2h'], snap['locations_aujourdhui_demain'], snap['pistes_business'], snap['vols_24h']].flat().filter(Boolean).join(' . ').slice(0, 1500);
  const safe = <T>(p: Promise<T>, d: T) => p.catch(() => d);
  const [mem, suites, cap, menu, habits, legs, annee] = await Promise.all([
    topics ? safe(import('../conversation/memory-selector.js').then(m => m.buildMemoryContext(topics, 450)), null) : null,
    safe(kvJson<Array<{ question?: string; le?: string }>>('perso:suites', []), []),
    safe(import('./prime.js').then(m => m.primeLine()), ''),
    safe(import('./forme-menu.js').then(m => m.menuLine()), ''),
    safe(import('./appris.js').then(m => m.learnedLine()), ''),
    safe(import('./sport-coach.js').then(m => m.legPlanText()), ''),
    safe(import('./nouvelle-annee.js').then(m => m.yearLine()), ''),
  ]);
  const t = localNow().date;
  return {
    annee: annee || null,
    sante: sick ? 'MALADE en ce moment (il l\'a dit) : repos, zéro reproche, zéro objectif' : null,
    souvenirs: (mem?.entries ?? []).map(e => e.content).filter(c => !/^Appel du/i.test(c)).slice(0, 8),   // résumés d'appels anciens = « à faire » déjà réglés
    a_redemander: (Array.isArray(suites) ? suites : []).filter(s => s?.question && String(s.le ?? '') <= t).map(s => `${s.question} (depuis le ${s.le})`).slice(0, 3),
    son_cap: sick ? null : cap.slice(0, 420) || null,
    seances_a_venir: sick ? null : legs || null, repas_prevus: menu || null, habitudes_mesurees: habits.slice(0, 500) || null,
  };
}

/** Preuves citées par le modèle, vraiment présentes dans ce qu'il a vu, et différentes entre elles. */
export function provenLinks(proofs: unknown, seen: string): string[] {
  const hay = ` ${flat(seen)} `, out: string[] = [];
  for (const p of Array.isArray(proofs) ? proofs : []) {
    const q = flat(String(p)); if (q.length < 8 || !hay.includes(q)) continue;
    if (!out.some(o => o.includes(q) || q.includes(o))) out.push(q);
  }
  return out;
}
/** Un chiffre annoncé (montant, heure, quantité) qui n'existe nulle part dans ce qu'il a vu = inventé. Les durées « dans 20 min » se calculent. */
export function inventedNumber(text: string, seen: string): string | null {
  const src = seen.replace(/[\s\u202f\u00a0](?=\d{3}\b)/g, '');
  const nums = new Set((src.match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => String(Number(n.replace(',', '.')))));
  const t = text.replace(/[\s\u202f\u00a0](?=\d{3}\b)/g, '').replace(/\b(dans|environ|~|il y a)\s*\d+\s*(min|minutes?|h|heures?|jours?)\b/gi, ' ').replace(/\b\d{1,2}\s*(?:à|-)?\s*\d{0,2}\s*min(utes?)?\b/gi, ' ');
  for (const m of t.match(/\d+(?:[.,]\d+)?/g) ?? []) { const v = String(Number(m.replace(',', '.'))); if (Number(v) > 3 && !nums.has(v)) return m; }
  return null;
}
/** Pourquoi se taire (null = il peut parler). Les urgences (3) passent toujours : elles ont leurs propres contrôles. */
export function notWorthIt(o: { kind: string; text: string; preuves?: unknown }, seen: string): string | null {
  const need = /nouvelles|suite/i.test(o.kind) ? 1 : 2, links = provenLinks(o.preuves, seen);
  if (links.length < need) return `rien de relié (${links.length}/${need})`;
  const n = inventedNumber(o.text, seen); return n ? `chiffre introuvable : ${n}` : null;
}
export const VUE_RULES = `TU LE CONNAIS : « vie » contient ce qu'il t'a déjà dit (souvenirs, avec la date), ce que tu dois lui redemander, son cap, ses repas et ses habitudes mesurées. Sers-t'en comme un proche : relie ce qui se passe MAINTENANT à ce que tu sais de lui, et propose l'aide exacte (« je m'en occupe ? »). `
  + `Un souvenir ancien n'est pas une nouvelle : ne le présente jamais comme un événement du jour. S'il refuse quelque chose dans un souvenir, ne le propose pas. a_redemander : s'il est libre, prends la suite avec UNE question simple (kind "suite"). `
  + `Obligatoire : "preuves" = 2 extraits EXACTS (4 à 12 mots recopiés tels quels) de deux informations DIFFÉRENTES que tu relies (1 seul pour "nouvelles" et "suite"). Pas deux infos à relier → speak:false. Aucun chiffre qui n'est pas écrit dans les données. `;
