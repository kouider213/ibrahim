// ACHAT-REVENTE (19/12) : les documents — annonce prête à publier (fr + nl), contrat de vente en PDF, registre Excel.
// Rien n'est inventé : l'annonce ne dit que ce que la fiche ou lui ont noté, et les défauts connus y sont écrits.
// Les noms et adresses du contrat ne sont jamais gardés : ils servent au PDF puis disparaissent.
import type { View } from './flip.js';
import { REPAIRS } from './flip-cost.js';

const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
const kms = (n: number) => `${n.toLocaleString('fr-FR').replace(/\s/g, ' ')} km`;
const NL: Record<string, string> = { 'Premier propriétaire': 'Eerste eigenaar', 'Carnet d\'entretien': 'Onderhoudsboekje', 'Distribution déjà faite': 'Distributie al vervangen', 'Contrôle technique annoncé en ordre': 'Keuring in orde', '2 clés': '2 sleutels', 'Pneus neufs': 'Nieuwe banden', Climatisation: 'Airco', 'Moins de 100 000 km': 'Minder dan 100 000 km', 'Boîte automatique': 'Automaat', Hybride: 'Hybride' };
const fuelNl = (f: string) => (/dies/i.test(f) ? 'diesel' : /hybr/i.test(f) ? 'hybride' : /ess/i.test(f) ? 'benzine' : f.toLowerCase());

export function saleAd(d: View): { titre: string; fr: string; nl: string; photos: string[]; prix: number | null; manque: string[] } {
  const i = d.infos ?? {}, done = new Set(d.etapes ?? []), fixed = done.has('repare'), bad = fixed ? [] : (d.trouve ?? []).map(x => REPAIRS[x]?.[0]).filter((x): x is string => !!x), ct = done.has('ct_vente'), cp = done.has('cp_vente');
  // « contrôle annoncé en ordre » était la phrase de l'ancien vendeur : dite seulement s'il l'a refait
  const plus = (i.plus ?? []).filter(x => !/Contrôle technique/.test(x)), prix = d.prix ?? d.plan?.affiche ?? null, head = [d.title, d.km ? kms(d.km) : '', i.carburant, i.boite].filter(Boolean).join(' · ');
  const manque = [...(!d.km ? ['les kilomètres'] : []), ...(!ct ? ['le contrôle technique pour la vente'] : []), ...(!cp ? ['le Car-Pass de moins de 2 mois'] : [])];
  const fr = [`${head}`, '', `${[i.ch ? `${i.ch} ch` : '', i.euro, i.couleur?.toLowerCase(), i.portes ? `${i.portes} portes` : ''].filter(Boolean).join(', ')}`, ...(plus.length ? ['', 'Ses points forts :', ...plus.map(x => `- ${x}`)] : []), ...(fixed || ct || cp ? ['', 'En ordre :', ...(ct ? ['- Contrôle technique pour la vente passé'] : []), ...(cp ? ['- Car-Pass fourni'] : []), ...(fixed ? ['- Réparations faites, factures disponibles'] : [])] : []),
    ...(bad.length ? ['', 'À savoir :', ...bad.map(x => `- ${x}`)] : []), '', ...(prix ? [`Prix : ${eur(prix)}`] : []), 'Visible sur rendez-vous, essai possible.'].filter((x, k, l) => !(x === '' && l[k - 1] === '')).join('\n');
  const nl = [[d.title, d.km ? kms(d.km) : '', i.carburant ? fuelNl(i.carburant) : '', i.boite ? (/auto/i.test(i.boite) ? 'automaat' : 'manueel') : ''].filter(Boolean).join(' · '), ...(plus.filter(x => NL[x]).length ? ['', 'Troeven:', ...plus.filter(x => NL[x]).map(x => `- ${NL[x]}`)] : []), ...(ct || cp ? ['', ...(ct ? ['- Gekeurd voor verkoop'] : []), ...(cp ? ['- Car-Pass aanwezig'] : [])] : []), ...(bad.length ? ['', 'Goed om te weten: er zijn nog herstellingen nodig, vraag gerust naar de details.'] : []), '', ...(prix ? [`Prijs: ${eur(prix)}`] : []), 'Te bezichtigen op afspraak, proefrit mogelijk.'].join('\n');
  return { titre: [d.title, d.km ? kms(d.km) : '', plus[0] ?? ''].filter(Boolean).join(' · ').slice(0, 60), fr, nl, prix, manque, photos: ['Avant, 3/4 gauche', 'Avant, 3/4 droit', 'Arrière, 3/4 gauche', 'Arrière, 3/4 droit', 'Tableau de bord, moteur allumé', 'Compteur : kilomètres bien lisibles', 'Sièges avant', 'Sièges arrière', 'Coffre ouvert', 'Moteur', 'Un pneu de près', 'Chaque défaut, honnêtement'] };
}

