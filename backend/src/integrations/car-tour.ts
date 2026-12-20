// 20/12/2026 — LE TOUR DE LA VOITURE : photos ou vidéo faites chez le vendeur → défauts visibles, coût, compteur comparé à l'annonce, nouveau prix maximum.
// L'IA dit seulement ce qu'elle VOIT et sur quelle image ; deux lectures séparées doivent être d'accord. Les prix et les offres viennent du code.
import { jsonOf } from './ai-util.js';
import { eur, mid, VOYANTS } from './car-sound.js';
import { norm, offers } from './flip-signals.js';
import { REPAIRS } from './flip-cost.js';

const VU: Record<string, string> = { rouille: 'rouille perforante ou étendue', carrosserie: 'bosse, griffe profonde, pare-chocs cassé', accident: 'pièces mal alignées, peinture d\'une autre couleur, signes de choc réparé', pare_brise: 'pare-brise fissuré ou impact', phare: 'phare cassé, opaque, rétroviseur cassé', pneus: 'pneu lisse ou craquelé', interieur: 'siège déchiré, ciel de toit décollé', fuite_huile: 'huile qui coule sur le moteur ou au sol', echappement: 'échappement percé ou qui pend' };
export interface Vu { piece: string; ou: string; img: number; sur: boolean }
export interface Tour { vus: Vu[]; km: number | null; voyants: string[]; manque: string[] }
const ZONES: Record<string, string> = { avant: 'l\'avant', arriere: 'l\'arrière', gauche: 'le côté gauche', droite: 'le côté droit', pneus: 'les pneus de près', compteur: 'le compteur, moteur allumé', moteur: 'le moteur, capot ouvert', interieur: 'l\'intérieur' };
/** « le tour de la voiture », « regarde la carrosserie », « elle a des défauts ? » — jamais l'état des lieux d'une location. */
export const asksTour = (t: string): boolean => { const n = norm(t); return !/etat des lieux|depart|retour|location|client/.test(n) && (/^\W*(?:le |fais le |fais )?tour(?: (?:de la voiture|complet|du vendeur))?\W*$/.test(n) || /\b(?:regarde|verifie|analyse|controle|inspecte)\b.{0,25}\b(?:carrosserie|defauts?|la voiture|cette voiture)\b/.test(n) || /\bdefauts?\b.{0,30}\?/.test(n)); };

