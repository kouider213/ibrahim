// 08/12/2026 Kouider : « j'ai besoin d'un document détaillé de tout ce que fait FIK Conciergerie, comment on travaille,
// pour le présenter à un notaire pour créer ma société ; est-ce qu'il me fait le bon truc (SEL ou autre) » puis
// « envoie-le-moi sur Telegram en pro, Dzaryx doit savoir le faire, n'oublie aucun détail ».
// → Dossier écrit ICI (pas par une IA : rien d'inventé), rempli avec la fiche société en direct,
//   sans chiffres, prénoms ni adresse (08/12), rendu en PDF soigné (renderLocalPdf : couverture + sommaire) et envoyé sur Telegram. Outil ma_societe action dossier_notaire.
// Les règles algériennes sont des repères généraux, présentés comme « à confirmer avec le notaire ».
import { minAgeFor, ruleText } from './rental-rules.js';
import type { DocSpec, Block, Section } from './pro-doc.js';
import type { Company } from './company.js';

const STATUS_FR: Record<string, string> = {
  aucun: 'aucune société pour l\'instant (pas de RC, pas de NIF : les documents émis sont des reçus)',
  auto_entrepreneur: 'auto-entrepreneur', personne_physique: 'personne physique (commerçant)', eurl: 'EURL', sarl: 'SARL', snc: 'SNC', spa: 'SPA',
};
const PREP_FR: Record<string, string> = {
  activite: 'activités réglementées vérifiées', comptable: 'comptable choisi à Oran', nom: 'nom réservé au CNRC',
  siege: 'siège trouvé à Oran', notaire: 'statuts signés chez le notaire', depot: 'capital déposé à la banque',
  casnos: 'gérant affilié à la CASNOS', assurance: 'assurances au nom de la société', contrats: 'contrats signés avec les propriétaires',
  belgique: 'déclarations faites en Belgique',
};

// Faits privés (résidence, chiffres, prénoms des partenaires) : JAMAIS dans ce fichier (repo public) → app_kv « notaire:faits » (JSON).
// 08/12 Kouider : pas de prénoms de partenaires, pas de chiffres (CA, marges, %), pas d'adresse (pas encore de local).
export interface NotaireFacts { residence?: string; pays?: string }
export interface NotaireExtras extends NotaireFacts { associe?: string }

