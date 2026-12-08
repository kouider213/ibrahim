// 08/12/2026 Kouider : « j'ai besoin d'un document détaillé de tout ce que fait FIK Conciergerie, comment on travaille,
// pour le présenter à un notaire pour créer ma société ; est-ce qu'il me fait le bon truc (SEL ou autre) » puis
// « envoie-le-moi sur Telegram en pro, Dzaryx doit savoir le faire, n'oublie aucun détail ».
// → Dossier écrit ICI (pas par une IA : rien d'inventé), rempli avec la fiche société et la grille de gestion en direct,
//   rendu en PDF soigné (renderLocalPdf : couverture + sommaire) et envoyé sur Telegram. Outil ma_societe action dossier_notaire.
// Les règles algériennes sont des repères généraux, présentés comme « à confirmer avec le notaire ».
import type { DocSpec } from './pro-doc.js';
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
export interface NotaireFacts { residence?: string; pays?: string; ca?: string; margeSite?: string; margeReelle?: string; proprietaire?: string; brasDroit?: string }
export interface NotaireExtras extends NotaireFacts { gestionPct?: number; gestionPctMulti?: number; gestionMultiFrom?: number; gestionLongue?: string; associe?: string }

export function buildNotaireSpec(c: Company, x: NotaireExtras = {}): DocSpec {
  const pct = x.gestionPct ?? 20, pctMulti = x.gestionPctMulti ?? 18, multiFrom = x.gestionMultiFrom ?? 3;
  const longue = x.gestionLongue ?? '1 mois de loyer, une seule fois, quand le locataire signe';
  const done = (c.prep ?? []).map(k => PREP_FR[k]).filter(Boolean);
  const numeros = [c.rc && `RC ${c.rc}`, c.nif && `NIF ${c.nif}`, c.nis && `NIS ${c.nis}`, c.ai && `AI ${c.ai}`].filter(Boolean).join(' · ');
  const seul = !x.associe;
  const loin = x.residence ? `, qui réside ${x.residence} et gère l'activité à distance` : '';
  const prop = x.proprietaire ? `${x.proprietaire}, propriétaire du parc` : 'Le propriétaire du parc';
  const bras = x.brasDroit ?? 'Le bras droit sur place';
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
            { label: 'Âge minimum', value: '35 ans' },
          ] },
          { type: 'h2', text: 'Fiche d\'identité' },
          { type: 'bullets', items: [
            '**Nom officiel voulu** : FIK Conciergerie (sur Internet, aussi connue sous « FK Location » pour la recherche Google ; ce nom ne figure pas sur les documents légaux).',
            '**Agence** : rue Derbouz Draoua Houari, Hay Badr, Oran 31300.',
            '**Remise et retour des voitures** : aéroport d\'Oran Ahmed Ben Bella (Es-Sénia) ou agence de Hay Badr.',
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
            'Durée minimum 4 jours ; conducteur de 35 ans minimum (exigence de l\'assurance).',
            'Sans caution : passeport (ou carte d\'identité) et permis valides suffisent ; photo de la pièce d\'identité demandée à la réservation.',
            'Kilométrage illimité ; prix par jour affiché sur la fiche de chaque voiture, sans frais cachés.',
            'Seule option : siège bébé offert sur demande.',
            'Voitures phares : Hyundai Creta, Fiat 500X, Renault Duster.',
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
            `**Revenu de FIK** : ${pct} % des loyers encaissés (${pctMulti} % à partir de ${multiFrom} biens), rien si le bien n\'est pas loué ; ménage payé par le voyageur.`,
            `Location à l\'année : ${longue} pour trouver le locataire ; gestion mensuelle sur devis.`,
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
            '**Confirmation et acompte** : le client reçoit une confirmation écrite (dates, total, lieu de remise) et verse un acompte de 3 jours de location, déduit du total.',
            '**Contrat** : le contrat de location est signé en ligne avant l\'arrivée.',
            '**Remise de la voiture** : à l\'aéroport d\'Oran ou à l\'agence de Hay Badr ; à la remise, la location est réglée en totalité.',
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
            'Acompte de 3 jours puis solde à la remise de la voiture.',
            'Les clients de la diaspora paient en euros (prix affichés en euros sur le site).',
            'À organiser avec la société : encaissement en Algérie (compte en dinars, compte devises) et terminal de paiement.',
          ] },
        ],
      },
      {
        title: 'Organisation et partenaires',
        blocks: [
          { type: 'p', text: `Kouider est le seul dirigeant et le seul à traiter avec les clients. Les voitures et une partie des biens immobiliers appartiennent à des partenaires.` },
          { type: 'bullets', items: [
            `**Kouider** — fondateur : clients, réservations, prix, marketing, gestion. Dans la société : gérant et ${seul ? 'associé unique' : 'associé'}.`,
            `**${prop}** — possède les voitures louées et des biens immobiliers ; aucun contact avec les clients. Dans la société : partenaire fournisseur, **pas associé** ; un contrat de mise à disposition des véhicules est à prévoir.`,
            `**${bras}** — aide sur place à Oran. ${x.associe ? `Associé de la société.` : 'Associé possible plus tard, à décider.'}`,
            '**Autres propriétaires** — confient un logement à gérer ou une voiture à vendre : clients de la gestion de biens, avec un contrat de mandat.',
          ] },
          { type: 'h2', text: 'Répartition des revenus' },
          { type: 'bullets', items: [
            'Location d\'une voiture d\'un partenaire : le propriétaire reçoit son prix par jour fixé à l\'avance ; FIK garde le reste.',
            'Bien géré : FIK garde son pourcentage et reverse le loyer au propriétaire.',
            'Bien ou voiture appartenant à Kouider : tout le bénéfice revient à la société.',
          ] },
          { type: 'p', text: '**Point à signaler au notaire** : la société louera des voitures qui ne sont pas à son nom. Il faut savoir si la réglementation des agences de location l\'autorise, ou si les voitures doivent être au nom de la société (achat, apport ou location longue durée).' },
        ],
      },
      {
        title: 'Chiffres et modèle économique',
        blocks: [
          { type: 'p', text: `L'activité est encore petite et très saisonnière${x.ca ? ` : ${x.ca}` : ''}, concentrée sur l'été et les fêtes de fin d'année.` },
          { type: 'bullets', items: [
            ...(x.ca ? [`Chiffre d'affaires location : ${x.ca}.`] : []),
            ...(x.margeSite ? [`Marge par jour au prix du site : ${x.margeSite}.`] : []),
            ...(x.margeReelle ? [`Marge par jour quand le prix est négocié : ${x.margeReelle}.`] : []),
            'Acompte : 3 jours de location. Durée minimum : 4 jours.',
            'Saisons fortes : juillet-août et décembre (vacances de la diaspora).',
          ] },
          { type: 'p', text: 'Conséquence : les premières années, le chiffre d\'affaires restera bas. Il faut une structure dont les frais fixes (comptable, déclarations, sécurité sociale) restent supportables, mais qui couvre toutes les activités, ce que le statut auto-entrepreneur ne permet pas.' },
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
            'Contrats écrits avec les propriétaires des voitures et des biens.',
            ...(x.residence ? [`Tant que Kouider vit ${pays} : déclarer là-bas les parts, le compte bancaire algérien et les revenus (convention fiscale avec l'Algérie), avec un comptable de ce pays.`] : []),
          ] },
          ...(done.length ? [{ type: 'p' as const, text: `**Déjà fait** : ${done.join(', ')}.` }] : []),
          { type: 'p', text: 'Ces repères viennent du droit algérien en général : les montants, délais et conditions sont à confirmer avec le notaire ou un comptable, car ils peuvent changer avec la loi de finances.' },
        ],
      },
    ],
  };
}

