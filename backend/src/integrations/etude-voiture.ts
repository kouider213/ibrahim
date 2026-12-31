// DOSSIER VOITURE (31/12/2026) : « fais-moi l'étude voiture pour les jeunes ». Demande réelle de ses clients + vraies annonces avec leur lien + douane + ce que
// la voiture rapporterait + ses finances + ses dates de congé → un PDF et un verdict. TOUS les chiffres sont calculés ici ; aucun modèle n'écrit un montant.
// L'épargne n'est jamais proposée. Une annonce algérienne trouvée par recherche est marquée « prix à confirmer » : le code ne peut pas relire ces sites.
import { kvPut, research, extractJson } from './ai-util.js';
import { localNow } from './morning-routine.js';
import type { DocSpec } from './pro-doc.js';

export interface Annonce { titre: string; prix: number; annee: number | null; km: number | null; ville: string; url: string; douane: number; total: number }
export interface AnnonceDz { titre: string; annee: string; km: string; da: number; ville: string; url: string; ouvre: boolean }
export interface Donnees {
  modeles: string[]; jeunes: number; demandes: number; conclues: number; ages: number[]; ageMin: number;
  joursParMois: number; joursParLocation: number; locations: number; prixJour: number; part: number;   // part = ce qu'il garde par jour quand la voiture est à un partenaire
  eu: Annonce[]; dz: AnnonceDz[]; taux: number | null; parMois: number; conge: string[];
}
export interface Calcul { cout: number; scenarios: Array<{ nom: string; jours: number; net: number; mois: number | null }>; jeunesJours: number; partenaire: number; verdict: 'non' | 'negocier' | 'oui'; mensualites: number | null; seuil: number }
/** Entretien, assurance, lavage, vignette : 25 % du prix de location. Hypothèse, dite comme telle dans le dossier. */
export const CHARGES = 0.25;
const r1 = (x: number) => Math.round(x * 10) / 10;
const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} €`, da = (n: number) => `${(Math.round(n / 1000) * 1000).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} DA`, fr = (n: number) => String(r1(n)).replace('.', ',');
const pl = (n: number, m: string) => `${n} ${m}${n > 1 ? 's' : ''}`;
const duree = (m: number) => (m > 240 ? 'plus de 20 ans' : m >= 24 ? `${fr(m / 12)} ans` : `${m} mois`);

export function calcul(d: Donnees): Calcul | null {
  const couts = [...d.eu.map(a => a.total), ...(d.taux ? d.dz.map(a => a.da / d.taux!) : [])].sort((a, b) => a - b); if (!couts.length || !(d.prixJour > 0)) return null;
  const cout = couts[Math.floor((couts.length - 1) / 2)]!, net = (j: number) => j * d.prixJour * (1 - CHARGES), mois = (n: number) => (n > 0 ? Math.ceil(cout / n) : null);
  // Les jeunes refusés ne deviennent pas tous des locations : même taux que les autres demandes
  const jeunesJours = d.demandes ? (d.jeunes / 3) * (d.conclues / d.demandes) * d.joursParLocation : 0, reel = d.joursParMois + jeunesJours;
  const scenarios = [{ nom: 'Comme aujourd’hui, avec les jeunes en plus', jours: reel }, { nom: 'Bonne année', jours: Math.max(8, reel * 1.5) }, { nom: 'Très bonne année', jours: Math.max(15, reel * 2) }].map(s => { const n = net(s.jours); return { nom: s.nom, jours: r1(s.jours), net: Math.round(n), mois: mois(n) }; });
  const m = scenarios[0]!.mois ?? 999, seuil = r1(cout / 36 / (d.prixJour * (1 - CHARGES)));
  return { cout: Math.round(cout), scenarios, jeunesJours: r1(jeunesJours), partenaire: Math.round(reel * d.part), verdict: m <= 30 ? 'oui' : m <= 48 ? 'negocier' : 'non', mensualites: d.parMois > 0 ? Math.ceil(cout / d.parMois) : null, seuil };
}
const VERDICT = { oui: 'Oui, si l’assurance accepte tes conducteurs', negocier: 'À négocier : bien seulement moins chère', non: 'Pas maintenant : passe d’abord par un partenaire' };

export function dossier(d: Donnees, c: Calcul): DocSpec {
  const s0 = c.scenarios[0]!, km = (n: number | null) => (n === null ? 'km non dit' : `${n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} km`), ages = [...d.ages].sort((a, b) => a - b);
  return {
    title: 'Dossier voiture à louer à Oran', subtitle: `Citadine pour élargir ta clientèle · ${d.modeles.join(', ')}`,
    summary: [`**Verdict : ${VERDICT[c.verdict]}.**`, `Une voiture revient à environ **${eur(c.cout)}** à Oran, douane comprise. Au rythme mesuré, elle rapporte **${eur(s0.net)} par mois** et ${s0.mois ? `se rembourse en **${duree(s0.mois)}**` : 'ne se rembourse jamais'}.`,
      `Pour la rembourser en trois ans, elle doit rouler **${fr(c.seuil)} jours par mois**. Aujourd’hui, une voiture de ton parc en fait ${fr(d.joursParMois)}.`],
    sections: [
      { title: 'La demande, comptée', blocks: [
        { type: 'kpis', items: [{ label: 'demandes en 90 jours', value: String(d.demandes) }, { label: 'refusées pour l’âge', value: String(d.jeunes) }, { label: 'devenues des locations', value: String(d.conclues) }] },
        { type: 'p', text: `${d.jeunes ? `${pl(d.jeunes, 'personne')} de moins de ${d.ageMin} ans ${d.jeunes > 1 ? 'ont' : 'a'} demandé une voiture en trois mois.` : 'Aucune demande refusée pour l’âge en trois mois.'}${ages.length >= 3 ? ` Âges écrits dans les messages : de ${ages[0]} à ${ages.at(-1)} ans.` : ''} Toutes ne loueraient pas : je leur applique le même taux de réussite que tes autres demandes, ce qui donne **${fr(c.jeunesJours)} jours de location par mois** en plus.` },
        { type: 'p', text: `Base du calcul : ${pl(d.locations, 'location')} sur les douze derniers mois, ${fr(d.joursParLocation)} jours chacune en moyenne. ${d.locations < 20 ? 'C’est peu : prends ces résultats comme un ordre de grandeur.' : ''}` } ] },
      { title: 'Vraies annonces en Belgique, prix rendu à Oran', blocks: d.eu.length ? [
        { type: 'p', text: `Relevées le ${localNow().date.split('-').reverse().join('/')} sur AutoScout24. Essence, petite cylindrée, assez récentes pour avoir encore moins de trois ans à l’arrivée. Douane calculée avec tes taux, transport usuel compris.` },
        { type: 'bullets', items: d.eu.map(a => `**${a.titre}** · ${a.annee ?? '?'} · ${km(a.km)}${a.ville ? ` · ${a.ville}` : ''}\nPrix ${eur(a.prix)}, douane ${eur(a.douane)}, **rendue à Oran ${eur(a.total)}**\n${a.url}`.replace(/\n/g, ' — ')) },
        { type: 'p', text: 'Une voiture importée a des règles propres : elle est à ton nom, sa revente peut être limitée, et tu n’as droit qu’à une importation par période. **Demande au transitaire si elle peut être mise en location avant de payer quoi que ce soit.**' } ] : [{ type: 'p', text: 'Aucune annonce lisible aujourd’hui sur le site belge. Redemande le dossier demain.' }] },
      { title: 'Annonces vues en Algérie', blocks: d.dz.length ? [
        { type: 'p', text: 'Trouvées par recherche. **Les prix sont à confirmer en ouvrant l’annonce** : une annonce peut être vendue ou modifiée.' },
        { type: 'bullets', items: d.dz.map(a => `**${a.titre}** · ${a.annee || 'année non dite'} · ${a.km || 'km non dit'} · ${a.ville || 'ville non dite'} — ${da(a.da)}${d.taux ? `, soit ${eur(a.da / d.taux)}` : ''} — ${a.url}${a.ouvre ? '' : ' (le lien ne s’est pas ouvert chez moi)'}`) } ] : [{ type: 'p', text: 'Aucune annonce assez claire trouvée aujourd’hui. Houari peut regarder sur place : c’est souvent là que sont les meilleurs prix.' }] },
      { title: 'Ce qu’elle rapporterait', blocks: [
        { type: 'bullets', items: c.scenarios.map(s => `**${s.nom}** : ${fr(s.jours)} jours par mois, ${eur(s.net)} net, ${s.mois ? `remboursée en ${duree(s.mois)}` : 'jamais remboursée'}`) },
        { type: 'p', text: `Prix de location retenu : ${eur(d.prixJour)} par jour, celui de tes citadines. J’enlève ${Math.round(CHARGES * 100)} % pour l’assurance, l’entretien et le lavage : **c’est une hypothèse**, le vrai chiffre dépend du devis d’assurance.` } ] },
      { title: 'L’autre voie : un partenaire', blocks: [
        { type: 'p', text: `Un loueur qui accepte les jeunes conducteurs te laisserait environ ${eur(d.part)} par jour, comme tes citadines actuelles. Pour les mêmes jours de location : **${eur(c.partenaire)} par mois, sans rien acheter**. C’est moins, mais tu ne risques rien, et tu mesures la vraie demande.` },
        { type: 'p', text: `Règle simple : si le partenaire dépasse ${fr(c.seuil)} jours par mois trois mois de suite, l’achat devient logique.` } ] },
      { title: 'Ton argent et ton temps', blocks: [
        { type: 'p', text: `Ton épargne n’entre pas dans ce calcul. ${c.mensualites ? `Avec ce que tu mets de côté chaque mois, il faudrait ${duree(c.mensualites)} pour la payer.` : 'Ce que tu mets de côté chaque mois n’est pas noté : je ne peux pas dire en combien de temps tu la paierais.'} L’autre solution est un associé qui met l’argent, avec un contrat écrit.` },
        ...(d.conge.length ? [{ type: 'h2' as const, text: 'Quand y aller (4 jours sur place)' }, { type: 'bullets' as const, items: d.conge }] : []) ] },
      { title: 'À vérifier avant de payer', blocks: [{ type: 'numbers', items: ['Un devis d’assurance écrit qui accepte la location et l’âge minimum que tu vises. Sans lui, on arrête là.', 'Le droit de louer une voiture importée, auprès du transitaire.', 'Carnet, historique et kilomètres, puis un essai par un mécanicien.', 'Le prix négocié : chaque 1 000 € en moins, c’est plusieurs mois de location gagnés.'] }] },
    ],
  };
}
export function resume(d: Donnees, c: Calcul): string {
  const s = c.scenarios[0]!, best = [...d.eu].sort((a, b) => a.total - b.total)[0];
  return `🚗 ${VERDICT[c.verdict]}.\n\n• Rendue à Oran : environ ${eur(c.cout)}, douane comprise\n• Elle rapporterait ${eur(s.net)} par mois au rythme actuel${s.mois ? `, remboursée en ${duree(s.mois)}` : ''}\n• Un partenaire : ${eur(c.partenaire)} par mois, sans rien acheter\n• Refusés pour l'âge : ${d.jeunes} sur ${d.demandes} demandes en 90 jours${best ? `\n\nLa moins chère vue : ${best.titre}, ${eur(best.total)} rendue\n${best.url}` : ''}\n\nTout est dans le PDF, avec les liens et tes dates de congé.`;
}
export const MODELES = ['Hyundai i10', 'Dacia Sandero', 'Renault Clio', 'Kia Picanto'];