export function buildNotaireSpec(c: Company, x: NotaireExtras = {}): DocSpec {
  const done = (c.prep ?? []).map(k => PREP_FR[k]).filter(Boolean);
  const numeros = [c.rc && `RC ${c.rc}`, c.nif && `NIF ${c.nif}`, c.nis && `NIS ${c.nis}`, c.ai && `AI ${c.ai}`].filter(Boolean).join(' · ');
  const seul = !x.associe;
  const loin = x.residence ? `, qui réside ${x.residence} et gère l'activité à distance` : '';
  const pays = x.pays ?? 'à l\'étranger';

  return {
    title: 'FIK Conciergerie — Dossier de présentation pour le notaire',
    subtitle: 'Activités, fonctionnement, organisation et choix de la forme de société',
    summary: [
      'FIK Conciergerie est une conciergerie basée à Oran dont l\'activité principale est la **location de voitures sans chauffeur**, surtout pour la diaspora algérienne de passage.',
      'Autour : **conciergerie et packs séjour**, **intermédiation et gestion immobilière**, **vente** et **importation de voitures**.',
      `Forme recommandée : **${seul ? 'EURL' : 'SARL'}** (${seul ? 'un seul associé, Kouider' : `associés : Kouider et ${x.associe}`}). La **SEL ne convient pas** : elle est réservée aux professions libérales.`,
      `Points à faire confirmer par le notaire : autorisations des activités réglementées, voitures appartenant à un partenaire, ${x.residence ? 'gérant résidant à l\'étranger, ' : ''}capital.`,
    ],
    sections: [
      {
        title: 'Présentation de FIK Conciergerie',
        blocks: [
          { type: 'p', text: 'FIK Conciergerie accueille les voyageurs à Oran et leur fournit ce dont ils ont besoin pendant leur séjour : d\'abord une voiture, puis un logement, des services sur place et, pour certains, l\'achat ou l\'importation d\'un véhicule.' },
          { type: 'kpis', items: [
            { label: 'Ville d\'activité', value: 'Oran' },
            { label: 'Activité principale', value: 'Location' },
            { label: 'Durée minimum', value: '4 jours' },
            { label: 'Âge minimum', value: `${minAgeFor()} ans` },
          ] },
          { type: 'h2', text: 'Fiche d\'identité' },
          { type: 'bullets', items: [
            '**Nom officiel voulu** : FIK Conciergerie (sur Internet, aussi connue sous « FK Location » pour la recherche Google ; ce nom ne figure pas sur les documents légaux).',
            c.siege?.trim() ? `**Siège** : ${c.siege.trim()}.` : '**Adresse** : pas encore de local ; le siège à Oran reste à définir (bail ou domiciliation).',
            '**Remise et retour des voitures** : aéroport d\'Oran Ahmed Ben Bella (Es-Sénia).',
            `**Fondateur et dirigeant** : Kouider${c.gerant ? ` (${c.gerant})` : ''}${loin}.`,
            '**Clients** : diaspora algérienne en vacances, familles, voyageurs, entreprises en mission (offres sur devis).',
            '**Canaux** : site fikconciergerie.com (réservation en ligne, français, arabe, anglais), WhatsApp, TikTok ; e-mail contact@fikconciergerie.com.',
            `**Statut juridique actuel** : ${STATUS_FR[c.status] ?? c.status}${numeros ? ` — ${numeros}` : ''}.`,
            '**Objectif** : créer une vraie société en Algérie dont l\'objet couvre toutes les activités ci-après.',
          ] },
        ],
      },
      {
        title: 'Les activités en détail',
        blocks: [
          { type: 'p', text: 'Cinq activités sont proposées aujourd\'hui. Chacune doit figurer dans l\'objet social, et plusieurs sont réglementées en Algérie.' },
          { type: 'h2', text: '1. Location de voitures sans chauffeur (activité principale)' },
          { type: 'bullets', items: [
            'Location à la journée par tranches de 24 heures : le jour du retour n\'est pas facturé.',
            ruleText('Durée minimum 4 jours ; conducteur de 35 ans minimum (exigence de l\'assurance).'),
            'Sans caution : passeport (ou carte d\'identité) et permis valides suffisent ; photo de la pièce d\'identité demandée à la réservation.',
            'Kilométrage illimité ; prix par jour affiché sur la fiche de chaque voiture, sans frais cachés.',
            'Seule option : siège bébé offert sur demande.',
            '**Revenu de FIK** : la différence entre le prix payé par le client et le prix par jour versé au propriétaire de la voiture.',
            '**Réglementée** : oui, agence de location de véhicules.',
          ] },
          { type: 'h2', text: '2. Conciergerie et packs séjour' },
          { type: 'bullets', items: [
            'Packs séjour pour particuliers (voiture, logement, organisation sur place).',
            'Packs Entreprises : **Essentiel** (mobilité + logement pour les équipes), **Premium** (confort supérieur pour cadres et délégations), **Signature** (clé en main total, tout est géré sur place).',
            '**Revenu de FIK** : prix du pack ou devis.',
            '**Réglementée** : en principe non (prestation de services), à confirmer.',
          ] },
          { type: 'h2', text: '3. Immobilier : location, vente, gestion de biens' },
          { type: 'bullets', items: [
            'Mise en relation pour louer ou vendre des biens à Oran.',
            'Gestion de biens pour des propriétaires (location courte durée) : annonce et photos, réponses aux voyageurs, accueil et remise des clés, ménage et linge entre deux séjours, suivi du bien, relevé chaque mois.',
            '**Revenu de FIK** : une commission sur les loyers encaissés, rien si le bien n\'est pas loué.',
            'Location à l\'année : honoraires pour trouver le locataire ; gestion mensuelle sur devis.',
            '**Réglementée** : oui, agent immobilier (agrément).',
          ] },
          { type: 'h2', text: '4. Vente de voitures' },
          { type: 'bullets', items: [
            'Vente de véhicules pour le compte de propriétaires, annonces sur le site.',
            '**Revenu de FIK** : commission ou marge sur la vente.',
            '**Réglementée** : oui, commerce de véhicules d\'occasion.',
          ] },
          { type: 'h2', text: '5. Importation de voitures' },
          { type: 'bullets', items: [
            'Recherche, achat à l\'étranger et acheminement jusqu\'à Oran, avec suivi du dossier par numéro de commande.',
            '**Revenu de FIK** : frais de service.',
            '**Réglementée** : oui, importation et règles douanières.',
          ] },
          { type: 'p', text: 'FIK n\'achète pas de voitures pour l\'instant : les véhicules loués appartiennent à un partenaire propriétaire.' },
        ],
      },
      {
        title: 'Comment on travaille',
        blocks: [
          { type: 'p', text: 'Une location suit toujours le même parcours, de la demande au retour de la voiture à l\'aéroport d\'Oran.' },
          { type: 'numbers', items: [
            '**Demande** : le client réserve sur le site, par WhatsApp ou via TikTok ; il donne ses dates, la voiture voulue, sa date de naissance et une photo de sa pièce d\'identité (gardée de façon privée, effacée après la location).',
            '**Vérification** : FIK vérifie la disponibilité auprès du propriétaire avant de confirmer ; aucune disponibilité n\'est promise sans cette vérification.',
            '**Confirmation et acompte** : le client reçoit une confirmation écrite (dates, total, lieu de remise) et verse un acompte, déduit du total.',
            '**Contrat** : le contrat de location est signé en ligne avant l\'arrivée.',
            '**Remise de la voiture** : à l\'aéroport d\'Oran ; à la remise, la location est réglée en totalité.',
            '**Retour** : le client rend la voiture à l\'aéroport d\'Oran.',
            '**Paiement du propriétaire** : FIK lui reverse son prix par jour et garde la différence.',
          ] },
          { type: 'h2', text: 'Outils' },
          { type: 'bullets', items: [
            'Site Internet avec réservation en ligne, contrats signés en ligne, bons de réservation.',
            'WhatsApp Business et TikTok (publicité, messages clients).',
            'Application interne : réservations, parc, clients, planning, comptabilité simple.',
            'Factures numérotées (FIK-AAAA-NNNN) dès que la société a son NIF ; avant, des reçus.',
          ] },
          { type: 'h2', text: 'Paiements' },
          { type: 'bullets', items: [
            'Acompte à la réservation, solde à la remise de la voiture.',
            'Les clients paient en euros ou en dinars, au choix.',
            'À organiser avec la société : encaissement des deux monnaies en Algérie (compte en dinars et compte en devises) et terminal de paiement.',
          ] },
        ],
      },
      {
        title: 'Travail avec les propriétaires',
        blocks: [
          { type: 'p', text: '**Pour le moment, FIK n\'est propriétaire ni de voitures ni de biens immobiliers : elle travaille avec des propriétaires.** L\'objectif est de devenir propriétaire de ses propres voitures et biens.' },
          { type: 'bullets', items: [
            'Les propriétaires confient à FIK leurs voitures, leurs logements à gérer ou les véhicules à vendre.',
            'FIK s\'occupe de tout le reste : clients, réservations, contrats, remise et retour, encaissement.',
            'Le propriétaire reçoit le prix convenu à l\'avance ; FIK garde la différence ou sa commission.',
            `Kouider est le seul dirigeant${x.associe ? ` ; ${x.associe} est associé` : ''}.`,
            'Quand FIK aura ses propres voitures ou biens, tout le bénéfice reviendra à la société.',
          ] },
          { type: 'p', text: '**Point à signaler au notaire** : la société louera des voitures qui ne sont pas à son nom. Il faut savoir si la réglementation des agences de location l\'autorise, avec quel contrat avec le propriétaire, ou si les voitures doivent être au nom de la société (achat, apport ou location longue durée).' },
        ],
      },
      {
        title: 'Quelle forme de société choisir',
        blocks: [
          { type: 'p', text: `**Pour FIK : EURL si Kouider crée seul, SARL s\'il prend un associé.** ${seul ? 'Aujourd\'hui Kouider est seul : EURL.' : `Avec ${x.associe} comme associé : SARL.`} Une EURL peut devenir SARL plus tard : le notaire modifie alors les statuts.` },
          { type: 'bullets', items: [
            '**EURL** — un seul associé. Vraie société, responsabilité limitée au capital, pas de plafond de chiffre d\'affaires, objet social large. Comptabilité obligatoire. **Recommandée si Kouider est seul.**',
            '**SARL** — deux associés ou plus. Mêmes avantages ; permet de faire entrer un associé ; répartition des parts écrite dans les statuts. **Recommandée s\'il y a un associé.**',
            '**Auto-entrepreneur** — très simple, impôt de 0,5 % du chiffre d\'affaires, mais plafond de 5 M DA par an et liste d\'activités limitée : la location de véhicules et l\'immobilier n\'y entrent probablement pas. **Ne convient pas.**',
            '**SPA** — pour les grandes sociétés : plusieurs actionnaires, capital élevé, commissaire aux comptes. **Ne convient pas.**',
            '**SEL (société d\'exercice libéral)** — réservée aux professions libérales (avocats, médecins, experts). Interdite aux activités commerciales comme la location. **Ne convient pas.**',
          ] },
          { type: 'h2', text: 'Vérifier le projet de statuts du notaire' },
          { type: 'bullets', items: [
            'La forme est bien EURL (ou SARL), pas SEL ni autre chose.',
            'La dénomination est « FIK Conciergerie ».',
            'L\'objet social liste les cinq activités, plus la phrase générale « et toutes opérations se rattachant directement ou indirectement à cet objet ».',
            'Le capital, sa répartition en parts et l\'attestation de dépôt à la banque.',
            'Le gérant est nommé (Kouider) avec ses pouvoirs, en tenant compte de sa résidence à l\'étranger.',
            'Le siège social à Oran, avec un bail ou une domiciliation valable.',
            'Le notaire indique les autorisations à demander pour la location de voitures, l\'immobilier, la vente et l\'importation de véhicules.',
          ] },
        ],
      },
      {
        title: 'Objet social à proposer',
        blocks: [
          { type: 'p', text: 'Texte à remettre au notaire ; il choisira les codes d\'activité exacts de la nomenclature du CNRC pour chaque ligne.' },
          { type: 'p', text: '**La société a pour objet, en Algérie et à l\'étranger :**' },
          { type: 'bullets', items: [
            'la location de véhicules sans chauffeur ;',
            'les services de conciergerie, d\'accueil et d\'organisation de séjours pour particuliers et entreprises ;',
            'l\'intermédiation immobilière : location, vente et gestion de biens pour le compte de tiers ;',
            'le commerce et l\'intermédiation dans la vente de véhicules neufs et d\'occasion ;',
            'l\'importation de véhicules pour le compte de clients ;',
            'et toutes opérations commerciales, mobilières et immobilières se rattachant directement ou indirectement à cet objet.',
          ] },
        ],
      },
      {
        title: 'Questions à poser au notaire',
        blocks: [
          { type: 'numbers', items: [
            'Toutes ces activités peuvent-elles être dans une seule société, ou certaines demandent-elles une société à part ?',
            'Quelles activités demandent une autorisation ou un agrément avant de commencer (agence de location de véhicules, agent immobilier, vente et importation de véhicules) ? Auprès de qui ?',
            'Une agence de location doit-elle avoir un nombre minimum de voitures à son nom ? Peut-elle louer des voitures qui appartiennent à un partenaire, et avec quel contrat ?',
            'Quel capital mettre ? Y a-t-il un minimum imposé pour la location de véhicules ou l\'immobilier ?',
            ...(x.residence ? [`Je réside ${x.residence} : puis-je être gérant à distance ? Faut-il une procuration pour quelqu'un sur place à Oran ?`] : []),
            'Pour le siège à Oran, faut-il un bail commercial ou une domiciliation suffit-elle ?',
            'Quel est le coût total (honoraires, enregistrement, publication au BOAL, CNRC) et le délai jusqu\'au registre du commerce ?',
            'Les clients paient en euros ou en dinars : comment la société peut-elle encaisser légalement les deux (compte devises, déclaration) ?',
            'Quels documents dois-je apporter ?',
            'Après la création, quelles démarches suivent (NIF, NIS, article d\'imposition, CASNOS, compte bancaire, assurances) ?',
          ] },
        ],
      },
      {
        title: 'Documents et étapes',
        blocks: [
          { type: 'h2', text: 'Documents à prévoir (liste habituelle, à confirmer par le notaire)' },
          { type: 'bullets', items: [
            'Pièce d\'identité (carte nationale ou passeport) et acte de naissance de chaque associé et du gérant.',
            'Extrait de casier judiciaire du gérant.',
            'Certificat de dénomination « FIK Conciergerie » délivré par le CNRC.',
            'Bail ou acte de domiciliation du siège à Oran, au nom de la future société.',
            'Attestation de dépôt du capital à la banque.',
          ] },
          { type: 'h2', text: 'Les étapes dans l\'ordre' },
          { type: 'numbers', items: [
            'Vérifier les activités réglementées et choisir un comptable à Oran.',
            'Réserver le nom au CNRC.',
            'Trouver le siège à Oran (bail ou domiciliation).',
            'Signer les statuts chez le notaire et déposer le capital.',
            'Inscription au registre du commerce (CNRC), puis NIF, NIS et article d\'imposition.',
            'Affiliation CASNOS du gérant, compte bancaire professionnel.',
            'Assurances au nom de la société (véhicules loués, responsabilité civile).',
            'Contrats écrits avec les propriétaires des voitures et des biens confiés.',
            ...(x.residence ? [`Tant que Kouider vit ${pays} : déclarer là-bas les parts, le compte bancaire algérien et les revenus (convention fiscale avec l'Algérie), avec un comptable de ce pays.`] : []),
          ] },
          ...(done.length ? [{ type: 'p' as const, text: `**Déjà fait** : ${done.join(', ')}.` }] : []),
          { type: 'p', text: 'Ces repères viennent du droit algérien en général : les montants, délais et conditions sont à confirmer avec le notaire ou un comptable, car ils peuvent changer avec la loi de finances.' },
        ],
      },
    ],
  };
}

