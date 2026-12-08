// 08/12 Kouider : « renvoie les documents que je t'ai dit de faire en dernier, et Dzaryx doit pouvoir le faire aussi ».
// Chaque document envoyé sur Telegram (PDF, Excel, Word…) est gardé 30 jours dans app_kv (doc:file:<id>) avec un index
// (doc:recent, 12 derniers). Deux usages :
//  1. le lien /api/nexus/tmpfile/<id> marche même si le fichier a été fait par un AUTRE serveur que celui qui le sert
//     (avant : fichier en mémoire seulement → un PDF fait sur le VPS pointait vers Railway = 404, jamais reçu) ;
//  2. outil mes_documents : « renvoie-moi le dernier document / le dossier notaire / les 2 derniers ».
import { kvGet, kvSet } from './app-store.js';

export interface SentDoc { id: string; name: string; caption: string; at: number; size: number }
const INDEX = 'doc:recent';
const KEEP = 12;
const TTL = 30 * 86_400;
const MAX_BYTES = 4 * 1024 * 1024;
const isDoc = (name: string) => !/\.(jpe?g|png|webp|gif|heic)$/i.test(name);   // captures et photos : pas gardées

async function index(): Promise<SentDoc[]> {
  try { return JSON.parse((await kvGet(INDEX)) ?? '[]') as SentDoc[]; } catch { return []; }
}

let chain: Promise<unknown> = Promise.resolve();
/** Garde le document (appelé par queueTelegramFile). Un même nom remplace l'ancienne version dans la liste. */
export function saveSentDoc(id: string, buf: Buffer, name: string, caption: string): Promise<void> {
  if (!isDoc(name) || buf.length > MAX_BYTES) return Promise.resolve();
  const run = chain.then(async () => {
    await kvSet(`doc:file:${id}`, JSON.stringify({ name, b64: buf.toString('base64') }), TTL);
    const list = (await index()).filter(d => d.name !== name && Date.now() - d.at < TTL * 1000);
    list.unshift({ id, name, caption: caption.slice(0, 300), at: Date.now(), size: buf.length });
    await kvSet(INDEX, JSON.stringify(list.slice(0, KEEP)));
  });
  chain = run.catch(() => {});
  return run;
}

export async function loadSentDoc(id: string): Promise<{ buf: Buffer; name: string } | null> {
  try {
    const r = await kvGet(`doc:file:${id}`);
    if (!r) return null;
    const j = JSON.parse(r) as { name: string; b64: string };
    return { buf: Buffer.from(j.b64, 'base64'), name: j.name };
  } catch { return null; }
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_\-.]+/g, ' ');

function ago(at: number): string {
  const m = Math.round((Date.now() - at) / 60_000);
  if (m < 60) return `il y a ${m} min`;
  if (m < 48 * 60) return `il y a ${Math.round(m / 60)} h`;
  return `il y a ${Math.round(m / 1440)} j`;
}

/** Outil Dzaryx « mes_documents ». */
export const mesDocumentsTool = {
  name: 'mes_documents',
  description: "Les DOCUMENTS déjà envoyés à Kouider sur Telegram (PDF, Excel, Word : dossier notaire, guide propriétaire, récap argent, factures, devis…), gardés 30 jours. "
    + "action 'liste' = les derniers avec leur heure ; action 'renvoyer' = les renvoie sur Telegram tels quels : « renvoie-moi le dernier document », « renvoie les documents de tout à l'heure / que je t'ai demandés », « renvoie le dossier notaire » (quoi = mots du nom ou de la légende), nombre = combien des derniers (défaut 1 ; « les documents » au pluriel sans précision = ceux des dernières 24 h, max 5). "
    + "Pour un document à REFAIRE avec des changements, utiliser l'outil qui le fabrique (ex. ma_societe dossier_notaire), pas celui-ci.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action: { type: 'string', enum: ['liste', 'renvoyer'] },
      quoi: { type: 'string', description: 'Mots du document voulu (ex. « notaire », « guide », « facture Benali »). Vide = les derniers.' },
      nombre: { type: 'number', description: 'Combien des derniers documents renvoyer (défaut 1).' },
      pluriel: { type: 'boolean', description: 'true si Kouider dit « les documents » sans préciser : ceux des dernières 24 h (max 5).' },
    },
    required: ['action'],
  },
};

export async function mesDocuments(input: Record<string, unknown>): Promise<string> {
  const list = await index();
  if (!list.length) return 'Aucun document gardé pour le moment (ils sont gardés à partir du 08/12, 30 jours).';
  if (input['action'] !== 'renvoyer') return `📁 Derniers documents envoyés :\n${list.map((d, i) => `${i + 1}. ${d.name} — ${ago(d.at)}`).join('\n')}`;
  const quoi = String(input['quoi'] ?? '').trim();
  let pick: SentDoc[];
  if (quoi) {
    const words = norm(quoi).split(/\s+/).filter(w => w.length > 2);
    pick = list.filter(d => words.every(w => norm(`${d.name} ${d.caption}`).includes(w)));
    if (!pick.length) pick = list.filter(d => words.some(w => norm(`${d.name} ${d.caption}`).includes(w)));
    pick = pick.slice(0, Math.max(1, Number(input['nombre']) || 1));
    if (!pick.length) return `Je n'ai pas de document qui correspond à « ${quoi} ». Les derniers : ${list.slice(0, 5).map(d => d.name).join(', ')}.`;
  } else if (input['pluriel'] === true && !input['nombre']) {
    pick = list.filter(d => Date.now() - d.at < 86_400_000).slice(0, 5);
    if (!pick.length) pick = list.slice(0, 1);
  } else pick = list.slice(0, Math.min(5, Math.max(1, Number(input['nombre']) || 1)));
  const { queueTelegramFile } = await import('../actions/handlers/nexus-relay.js');
  const sent: string[] = [];
  for (const d of [...pick].reverse()) {   // le plus ancien d'abord : le dernier reçu = le plus récent
    const f = await loadSentDoc(d.id);
    if (!f) continue;
    await queueTelegramFile(f.buf.toString('base64'), f.name, d.caption || `📎 ${f.name}`);
    sent.push(`${f.name} (${ago(d.at)})`);
  }
  return sent.length ? `✅ Renvoyé sur Telegram : ${sent.join(' ; ')}.` : '❌ Fichiers expirés (plus de 30 jours) : il faut les refaire.';
}