export async function annoncesEu(modeles: string[]): Promise<Annonce[]> {
  const [F, I] = await Promise.all([import('./flip-search.js'), import('./importation.js')]), g = F.gate([]), r = await I.getImportRates(), e = await I.euro(r);
  const y1 = new Date(Date.now() + 90 * 86_400_000).getUTCFullYear() - 2, out: Annonce[] = [];
  for (const m of modeles) {
    const l = await F.asList(g, m, { y1, fuel: 'essence', km: 60_000 }).catch(() => null);
    const ok = (l?.l ?? []).filter(a => a.price > 4000 && a.year && a.year >= y1 && /essence|benzine/i.test(a.fuel) && !/accident|export only|sinistr/i.test(a.text ?? '')).sort((a, b) => a.price - b.price).slice(0, 2);
    for (const a of ok) { const k = I.calc({ price: a.price, transport: I.TRANSPORT_USUEL, engine: 'petit' }, r, e); out.push({ titre: a.title.slice(0, 70), prix: a.price, annee: a.year, km: a.km, ville: a.city, url: a.url, douane: k.duty, total: k.total }); }
  }
  return out.sort((a, b) => a.total - b.total);
}
export async function annoncesDz(modeles: string[]): Promise<AnnonceDz[]> {
  const H = await import('./market-hunters.js'), shape = '{"annonces":[{"titre":"","annee":"","km":"","prix_da":0,"ville":"","url":""}]}';
  const raw = await research(`Cherche des voitures d'occasion À VENDRE en ce moment en Algérie, Oran d'abord : ${modeles.join(', ')}. En Algérie « 280 millions » = millions de centimes = 2 800 000 DA. Garde seulement les annonces dont tu as VU le prix et l'adresse exacte de la page de l'annonce (jamais une page de liste). Rien trouvé = liste vide. Termine par ce JSON : ${shape}`, { rounds: 5, sessionId: 'etude-voiture' });
  const l = ((await extractJson<{ annonces?: Array<Record<string, unknown>> }>(raw, shape))?.annonces ?? []).map(a => ({ titre: String(a['titre'] ?? '').slice(0, 70), annee: String(a['annee'] ?? ''), km: String(a['km'] ?? ''), da: H.carDa(Number(a['prix_da'])), ville: String(a['ville'] ?? ''), url: String(a['url'] ?? '') }))
    .filter(a => a.titre && a.da >= 800_000 && a.da <= 12_000_000 && /^https?:\/\/[^ ]+\/[^ ]+/.test(a.url) && raw.includes(a.url)).slice(0, 5);
  return Promise.all(l.map(async a => ({ ...a, ouvre: await fetch(a.url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0' } }).then(r => r.ok, () => false) })));
}
export async function rassembler(modeles = MODELES, chercherDz: (m: string[]) => Promise<AnnonceDz[]> = annoncesDz): Promise<Donnees> {
  const [C, S, D, F, V, I] = await Promise.all([import('./conseiller.js'), import('./supabase.js'), import('../api/routes/demandes.js'), import('./perso-finances.js'), import('./conge.js'), import('./importation.js')]);
  const today = localNow().date, an = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  const [vu, cars, books, dem, fin, eu, dz, cg, e] = await Promise.all([C.look(), S.supabase.from('cars').select('name, category, base_price, resale_price').then(r => (r.data ?? []) as Array<{ category: string; base_price: number; resale_price: number }>),
    S.supabase.from('bookings').select('start_date, end_date, status').gte('start_date', an).then(r => ((r.data ?? []) as Array<{ start_date: string; end_date: string; status: string }>).filter(b => !/REJECT|CANCEL|PENDING/i.test(b.status))),
    D.collectDemandes() as Promise<Array<{ status?: string; created_at?: string; fields?: Record<string, unknown> }>>, F.loadFinances().then(F.budget), annoncesEu(modeles).catch(() => []), Promise.race([chercherDz(modeles).catch(() => []), new Promise<AnnonceDz[]>(r => setTimeout(() => r([]), 150_000).unref?.())]),
    V.jours(new Date(Date.parse(`${today}T12:00:00Z`) + 21 * 86_400_000).toISOString().slice(0, 10), 90).then(r => V.meilleures(r.jours, 4)).catch(() => []), I.euro()]);
  const cit = cars.filter(c => /citadine/i.test(c.category) && Number(c.resale_price) > 0), moy = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0), days = books.map(b => Math.max(1, Math.round((Date.parse(b.end_date) - Date.parse(b.start_date)) / 86_400_000)));
  const rec = dem.filter(d => Date.now() - Date.parse(String(d.fields?.['first_at'] ?? d.created_at ?? '')) < 90 * 86_400_000);
  return { modeles, jeunes: vu.young, demandes: vu.asks, ages: vu.ages.filter(a => a < vu.minAge), ageMin: vu.minAge, conclues: C.parcours(rec.map(d => d.status ?? '')).find(x => x.id === 'loue')?.n ?? 0, joursParMois: r1(days.reduce((a, b) => a + b, 0) / Math.max(1, cars.length) / 12), joursParLocation: r1(moy(days)), locations: books.length,
    prixJour: Math.round(moy(cit.map(c => Number(c.resale_price)))), part: Math.round(moy(cit.map(c => Number(c.resale_price) - Number(c.base_price)))), eu, dz, taux: e.square, parMois: fin.save,
    conge: cg.map(p => `Du ${V.dit(p.du)} au ${V.dit(p.au)} : ${p.poser.length ? `${pl(p.poser.length, 'jour')} de congé à demander` : 'aucun congé à demander'}${p.prevu.length ? `, ${pl(p.prevu.length, 'chose')} à déplacer` : ''}`) };
}
let running = false;
/** Répond tout de suite, puis envoie le PDF. */
export function lancerEtude(modeles = MODELES): string {
  if (running) return '⏳ Le dossier voiture est déjà en préparation, il arrive sur Telegram.';
  running = true;
  void (async () => {
    const { tg } = await import('./ai-util.js');
    try {
      const d = await rassembler(modeles), c = calcul(d); if (!c) { await tg('🚗 Je n’ai trouvé aucune annonce lisible aujourd’hui : je préfère ne pas te faire un dossier avec des prix inventés. Redemande-le-moi demain.'); return; }
      const [P, N] = await Promise.all([import('./pro-doc.js'), import('../actions/handlers/nexus-relay.js')]), pdf = await P.renderLocalPdf(dossier(d, c));
      await N.queueTelegramFile(pdf.toString('base64'), `Dossier_voiture_${localNow().date}.pdf`, resume(d, c).slice(0, 1000)); await kvPut('perso:etude-voiture', { at: new Date().toISOString(), d, c });
    } catch (e) { console.warn('[etude-voiture]', e instanceof Error ? e.message : e); await tg('🚗 Le dossier voiture n’a pas pu être terminé. Redemande-le-moi dans quelques minutes.').catch(() => {}); } finally { running = false; }
  })();
  return '🚗 Je prépare ton dossier voiture : demandes de tes clients, vraies annonces avec les liens, douane, ce qu’elle rapporterait, et tes meilleures dates de congé. Le PDF arrive sur Telegram dans 2 à 4 minutes.';
}
const flat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, '\'').trim();
/** « fais-moi l'étude voiture pour les jeunes », « dossier voiture i10 » → modèles demandés, sinon les citadines habituelles. */
export function parseEtude(raw: string): string[] | null {
  const t = flat(raw); if (t.length > 140 || !/\b(etude|dossier)\b.{0,30}\bvoitures?\b/.test(t) || /\b(client|importation|sinistre|assurance de|vendre)\b/.test(t)) return null;
  const K: Array<[RegExp, string]> = [[/\bi10\b/, 'Hyundai i10'], [/\bi20\b/, 'Hyundai i20'], [/\bsandero\b/, 'Dacia Sandero'], [/\bclio\b/, 'Renault Clio'], [/\bpicanto\b/, 'Kia Picanto'], [/\b208\b/, 'Peugeot 208'], [/\bc3\b/, 'Citroen C3'], [/\bduster\b/, 'Dacia Duster'], [/\bcorsa\b/, 'Opel Corsa'], [/\bfiat 500\b/, 'Fiat 500'], [/\bpanda\b/, 'Fiat Panda'], [/\bpolo\b/, 'Volkswagen Polo'], [/\byaris\b/, 'Toyota Yaris']];
  const l = K.filter(([r]) => r.test(t)).map(x => x[1]); return l.length ? l : MODELES;
}
