// PAGE MÉMOIRE (30/12/2026) : « je veux pouvoir corriger, consulter et supprimer les informations mémorisées, et savoir exactement ce qui est connecté ».
// Un souvenir retiré ou corrigé n'est plus jamais lu ; l'ancienne version est gardée hors service, donc une erreur se rattrape.
import { supabase } from './supabase.js';
import { kvJson, kvPut } from './ai-util.js';
import { clean } from '../conversation/memory-selector.js';
import { writeMemory } from '../orchestrator/memory-engine.js';

export interface Fact { id: string; text: string; group: string; at: string; sure: 'sûr' | 'ancien' }
const GROUP: Record<string, string> = { identity: 'Toi', habit: 'Tes habitudes', routine: 'Tes habitudes', preference: 'Tes goûts et tes règles', goal: 'Tes objectifs', family: 'Ta famille', business: 'FIK et tes affaires', vehicle: 'FIK et tes affaires', client: 'FIK et tes affaires', finance: 'Ton argent', health: 'Toi', learning: 'Tes goûts et tes règles', general: 'Le reste' };
export const ORDER = ['Toi', 'Ta famille', 'Tes objectifs', 'Tes goûts et tes règles', 'Tes habitudes', 'FIK et tes affaires', 'Ton argent', 'Le reste'];
const DATED = /\s*\(dit le \d{2}\/\d{2}\/\d{4}\)\s*$/;
export const toFact = (r: { id: string; key: string; value: string; domain: string; updated_at: string }, now = Date.now()): Fact => {
  const k = clean(r.key), said = /\(dit le (\d{2})\/(\d{2})\/(\d{4})\)\s*$/.exec(r.value), at = said ? `${said[3]}-${said[2]}-${said[1]}` : r.updated_at.slice(0, 10), v = r.value.replace(DATED, '').trim();
  return { id: r.id, text: k && v.length < 60 ? `${k[0]!.toUpperCase()}${k.slice(1)} : ${v}` : v, group: GROUP[r.domain] ?? 'Le reste', at, sure: now - Date.parse(at) > 150 * 86_400_000 ? 'ancien' : 'sûr' };
};