// ── Modifications demandées par Kouider (08/12 : « tout ça Dzaryx doit savoir le faire ») ─────────────
// « enlève X du dossier notaire » / « ajoute Y dans la partie Z » : gardées dans app_kv notaire:modifs et
// réappliquées à chaque nouvelle version. Règles déjà intégrées (demandées le 08/12) : pas de prénoms de
// partenaires, pas de chiffres (CA, marges, %), pas d'adresse tant qu'il n'a pas de local (siège = fiche société).
export interface NotaireModifs { retirer: string[]; ajouter: Array<{ partie?: string; texte: string }> }
const MKEY = 'notaire:modifs';
const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\*\*/g, '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

export async function getModifs(): Promise<NotaireModifs> {
  try { const { kvGet } = await import('./app-store.js'); const m = JSON.parse((await kvGet(MKEY)) ?? '{}') as Partial<NotaireModifs>; return { retirer: m.retirer ?? [], ajouter: m.ajouter ?? [] }; }
  catch { return { retirer: [], ajouter: [] }; }
}
async function saveModifs(m: NotaireModifs) { const { kvSet } = await import('./app-store.js'); await kvSet(MKEY, JSON.stringify(m)); }

/** Retire toute phrase / puce / partie contenant un des mots demandés ; ajoute les textes demandés. Pur (testable). */
export function applyModifs(spec: DocSpec, m: NotaireModifs): { spec: DocSpec; misses: string[] } {
  const keys = m.retirer.map(norm).filter(Boolean);
  const hit = new Set<string>();
  const has = (t: string) => { const n = norm(t); const k = keys.find(x => n.includes(x)); if (k) hit.add(k); return !!k; };
  const sections = spec.sections
    .filter(sec => !has(sec.title))
    .map((sec): Section => { let skip = false; return { ...sec, blocks: sec.blocks.flatMap((bl): Block[] => {
      // un sous-titre retiré emporte tout ce qui le suit jusqu'au sous-titre suivant
      if (bl.type === 'h2') { skip = has(bl.text); return skip ? [] : [bl]; }
      if (skip) return [];
      if (bl.type === 'p') return has(bl.text) ? [] : [bl];
      if (bl.type === 'bullets' || bl.type === 'numbers') { const items = bl.items.filter(x => !has(x)); return items.length ? [{ ...bl, items }] : []; }
      if (bl.type === 'kpis') { const items = bl.items.filter(x => !has(`${x.value} ${x.label}`)); return items.length ? [{ ...bl, items }] : []; }
      return [bl];
    }) }; })
    .filter(sec => sec.blocks.length);
  const summary = spec.summary.filter(x => !has(x));
  const extra: string[] = [];
  for (const a of m.ajouter) {
    const sec = a.partie ? sections.find(x => norm(x.title).includes(norm(a.partie!))) : undefined;
    if (sec) sec.blocks.push({ type: 'p', text: a.texte }); else extra.push(a.texte);
  }
  if (extra.length) sections.push({ title: 'Compléments', blocks: [{ type: 'bullets', items: extra }] });
  return { spec: { ...spec, summary, sections }, misses: keys.filter(k => !hit.has(k)) };
}