/** Réponse de l'IA relue par le code : pièce connue, image qui existe, compteur plausible. */
export function cleanLook(raw: unknown, n: number): Tour {
  const j = (raw ?? {}) as { defauts?: Array<Record<string, unknown>>; km?: unknown; voyants?: unknown[]; zones?: unknown[] }, vus: Vu[] = [];
  for (const d of Array.isArray(j.defauts) ? j.defauts : []) { const p = String(d['piece'] ?? ''), i = Number(d['image']); if (Object.hasOwn(VU, p) && Number.isInteger(i) && i >= 1 && i <= n && !vus.some(v => v.piece === p)) vus.push({ piece: p, ou: String(d['ou'] ?? '').replace(/\s+/g, ' ').slice(0, 70), img: i, sur: d['sur'] === true }); }
  const k = Number(String(j.km ?? '').replace(/\D/g, '')), seen = (Array.isArray(j.zones) ? j.zones : []).map(String);
  return { vus, km: k >= 1000 && k <= 900_000 ? k : null, voyants: (Array.isArray(j.voyants) ? j.voyants : []).map(String).filter(v => Object.hasOwn(VOYANTS, v)).slice(0, 4), manque: Object.keys(ZONES).filter(z => !seen.includes(z)) };
}
/** Deux lectures : d'accord = vu ; une seule = « à regarder de près ». Compteur gardé seulement s'il est lu pareil. */
export function agree(a: Tour, b: Tour | null): Tour {
  if (!b) return { ...a, vus: a.vus.map(v => ({ ...v, sur: false })), km: null, voyants: [] };
  const all = [...a.vus, ...b.vus.filter(v => !a.vus.some(x => x.piece === v.piece))];
  return { vus: all.map(v => { const x = a.vus.find(y => y.piece === v.piece), y = b.vus.find(z => z.piece === v.piece); return { ...v, sur: !!x && !!y && (x.sur || y.sur) }; }), km: a.km && a.km === b.km ? a.km : null, voyants: a.voyants.filter(v => b.voyants.includes(v)), manque: a.manque.filter(z => b.manque.includes(z)) };
}
export interface TourCar { id?: string; title: string; km?: number | null; demande?: number | null; max: number | null; trouve?: string[] }
export function tourText(c: TourCar | null, t: Tour, n: number): string {
  const sur = t.vus.filter(v => v.sur), peut = t.vus.filter(v => !v.sur), cost = (p: string) => `${REPAIRS[p]![1]} à ${eur(REPAIRS[p]![2])}`, out = [`📸 ${c?.title ?? 'Tour de la voiture'}, ${n} image${n > 1 ? 's' : ''} regardée${n > 1 ? 's' : ''}`];
  if (t.km && c?.km) {
    const diff = t.km - c.km;
    out.push(diff < -500 ? `⛔ Compteur : ${t.km.toLocaleString('fr-FR')} km, moins que l'annonce (${c.km.toLocaleString('fr-FR')} km). Demande le Car-Pass avant de parler du prix.` : diff > Math.max(3000, c.km * 0.03) ? `🟠 Compteur : ${t.km.toLocaleString('fr-FR')} km, soit ${diff.toLocaleString('fr-FR')} km de plus que l'annonce. C'est un argument pour baisser.` : `✅ Compteur : ${t.km.toLocaleString('fr-FR')} km, comme l'annonce.`);
  } else if (t.km) out.push(`Compteur : ${t.km.toLocaleString('fr-FR')} km.`);
  const l = (v: Vu) => `• ${REPAIRS[v.piece]![0]}${v.ou ? ` (${v.ou})` : ''}, image ${v.img} : ${cost(v.piece)}`;
  if (sur.length) out.push(`🔴 Ce que je vois\n${sur.map(l).join('\n')}`);
  if (peut.length) out.push(`🟠 À regarder de près, je ne suis pas sûr\n${peut.map(l).join('\n')}`);
  if (!t.vus.length && !t.km && t.manque.length === Object.keys(ZONES).length) return `${out[0]}\n\n🤷 Je ne vois pas bien la voiture. Approche-toi et fais le tour : avant, côtés, arrière, pneus, compteur allumé, moteur.`;
  if (!t.vus.length) out.push('👍 Je ne vois pas de défaut sur ces images. Une photo ne montre pas tout : passe la main sur la carrosserie et regarde dessous.');
  for (const v of t.voyants) out.push(`${VOYANTS[v]!.stop ? '⛔' : '🟠'} ${VOYANTS[v]!.label} : ${VOYANTS[v]!.dire}`);
  const neuf = sur.filter(v => !c?.trouve?.includes(v.piece)), grave = sur.some(v => REPAIRS[v.piece]![4]);
  if (c?.max != null && neuf.length) {
    const m = Math.max(0, Math.floor((c.max - neuf.reduce((s, v) => s + mid(v.piece), 0)) / 50) * 50), o = grave || m < 200 ? [] : offers(c.demande ?? c.max, m, neuf.map(v => REPAIRS[v.piece]![0].toLowerCase()));
    out.push(`🎯 Ton prix maximum passe de ${eur(c.max)} à ${m < 200 ? 'rien : n\'achète pas' : eur(m)} si tu comptes ces réparations.${o.length ? `\n🤝 Propose ${o.map(x => eur(x.eur)).join(', puis ')}.` : ''}`);
    out.push(`Pour que je le retienne, écris par exemple « note ${REPAIRS[neuf[0]!.piece]![0].split(/[ (]/)[0]!.toLowerCase()} ».`);
  }
  if (grave) out.push('⛔ Signes d\'accident possible : demande les factures et le rapport du contrôle technique avant d\'acheter.');
  if (t.manque.length) out.push(`📷 Il manque : ${t.manque.slice(0, 4).map(z => ZONES[z]).join(', ')}.`);
  return out.join('\n\n');
}
const ASK = (n: number) => `${n} images d'une MÊME voiture d'occasion à vendre, numérotées de 1 à ${n} dans l'ordre. Dis seulement ce qui est clairement visible. Reflets, ombres, saleté, pluie et traces d'eau ne sont PAS des défauts. Aucun défaut visible = liste vide.
JSON : {"defauts":[{"piece":"","ou":"endroit précis en 6 mots","image":1,"sur":true}],"km":null,"voyants":[],"zones":[]}
piece parmi : ${Object.entries(VU).map(([k, v]) => `${k} (${v})`).join(' ; ')}. sur = true seulement si tu en es certain.
km = le kilométrage TOTAL affiché au compteur si tous les chiffres sont lisibles, sinon null. voyants = allumés moteur tournant, parmi ${Object.keys(VOYANTS).join(', ')}. zones = ce qu'on voit assez bien, parmi ${Object.keys(ZONES).join(', ')}.`;
export async function lookCar(images: Array<{ base64: string; mime: string }>): Promise<Tour> {
  const { vision } = await import('./media-util.js'), l = images.slice(0, 10), one = async (quality: boolean) => { const j = jsonOf<unknown>(await vision(l, ASK(l.length), { quality, maxTokens: 900 })); return j ? cleanLook(j, l.length) : null; };
  const [a, b] = await Promise.all([one(true).catch(() => null), one(false).catch(() => null)]); if (!a && !b) throw new Error('images pas lues');
  return agree((a ?? b)!, a && b ? b : null);
}
export async function carTour(b: { images: Array<{ base64: string; mime: string }>; text?: string }): Promise<{ text: string }> {
  const car = await (await import('./car-sound.js')).carFor(undefined, b.text ?? '').catch(() => null), t = await lookCar(b.images);
  return { text: tourText(car ? { id: car.id, title: car.title, km: car.km, demande: car.demande, max: car.max, trouve: car.trouve } : null, t, Math.min(10, b.images.length)) };
}