interface Link { id: string; name: string; reads: string; does: string; asks: string; watch?: string }
export const LINKS: Link[] = [
  { id: 'telegram', name: 'Telegram', watch: 'telegram', reads: 'Ce que tu lui écris, tes vocaux, tes photos et vidéos', does: 'Te répond, t’appelle, t’envoie des fichiers', asks: 'Rien : c’est ta conversation privée' },
  { id: 'whatsapp', name: 'WhatsApp Business', watch: 'whatsapp', reads: 'Les messages des clients FIK', does: 'Répond aux questions simples des clients', asks: 'Réservation, prix spécial, « êtes-vous un robot ? », tout cas délicat' },
  { id: 'gmail', name: 'Tes mails', watch: 'gmail', reads: 'Gmail et contact@fikconciergerie.com', does: 'Trie, résume, prépare des réponses', asks: 'Chaque nouvel envoi que tu lui demandes de préparer' },
  { id: 'agenda', name: 'Agenda FIK', watch: 'agenda', reads: 'L’agenda FIK, jamais ton agenda perso', does: 'Écrit locations, séances, rendez-vous et rappels', asks: 'Rien : tu peux tout déplacer ensuite' },
  { id: 'tiktok', name: 'TikTok', watch: 'cloudpc', reads: 'Tes statistiques, les commentaires et messages FIK', does: 'Répond aux clients, propose des vidéos', asks: 'Chaque vidéo avant de la publier' },
  { id: 'sante', name: 'iPhone et montre', reads: 'Pas, sommeil, cœur, dépenses, poids', does: 'Remplit FORME, adapte tes conseils', asks: 'Il ne change jamais un traitement ni une dose' },
  { id: 'site', name: 'Site fikconciergerie.com', reads: 'Demandes, visites, réservations', does: 'Prépare des textes et des photos', asks: 'Publier un article, ouvrir une ville' },
  { id: 'cloudpc', name: 'Ordinateur en ligne', watch: 'cloudpc', reads: 'Ses propres pages web', does: 'Recherches, WhatsApp et TikTok ouverts jour et nuit', asks: 'Tout paiement ou inscription' },
  { id: 'ia', name: 'Les intelligences artificielles', reads: 'Ta question et ce qu’il faut pour y répondre (services extérieurs, gratuits pour la plupart)', does: 'Écrivent la réponse, lisent photos et vocaux', asks: 'Modifier son propre code : toujours avec ton oui' },
];
export async function memoryView() {
  const [{ data, error }, suites, watch, sync, learned] = await Promise.all([
    supabase.from('memory_facts').select('id,key,value,domain,updated_at').eq('user_id', 'kouider').eq('is_current', true).order('updated_at', { ascending: false }).limit(400),
    kvJson<Array<{ question: string; le: string; asked?: string }>>('perso:suites', []), kvJson<Record<string, { down?: number }>>('conn:watch', {}), kvJson<string | number | null>('health:lastsync', null),
    import('./appris.js').then(m => m.learned()).catch(() => []),
  ]);
  if (error) throw new Error('Mémoire indisponible pour le moment');
  const facts = ((data ?? []) as Array<{ id: string; key: string; value: string; domain: string; updated_at: string }>).filter(r => !r.key.startsWith('appel_')).map(r => toFact(r));
  const synced = Number(sync), links = LINKS.map(({ watch: w, ...l }) => ({ ...l, state: l.id === 'sante' ? (synced && Date.now() - synced < 26 * 3600_000 ? 'ok' : 'coupé') : w ? (watch[w]?.down ? 'coupé' : watch[w] ? 'ok' : 'inconnu') : 'ok' }));
  return { groups: ORDER.map(g => ({ name: g, facts: facts.filter(f => f.group === g) })).filter(g => g.facts.length), total: facts.length, guesses: learned, suites: suites.filter(s => !s.asked).map(s => ({ question: s.question, le: s.le })), links };
}
export async function memoryAct(b: Record<string, unknown>): Promise<string> {
  const id = String(b['id'] ?? ''), text = String(b['text'] ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (b['suite']) { await kvPut('perso:suites', (await kvJson<Array<{ question: string }>>('perso:suites', [])).filter(s => s.question !== b['suite'])); return 'Je ne poserai pas cette question'; }
  if (b['guess']) return (await (await import('./appris.js')).wrongFact(String(b['guess'])), 'Retiré, je ne le redirai plus');
  if (b['add']) { if (text.length < 8) throw new Error('Écris une phrase complète'); const r = await writeMemory({ key: `dit:${Date.now()}`, value: text, domain: 'preference', source: 'kouider_app', confidence: 1, userId: 'kouider' }); if (!r.success) throw new Error('Pas enregistré, réessaie'); return 'C’est retenu'; }
  const { data } = await supabase.from('memory_facts').select('id,value').eq('id', id).eq('user_id', 'kouider').eq('is_current', true).maybeSingle();
  const f = data as { id: string; value: string } | null; if (!f) throw new Error('Ce souvenir n’existe plus');
  if (b['remove']) { await drop(id); return 'Oublié'; }
  if (text.length < 4) throw new Error('Écris la bonne version');
  // la base n'accepte qu'une ligne par sujet : on corrige sur place, l'ancienne phrase reste dans un petit historique privé
  await kvPut('perso:memoire:avant', [...await kvJson<unknown[]>('perso:memoire:avant', []), { id, avant: f.value, le: new Date().toISOString() }].slice(-60));
  const { error } = await supabase.from('memory_facts').update({ value: text, confidence: 1, source: 'kouider_app', updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error('Pas enregistré, l’ancienne version est gardée');
  return 'Corrigé';
}
async function drop(id: string): Promise<void> { const { error } = await supabase.from('memory_facts').update({ is_current: false }).eq('id', id).eq('user_id', 'kouider'); if (error) throw new Error('Pas enregistré, réessaie'); }