export interface NotaireInput { associe?: string; retirer?: string; ajouter?: string; partie?: string; annuler?: string; reset?: boolean; modifs?: boolean }

/** Construit le dossier avec les données en direct, rend le PDF et l'envoie sur Telegram. */
export async function sendNotaireDossier(input: NotaireInput = {}): Promise<string> {
  const associe = input.associe;
  let m = await getModifs();
  const list = (x: NotaireModifs) => [...x.retirer.map(r => `− « ${r} »`), ...x.ajouter.map(a => `+ « ${a.texte} »${a.partie ? ` (partie ${a.partie})` : ''}`)].join('\n') || 'aucune';
  if (input.modifs) return `Modifications gardées pour le dossier notaire :\n${list(m)}`;
  if (input.reset) m = { retirer: [], ajouter: [] };
  const split = (t?: string) => (t ?? '').split(/\s*[;\n|]\s*/).map(x => x.trim()).filter(Boolean);
  for (const r of split(input.retirer)) if (!m.retirer.some(x => norm(x) === norm(r))) m.retirer.push(r);
  if (input.ajouter?.trim()) m.ajouter.push({ texte: input.ajouter.trim(), partie: input.partie?.trim() || undefined });
  for (const u of split(input.annuler)) {
    m.retirer = m.retirer.filter(x => !norm(x).includes(norm(u)));
    m.ajouter = m.ajouter.filter(x => !norm(x.texte).includes(norm(u)));
  }
  if (input.reset || input.retirer || input.ajouter || input.annuler) await saveModifs(m);
  const { getCompany } = await import('./company.js');
  const c = await getCompany();
  const extras: NotaireExtras = { associe: associe?.trim() || undefined };
  try {
    const { kvGet } = await import('./app-store.js');
    Object.assign(extras, JSON.parse((await kvGet('notaire:faits')) ?? '{}') as NotaireFacts);
  } catch { /* faits privés absents : texte générique */ }
  const { spec, misses } = applyModifs(buildNotaireSpec(c, extras), m);
  const { renderLocalPdf } = await import('./pro-doc.js');
  const pdf = await renderLocalPdf(spec);
  const { queueTelegramFile } = await import('../actions/handlers/nexus-relay.js');
  await queueTelegramFile(pdf.toString('base64'), 'FIK_Conciergerie_dossier_notaire.pdf',
    `📄 Dossier pour le notaire — FIK Conciergerie (${spec.sections.length} parties). Forme conseillée : ${extras.associe ? 'SARL' : 'EURL'} ; la SEL ne convient pas.`);
  return `✅ Dossier notaire envoyé sur Telegram en PDF (${spec.sections.length} parties : activités, fonctionnement, travail avec les propriétaires, forme de société, objet social, questions au notaire, documents et étapes). Forme conseillée : ${extras.associe ? `SARL avec ${extras.associe}` : 'EURL (seul)'} ; SEL = non (professions libérales).\nModifications appliquées : ${list(m)}${misses.length ? `\n⚠️ Rien trouvé à retirer pour : ${misses.map(x => `« ${x} »`).join(', ')} (déjà absent du dossier).` : ''}`;
}