const txt = (v: unknown, n = 90) => String(v ?? '').replace(/[^\p{L}\p{N}\p{P}\p{Z}€+]/gu, ' ').replace(/[^\u0020-\u00ff€’–]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
/** Contrat de vente simple, une page. Ce qui n'est pas rempli reste une ligne à compléter au stylo. */
export async function contractPdf(d: View, b: Record<string, unknown>): Promise<{ name: string; base64: string }> {
  const PDF = (await import('pdfkit')).default, doc = new PDF({ size: 'A4', margin: 50 }), ch: Buffer[] = []; doc.on('data', (c: Buffer) => ch.push(c)); const end = new Promise<Buffer>(r => doc.on('end', () => r(Buffer.concat(ch))));
  const achat = b['type'] === 'achat', prix = Number(b['prix']) || (achat ? d.achat ?? d.demande : d.vendu ?? d.prix) || 0, L = 50, W = 495, dots = '.'.repeat(58);
  const H = (t: string) => { doc.moveDown(0.9); doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#14213D').text(t, L, doc.y, { width: W }); doc.moveTo(L, doc.y + 2).lineTo(L + W, doc.y + 2).strokeColor('#C9A227').lineWidth(0.8).stroke(); doc.moveDown(0.5); };
  const P = (t: string) => { doc.font('Helvetica').fontSize(10).fillColor('#20262E').text(t, L, doc.y, { width: W, lineGap: 3 }); }, F = (l: string, v: string) => P(`${l} : ${v || dots}`);
  doc.font('Helvetica-Bold').fontSize(17).fillColor('#14213D').text('Contrat de vente d\'un véhicule d\'occasion', L, 48, { width: W, align: 'center' }); doc.font('Helvetica').fontSize(9.5).fillColor('#68707A').text('Verkoopovereenkomst tweedehands voertuig', { width: W, align: 'center' });
  H('Le vendeur'); F('Nom et prénom', txt(b['vendeur'])); F('Adresse', txt(b['vendeurAdresse'], 120)); F('N° de carte d\'identité', '');
  H('L\'acheteur'); F('Nom et prénom', txt(b['acheteur'])); F('Adresse', txt(b['acheteurAdresse'], 120)); F('N° de carte d\'identité', '');
  H('Le véhicule'); F('Marque et modèle', txt(d.title)); F('Numéro de châssis', txt(b['chassis'], 20).toUpperCase()); F('Année', d.year ? String(d.year) : ''); F('Kilomètres au compteur', d.km ? kms(d.km) : ''); F('Remis avec', 'certificat d\'immatriculation, certificat de conformité, Car-Pass, contrôle technique, ....... clé(s)');
  const bad = (d.etapes ?? []).includes('repare') ? [] : (d.trouve ?? []).map(x => REPAIRS[x]?.[0]).filter(Boolean); F('Défauts connus et acceptés', txt(b['defauts'], 240) || (achat ? '' : bad.join(', ')));
  H('Le prix'); P(`Prix total : ${prix ? `${prix.toLocaleString('fr-FR').replace(/\s/g, ' ')} euros` : dots}`); P(`Payé par : ${b['paiement'] === 'cash' ? 'espèces (3 000 euros au maximum par la loi si une des parties est un professionnel)' : 'virement instantané'}, reçu avant la remise des clés.`);
  H('Les deux parties déclarent'); for (const t of ['Le vendeur est propriétaire du véhicule, qui n\'est ni volé, ni gagé, ni en leasing.', 'Les kilomètres affichés sont, à sa connaissance, les kilomètres réels.', 'L\'acheteur a vu et essayé le véhicule et l\'accepte dans l\'état décrit ci-dessus.', 'Une garantie légale s\'applique si le vendeur est un professionnel : ce contrat ne peut pas la retirer.', 'L\'acheteur devient responsable du véhicule (amendes, assurance, accidents) à partir de la date et de l\'heure ci-dessous.']) P(`- ${t}`);
  doc.moveDown(1); P('Fait en deux exemplaires à ....................................., le ....... / ....... / ............. à ....... h .......'); doc.moveDown(1.2);
  const y = doc.y; doc.font('Helvetica-Bold').fontSize(10).text('Signature du vendeur', L, y, { width: 220 }); doc.text('Signature de l\'acheteur', L + 270, y, { width: 220 }); doc.font('Helvetica').fontSize(8.5).fillColor('#68707A').text('« Lu et approuvé »', L, y + 15, { width: 220 }); doc.text('« Lu et approuvé »', L + 270, y + 15, { width: 220 });
  doc.end(); return { name: `contrat-${achat ? 'achat' : 'vente'}-${d.title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-')}.pdf`, base64: (await end).toString('base64') };
}

/** Registre : une ligne par voiture achetée. Utile pour un comptable ou le guichet d'entreprises. */
export async function registerXlsx(l: View[], name: string | null): Promise<{ name: string; base64: string; n: number }> {
  const X = (await import('exceljs')).default, wb = new X.Workbook(), ws = wb.addWorksheet('Registre', { views: [{ state: 'frozen', ySplit: 1 }] }), c = l.filter(d => d.achat != null).sort((a, b) => (a.achatLe ?? '').localeCompare(b.achatLe ?? '')), E = '#,##0.00 "€"', day = (x?: string) => (x ? new Date(`${x.slice(0, 10)}T00:00:00Z`) : null);
  ws.columns = [['Achetée le', 13], ['Véhicule', 28], ['Année', 9], ['Km', 11], ['Prix d\'achat', 14], ['Frais', 13], ['Coût total', 14], ['Vendue le', 13], ['Prix de vente', 14], ['Bénéfice', 14], ['Jours', 8], ['État', 12], ['Partage', 18]].map(([header, width]) => ({ header: header as string, width: width as number }));
  for (const d of c) ws.addRow([day(d.achatLe), d.title, d.year ?? null, d.km ?? null, d.achat, d.math.cout - (d.achat ?? 0), d.math.cout, day(d.venduLe), d.vendu ?? null, d.math.gain, d.math.jours, { achetee: 'Achetée', en_vente: 'En vente', vendue: 'Vendue', a_voir: 'À voir', laissee: 'Laissée' }[d.etat], d.shared && name ? `Avec ${name}` : 'Seul']);
  const n = c.length; if (n) { const r = ws.addRow(['Total', '', '', '', ...['E', 'F', 'G'].map(k => ({ formula: `SUM(${k}2:${k}${n + 1})` })), '', ...['I', 'J'].map(k => ({ formula: `SUM(${k}2:${k}${n + 1})` }))]); r.font = { bold: true }; }
  for (const k of ['E', 'F', 'G', 'I', 'J']) ws.getColumn(k).numFmt = E; for (const k of ['A', 'H']) ws.getColumn(k).numFmt = 'dd/mm/yyyy'; ws.getColumn('D').numFmt = '#,##0';
  const h = ws.getRow(1); h.height = 26; h.eachCell(x => { x.font = { bold: true, color: { argb: 'FFFFFFFF' } }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14213D' } }; x.alignment = { vertical: 'middle', wrapText: true }; });
  return { name: 'registre-achat-revente.xlsx', base64: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64'), n };
}