/** Construit le dossier avec les données en direct, rend le PDF et l'envoie sur Telegram. */
export async function sendNotaireDossier(associe?: string): Promise<string> {
  const { getCompany } = await import('./company.js');
  const c = await getCompany();
  const extras: NotaireExtras = { associe: associe?.trim() || undefined };
  try {
    const { kvGet } = await import('./app-store.js');
    Object.assign(extras, JSON.parse((await kvGet('notaire:faits')) ?? '{}') as NotaireFacts);
  } catch { /* faits privés absents : texte générique */ }
  try {
    const g = await (await import('./gestion-biens.js')).grille();
    Object.assign(extras, { gestionPct: g.pct, gestionPctMulti: g.pctMulti, gestionMultiFrom: g.multiFrom, gestionLongue: g.longueRecherche });
  } catch { /* grille par défaut */ }
  const spec = buildNotaireSpec(c, extras);
  const { renderLocalPdf } = await import('./pro-doc.js');
  const pdf = await renderLocalPdf(spec);
  const { queueTelegramFile } = await import('../actions/handlers/nexus-relay.js');
  await queueTelegramFile(pdf.toString('base64'), 'FIK_Conciergerie_dossier_notaire.pdf',
    `📄 Dossier pour le notaire — FIK Conciergerie (${spec.sections.length} parties). Forme conseillée : ${extras.associe ? 'SARL' : 'EURL'} ; la SEL ne convient pas.`);
  return `✅ Dossier notaire envoyé sur Telegram en PDF (${spec.sections.length} parties : activités, fonctionnement, partenaires, chiffres, forme de société, objet social, questions au notaire, documents et étapes). Forme conseillée : ${extras.associe ? `SARL avec ${extras.associe}` : 'EURL (seul)'} ; SEL = non (professions libérales).`;
}
