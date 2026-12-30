import { prixAt, tarifFor } from './snus-prix.js';
import { isCarCapital, stripCtx } from './strip-ctx.js';
// ARGENT EN DIRECT (02/11/2026, Kouider : « Dzaryx invente des chiffres ; je lui dis ce que je gagne, il doit l'enregistrer,
// savoir ce que j'ai gagné hier / aujourd'hui, quel jour je gagne le plus, et donner les VRAIS chiffres : salaire, capital 15k,
// cash… »). Constat : « hier je fais 300 € avec le snus, je suis à 2 400 € en cash » → le cerveau a répondu « ✅ Noté » SANS
// rien enregistrer, puis « 7 950 € au total » (inventé ; vrai total = épargne + cash).
// → Ces phrases sont lues et exécutées PAR LE CODE (comme le GPS de vie), la réponse vient des données, jamais de l'IA.
// Données PRIVÉES (app_kv perso:journal / perso:finances) : aucun chiffre dans ce dépôt public.
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';
import { loadFinances } from './perso-finances.js';
import { aliasHit } from './stock-produits.js';
/** 09/12 : « 3 velo 5 à Karim », « 10 pièces pour Sofiane » → nom du client (mot avec majuscule après à/pour, pas un prix ni un jour). */
const NOT_WHO = /^(?:Lot|Cash|Prix|Moi|Lui|Elle|Hier|Aujourd|Demain|Lundi|Mardi|Mercredi|Jeudi|Vendredi|Samedi|Dimanche)/i;
export function whoOf(msg: string): { who?: string } {
  const m = msg.match(/(?:^|\s)(?:à|a|pour|chez)\s+([A-ZÀ-Ý][\p{L}'-]{1,20}(?:\s+[A-ZÀ-Ý][\p{L}'-]{1,20})?)/u);
  return m && !NOT_WHO.test(m[1]!) && !aliasHit(m[1]!) ? { who: m[1]! } : {};   // un modèle du catalogue privé n'est pas un client
}

type Entry = { d: string; t: 'vente' | 'achat' | 'depense'; cat: string; amount: number; mode: 'cash' | 'carte'; note?: string; at?: number };
const J = 'perso:journal', CASH_LOG = 'perso:cash_log';
/** Livre de caisse (08/11) : chaque mouvement, avec le solde après. Sert au récap et à sa courbe. */
export type CashLog = { at: number; d: string; delta: number; cash: number; why: string; kind: 'vente' | 'commande' | 'depense' | 'retrait' | 'ajout' | 'ecart' | 'correction' };
export const readCashLog = () => kvJson<CashLog[]>(CASH_LOG, []);
export async function logCash(e: Omit<CashLog, 'at'>): Promise<void> { const l = await readCashLog(); l.push({ at: Date.now(), ...e }); await kvPut(CASH_LOG, l.slice(-3000)); }
const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`;
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const wd = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
const label = (d: string) => `${DAYS[wd(d)]} ${dm(d)}`;

export type MoneyCommand = {
  sale?: { amount: number; date: string; cat: string };
  cash?: number;
  cashDelta?: number;   // 03/11 : mouvement de caisse sans total (« j'ai pris 200 du cash ») → appliqué au cash enregistré
  cashCalc?: string;    // le calcul fait, montré à Kouider (« 2 200 € + 400 € récupérés »)
  ask?: { kind: 'total' | 'cash' | 'gains' | 'best' | 'recap' | 'stockvalue'; from?: string; to?: string; title?: string };
  /** Argent sorti de la caisse avec un motif : « -900 pour une commande », « j'ai pris 60 pour les courses » */
  out?: { amount: number; kind: 'achat' | 'depense'; cat: string; date: string; left?: number };
  /** 11/11 : « aucun / rien gagné aujourd'hui, pas eu le temps » → journée à 0 € (05/11 : « ⚠️ Je n'ai pas exécuté cette action ») */
  zero?: { date: string };
  /** 27/11 « 3 pièces », « 10 pièces à 5 », « 12 pièces lot » = des PIÈCES de snus (prix calculé comme dans l'app) */
  pieces?: { qty: number; tarif: string; date: string; pid?: string; who?: string; total?: number };
  /** 27/11 « j'ai 12000 sur le compte » (exemple), « épargne 12 000 » (la réponse elle-même disait de l'écrire comme ça, et rien n'était compris) */
  savings?: number;
  /** 27/11 soir « j'ai dû prendre -20 € sur le cash d'aujourd'hui » = pris sur les VENTES DU JOUR (pas le cash global) */
  take?: { amount: number; date: string };
  /** 27/11 soir « aujourd'hui je suis à 70 », « corrige le montant du jour à 70 » = il fixe lui-même l'argent du jour */
  setDay?: { amount: number; date: string };
};

const MONEY = /tous revenus confondus|montant total|gagn|vend|ventes?\b|encaiss|cash|caisse|liquide|snus|argent|€|euros?\b|capital|fortune|patrimoine|tout confondu|au total|en tout|combien d.argent|j.ai combien\s*\??\s*$|b[ée]n[ée]f|thune|rentr[ée]|[ée]pargne/i;   // 02/11 « j'ai combien au total ? » partait au cerveau (risque de chiffre inventé)
const OTHER = /calori|kcal|\bpas\b|km\b|kg\b|kilos?|séance|seance|sommeil|dormi|course[s]? (?:à|a) pied/i;
const FIK_ONLY = /\b(fik|locations?|voitures?|clio|clients?|r[ée]servations?|bookings?|conciergerie|sites?)\b/i;

function parseNum(s: string): number | null {
  const m = s.match(/(\d{1,3}(?:[\s. ]\d{3})+|\d+(?:[.,]\d+)?)\s*(k\b)?/i);
  if (!m) return null;
  let v = parseFloat(m[1]!.replace(/[\s. ](?=\d{3}\b)/g, '').replace(',', '.'));
  if (m[2]) v *= 1000;
  return Number.isFinite(v) ? v : null;
}

/** Jour visé : « hier », « avant-hier », « mardi », « le 30 », sinon aujourd'hui. */
export function dayOf(msg: string, today: string): string | null {
  if (/avant[- ]hier/i.test(msg)) return addDays(today, -2);
  if (/\bhier\b/i.test(msg)) return addDays(today, -1);
  if (/aujourd|ce soir|ce matin|\bce jour\b/i.test(msg)) return today;
  const w = msg.toLowerCase().match(/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/);
  if (w) { const t = DAYS.indexOf(w[1]!); let d = today; for (let i = 0; i < 7 && wd(d) !== t; i++) d = addDays(d, -1); return d; }
  // 20/12 : « le 28 » dit un 20 décembre partait en décembre de l'année d'AVANT, et « le 28 décembre » ignorait le mois.
  const n = msg.match(/\b(?:le|du)\s+(\d{1,2})(?:er)?(?!\d)(?:\/(\d{1,2})\b|\s+(janv|f[ée]vr|mars\b|avr|mai\b|juin|juil|ao[uû]t|sept|oct|nov|d[ée]c)[\p{L}.]*)?/iu);
  if (n) {
    const day = Number(n[1]), MO = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
    const said = n[2] ? Number(n[2]) : n[3] ? MO.indexOf(n[3].toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')) + 1 : 0;
    let y = Number(today.slice(0, 4)), mo = said || Number(today.slice(5, 7));
    if (day < 1 || day > 31 || mo < 1 || mo > 12) return null;
    // Une vente est toujours passée : mois dit → année d'avant si c'est à venir ; sans mois → le dernier mois qui a eu ce jour
    for (let i = 0; i < 12; i++) {
      const d = `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (d <= today && day <= new Date(Date.UTC(y, mo, 0)).getUTCDate()) return d;
      if (said) y--; else if (--mo < 1) { mo = 12; y--; }
    }
  }
  return null;
}

const OUT_CATS: Array<[RegExp, 'achat' | 'depense', string]> = [
  [/command|stock|fournisseur|marchandise|\brecharge/i, 'achat', 'snus'],
  [/\bfik\b/i, 'depense', 'fik'],
  [/courses?\b|supermarch|lidl|aldi|carrefour|colruyt|delhaize|auchan/i, 'depense', 'courses'],
  [/essence|diesel|gasoil|carburant|\bplein\b/i, 'depense', 'essence'],
  [/resto|restaurant|kebab|mcdo|burger|pizza|manger|\bcaf[ée]\b/i, 'depense', 'restaurant'],
  [/v[êe]tement|habits?\b|chaussure|basket/i, 'depense', 'vêtements'],
  [/loyer|factur|assurance|amende|imp[ôo]t/i, 'depense', 'factures'],
  [/pharmacie|m[ée]decin|docteur|dentiste/i, 'depense', 'santé'],
  [/cadeau/i, 'depense', 'cadeaux'],
  [/ibrahim|couches?\b|jouet|b[ée]b[ée]|\benfant|\bfils\b/i, 'depense', 'enfant'],
  [/famille|ma femme|m[èe]re|maman|p[èe]re|papa|s[oœ]eur|fr[èe]re/i, 'depense', 'famille'],
  [/garage|r[ée]paration|lavage|pneu|voiture|contr[ôo]le technique/i, 'depense', 'voiture'],
  [/\bsalle\b|\bsport\b|prot[ée]ine|cr[ée]atine/i, 'depense', 'sport'],
  [/achat|achet|shopping/i, 'depense', 'achats divers'],
];
const CASH_WORD = '(?:(?:en|de|du|dans|sur)\\s+(?:la\\s+|le\\s+|mon\\s+|ma\\s+)?(?:cash|caisse|liquide)\\s*)?';
const AMOUNT = '((?:\\d{1,3}(?:[\\s.]\\d{3})+|\\d+(?:[.,]\\d+)?)(?:\\s*k\\b)?)\\s*(€|euros?)?\\s*';

/** 08/11 « -900 pour une commande », « moins 60 courses », « j'ai pris 900 du cash pour une commande, il me reste 1060 ». */
function parseCashOut(msg: string, today: string): MoneyCommand['out'] | null {
  if (/\?\s*$|combien/i.test(msg) || msg.length > 200) return null;
  const signed = new RegExp(`^\\s*(?:[-−–]|moins\\s)\\s*${AMOUNT}${CASH_WORD}(pour\\s+)?(.+)$`, 'iu').exec(msg);
  const verb = signed ? null : new RegExp(`\\b(?:j.ai|je)\\s+(pris|prend|prends|retir\\p{L}*|sorti|enlev\\p{L}*|utilis\\p{L}*|d[ée]pens\\p{L}*|pay[ée])\\s+${AMOUNT}(${CASH_WORD})(?:pour|en|de)\\s+(.+)$`, 'iu').exec(msg);
  const m = signed ?? verb;
  if (!m) return null;
  const rawNum = signed ? m[1]! : m[2]!, unit = signed ? m[2] : m[3], reasonAll = (signed ? m[4]! : m[5]!).trim();
  const amount = parseNum(rawNum);
  if (amount === null || amount < 1 || amount > 100_000) return null;
  if (/^(kg|kilos?|g\b|km|cm|kcal|min|h\b|demis?|comprim|cash|caisse|liquide)/i.test(reasonAll) || /calori|kcal|\bkg\b|\bdemis?\b|comprim/i.test(reasonAll)) return null;
  const reason = reasonAll.replace(/\s*[,.;]?\s*(?:donc\s+|et\s+)?(?:il\s+me\s+reste|je\s+suis\s+[àa]|retomb\p{L}*).*$/iu, '').trim();
  const found = OUT_CATS.find(([re]) => re.test(reason));
  const cashWord = verb ? Boolean(m[4]?.trim()) : true;
  if (verb) {
    const paidOnly = /d[ée]pens|pay/i.test(m[1]!);   // « j'ai payé 50 » sans le mot cash = peut-être la carte
    if (paidOnly && !cashWord) return null;
    if (!found && !cashWord && !unit) return null;   // « j'ai pris 2 pour dormir » n'est pas de l'argent
  } else if (!found && !m[3]) return null;   // « -3 ça va » : il faut « pour » ou un motif connu
  const left = /(?:il\s+me\s+reste|je\s+suis\s+[àa]|retomb\p{L}*\s+[àa])\s+(\d[\d\s.,]*\s*k?)/iu.exec(reasonAll);
  const leftN = left ? parseNum(left[1]!) : null;
  const clean = reason.replace(/^(?:les?\s+|la\s+|l.|une?\s+|des\s+|mon\s+|ma\s+|mes\s+|du\s+)/i, '').slice(0, 30).trim().toLowerCase();
  return { amount: Math.round(amount), kind: found?.[1] ?? 'depense', cat: found?.[2] ?? (clean || 'divers'), date: dayOf(msg, today) ?? today, ...(leftN !== null ? { left: Math.round(leftN) } : {}) };
}

export function parseMoneyCommand(raw: string): MoneyCommand | null {
  let msg = raw;
  msg = stripCtx(msg);
  if (isCarCapital(msg)) return null;   // son capital achat-revente : outil capital_voitures
  msg = msg.replace(/^CONFIRM[ÉE] AU T[ÉE]L[ÉE]PHONE\s*:\s*/i, '').trim();
  msg = msg.replace(/[’‘`´]/g, "'").replace(/\bsnu\b/gi, 'snus');
  // 06/11 fautes SMS : « cmb jai gagné ojd »
  msg = msg.replace(/\b(?:cmb|cbn|conbien)\b/gi, 'combien').replace(/\bjai\b/gi, "j'ai").replace(/\b(?:ojd|auj|ajd|aujourdhui|aujaurdhui)\b/gi, "aujourd'hui").replace(/\b(?:gagner|gagne)\b/gi, 'gagné');   // 05/11 banc : « snu 170 »
  // 07/11 « +200 euro en cas> aujourd'hui » : faute sur cash → rien noté, le cerveau a sorti la fortune. « en cas de » reste intact.
  msg = msg.replace(/(\d[\d\s.,]*\s*k?\s*(?:€|euros?|e)?\s*(?:en|de|du)\s+)(?:cas|cach|cashe|kash|cahs|csh|cassh)(?![\p{L}]|\s+(?:de|d'|où|ou)\b)[^\p{L}\d\s]*/giu, '$1cash ');
  const today = localNow().date;
  if (msg.length <= 160 && !/\?|[1-9]/.test(msg) && /\b(aucun|aucune|rien|z[ée]ro|0|pas)\b/i.test(msg)
    && /\b(gagn[ée]?\w*|vendu|vente|encaiss\w*)\b/i.test(msg) && !/\b(demain|hier|semaine|mois)\b/i.test(msg)) return { zero: { date: today } };
  {
    // 27/11 : pièces de snus (l'app compte en pièces : 6 €, lot dès 10 à 5 €, ristourne 5 €)
    const pc = msg.match(/(?:^|\s|\+)(\d{1,3})\s*pi[eè]ces?\b(?:\s*(?:de\s*)?snus)?(?:[^\d?]{0,12}?(?:à|a)\s*([4-9])\s*(?:€|e\b|euros?)?)?(\s*(?:en\s*)?lot)?/i);
    if (pc && !/\?|combien|appart|logement|maison|chambre|\bf[1-6]\b|studio|pi[eè]ces? (?:détachée|auto|moteur)/i.test(msg)) {
      const qty = Number(pc[1]);
      if (qty >= 1 && qty <= 500) return { pieces: { qty, ...tarifFor(qty, pc[2] ? Number(pc[2]) : undefined, !!pc[3]), date: dayOf(msg, today) ?? today, ...(aliasHit(msg) ? { pid: aliasHit(msg)! } : {}), ...whoOf(msg) } };
    }
    // 12/12 : « hier j'ai vendu 20 snus » était lu 20 € → « vendu N snus » (sans €) = N PIÈCES (« snus 150 » seul reste des euros)
    const vt = msg.match(/\bvendu\s+(\d{1,3})\s+(?:snus|boites?|boîtes?|pi[eè]ces?)\s+(?:pour|à|a)\s+(\d{1,4})\s*(?:€|e\b|euros?)\s*(?:en tout|au total)?/i);
    if (vt && !/\?|combien/i.test(msg) && Number(vt[1]) >= 1 && Number(vt[2]) > Number(vt[1]) * 2) {
      return { pieces: { qty: Number(vt[1]), tarif: 'libre', total: Number(vt[2]), date: dayOf(msg, today) ?? today, ...(aliasHit(msg) ? { pid: aliasHit(msg)! } : {}), ...whoOf(msg) } };
    }
    const vs = msg.match(/\bvendu\s+(\d{1,3})\s+(?:snus|boites?|boîtes?)\b(?!\s*(?:pour|à|a)\s*\d+\s*(?:€|e\b|euros?))/i);
    if (vs && !/\?|combien|€|euros?\b/i.test(msg)) {
      const qty = Number(vs[1]); const at = msg.match(/(?:à|a)\s*([4-9])\s*(?:€|e\b|euros?)?/i);
      if (qty >= 1 && qty <= 300) return { pieces: { qty, ...tarifFor(qty, at ? Number(at[1]) : undefined, /\blot\b/i.test(msg)), date: dayOf(msg, today) ?? today, ...(aliasHit(msg) ? { pid: aliasHit(msg)! } : {}), ...whoOf(msg) } };
    }
    // « 3 <modèle> », « hier 2 <modèle> à 5 » : un nombre + un produit de SON catalogue (privé) = des pièces de ce produit
    const pid = !/\?|combien/i.test(msg) ? aliasHit(msg) : null;
    const nq = pid ? msg.match(/(?:^|\s|\+)(\d{1,3})\s+(?![\d])/) : null;
    if (pid && nq) {
      const qty = Number(nq[1]); const at = msg.match(/(?:à|a)\s*([4-9])\s*(?:€|e\b|euros?)?\s*$/i);
      if (qty >= 1 && qty <= 500) return { pieces: { qty, ...tarifFor(qty, at ? Number(at[1]) : undefined, /\blot\b/i.test(msg)), date: dayOf(msg, today) ?? today, pid, ...whoOf(msg) } };
    }
  }
  {
    // 27/11 soir : l'ARGENT DU JOUR (ventes du jour − ce qu'il a pris dessus)
    const dayRef = /aujourd'hui|\bdu jour\b|de la journ[ée]e|\bce jour\b|\bhier\b/i.test(msg);
    const noQ = !/\?|combien/i.test(msg) && !/au total|en tout|tout confondu|[ée]pargne|sur (?:le|mon) compte/i.test(msg);
    // 29/11 banc : « j'ai pris 200 du cash hier donc je suis retombé à 2200 mais aujourd'hui je récupère 400 » = CASH GLOBAL
    // (un total « retombé à / il me reste ») → pas l'argent du jour (« il te reste -90 € »)
    const globalTotal = /retomb\p{L}*|il me reste|r[ée]cup[èe]r\p{L}*/iu.test(msg);
    if (dayRef && noQ && !globalTotal && /cash|caisse|argent|ventes?\b|recette|sous\b|snus|thune/i.test(msg)) {
      const tk = msg.match(/(?:pris|prendre|prends|pioch\p{L}*|retir\p{L}*|enlev\p{L}*|sorti\p{L}*|utilis\p{L}*|emprunt\p{L}*)\D{0,14}?(\d[\d\s.,]*)/iu)
        ?? (/\b(?:sur|de|du|dans)\b/i.test(msg) ? msg.match(/(?:^|\s)(?:[−–-]|moins)\s*(\d[\d\s.,]*)/i) : null);
      const tv = tk ? parseNum(tk[1]!) : null;
      if (tv !== null && tv >= 1 && tv <= 100_000) return { take: { amount: Math.round(tv * 100) / 100, date: dayOf(msg, today) ?? today } };
    }
    const sd = noQ && dayRef ? (msg.match(/(?:aujourd'hui|du jour|de la journ[ée]e|hier)\D{0,40}?(?:je suis|j'en suis|on est|c'est|corrig\p{L}*|mets?|en vrai)\s*(?:(?:à|a)\s*)?(\d[\d\s.,]*)\s*(?:€|euros?)?\s*$/iu)
      ?? msg.match(/(?:je suis|j'en suis|corrig\p{L}*)\D{0,40}?(?:(?:à|a)\s*)(\d[\d\s.,]*)\s*(?:€|euros?)?\s*(?:pour\s+)?(?:aujourd'hui|du jour|hier)\s*$/iu)) : null;
    const sd2 = !sd && noQ && dayRef ? msg.match(/corrig\p{L}*\D{0,40}?(?:jour|aujourd'hui|hier)\D{0,10}?(?:à|a)\s*(\d[\d\s.,]*)/iu) : null;
    const sv0 = (sd ?? sd2) ? parseNum((sd ?? sd2)![1]!) : null;
    if (sv0 !== null && sv0 >= 0 && sv0 <= 100_000 && !/caisse|en cash/i.test(msg)) return { setDay: { amount: Math.round(sv0 * 100) / 100, date: dayOf(msg, today) ?? today } };
  }
  {
    const sv = msg.match(/(?:[ée]pargne|sur (?:le|mon) compte(?: en banque)?|en banque|compte bancaire)\D{0,25}?(\d[\d\s.,]*)\s*(k)?\b|(\d[\d\s.,]*)\s*(k)?\s*(?:€|euros?)?\s*(?:sur (?:le|mon) compte|en banque|d.[ée]pargne)/i);
    if (sv && !/\?|combien/i.test(msg)) {
      const n = Number(String(sv[1] ?? sv[3]).replace(/[\s.]/g, '').replace(',', '.')) * ((sv[2] ?? sv[4]) ? 1000 : 1);
      if (n >= 100 && n < 10_000_000) {
        const cash = msg.match(/(\d[\d\s.,]*)\s*(k)?\s*(?:€|euros?)?\s*(?:en |de )?(?:cash|liquide|caisse)/i);
        return { savings: Math.round(n), ...(cash ? { cash: Number(cash[1]!.replace(/[\s.]/g, '').replace(',', '.')) * (cash[2] ? 1000 : 1) } : {}) };
      }
    }
  }
  // 27/11 soir « je sais même pas à combien je suis aujourd'hui » (aucun mot d'argent → rien, puis le cerveau sortait le cash global)
  if (msg.length <= 120 && /combien|j'en suis/i.test(msg) && /je suis|j'en suis|j'ai\b|on est|ça fait/i.test(msg) && !/au total|en tout|tout confondu|gagn|vendu|kg|kilos?|km|(?:de|mes|\d) pas\b|calori|séance|minutes?|heures?|clients?|messages?/i.test(msg)) {
    const dq = dayOf(msg, today);
    if (dq) return { ask: { kind: 'gains', from: dq, to: dq, title: dq === today ? "aujourd'hui" : dq === addDays(today, -1) ? 'hier' : label(dq) } };
  }
  // 01/12 (29/11 « si je revends tout mon stock de snus je gagne combien ? » → répondu « tes gains notés ») : valeur du stock
  if (msg.length <= 200 && /stock/i.test(msg) && /revend|vend|gagn|rapport|vaut|valeur|b[ée]n[ée]f|combien/i.test(msg) && !/commande|arrivage|il me reste \d|j'ai (?:compt|re[çc]u)/i.test(msg)) return { ask: { kind: 'stockvalue' } };
  const cashOut = msg ? parseCashOut(msg, today) : null;
  if (cashOut) return { out: cashOut };
  // 08/11 « fais-moi le récap de mon argent depuis le début », « bilan de mon cash du mois »
  if (msg.length <= 200 && /r[ée]cap|bilan|rapport|document/i.test(msg) && /argent|cash|capital|finances?|mes gains|mes d[ée]penses/i.test(msg) && !/\bfik\b|locations?/i.test(msg)) {
    if (/depuis (?:le d[ée]but|qu.on|que on)|depuis toujours|tout l.historique/i.test(msg)) return { ask: { kind: 'recap', to: today, title: 'depuis le début' } };
    if (/mois dernier|le mois pass/i.test(msg)) { const d = new Date(`${today.slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); const m = d.toISOString().slice(0, 7); return { ask: { kind: 'recap', from: `${m}-01`, to: `${m}-${new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()}` } }; }
    return { ask: { kind: 'recap', from: `${today.slice(0, 7)}-01`, to: today, title: 'de ce mois' } };
  }
  if (!msg || msg.length > 300 || !MONEY.test(msg) || OTHER.test(msg)) return null;
  const question0 = /\?|combien|quel(?:le)?s? jours?|meilleur jour|j.en suis|je suis (?:à|a) combien|c.est quoi mon|quel(?:le)? est (?:mon|ma) (?:cash|caisse|liquide)|dis[- ]moi/i.test(msg);
  // 08/11 appel : « et au total tout confondu depuis le début » (sans « ? » à l'oral, sans chiffre) = une question, pas un enregistrement
  // 01/12 « Est mon argent total » partait au cerveau → outil fortune (sans le bénéfice FIK) ≠ app
  const question = question0 || (!/\d/.test(msg) && /tout confondu|tous revenus confondus|au total|en tout|montant total|argent total|mon total|total de mon argent/i.test(msg));
  const snus = /snus/i.test(msg);
  if (/combien de (?!fric|thune|sous|argent|cash|liquide)\p{L}/iu.test(msg) && !/gagn|vend|encaiss|€|euros?\b/i.test(msg)) return null;   // « combien de messages/clients au total » ≠ argent
  if (FIK_ONLY.test(msg) && !snus && !/tout confondu/i.test(msg)) return null;
  // 05/11 banc : « 230 millions ça fait combien en euros ? » partait en « tes gains » → conversion de devises, pas son argent
  if (/\b(millions?|milliards?|dinars?|\bda\b|dzd|centimes?|en euros?\s*\?|en dinars?|au square|taux|convert|change)\b/i.test(msg) && !/snus|caisse|j.ai (fait|vendu|gagn)/i.test(msg)) return null;
  // 05/11 banc : « combien on a gagné ce mois-ci » = FIK (le « on » = Kouider + Houari), pas sa caisse snus perso
  if (/\b(on a|on s.est fait|on fait|nous avons|on gagne|on encaisse|qu.on a)\b/i.test(msg) && !snus && !/cash|caisse|liquide|perso|moi seul|tout confondu/i.test(msg)) return null;   // « combien de clients au total » = FIK, pas l'argent perso   // CA FIK = réservations : autre outil
  const out: MoneyCommand = {};

  if (question) {
    const dq = dayOf(msg, today);
    if (/quel(?:le)?s? jours?|meilleur jour|jour o[ùu]/i.test(msg) && /gagn|vend|plus|meilleur|rapport/i.test(msg)) out.ask = { kind: 'best' };
    // 27/11 soir « je sais même pas à combien je suis aujourd'hui » partait sur le cash global → l'argent DU JOUR
    else if (dq && !/au total|en tout|tout confondu|capital|fortune|patrimoine|[ée]pargne|semaine|mois/i.test(msg)) out.ask = { kind: 'gains', from: dq, to: dq, title: dq === today ? "aujourd'hui" : dq === addDays(today, -1) ? 'hier' : label(dq) };
    else if (/tout confondu|tous revenus confondus|montant total|argent total|mon total|total de mon argent|au total|en tout|capital|fortune|patrimoine|[ée]pargne|combien d.argent|j.ai combien|je suis (?:à|a) combien|combien j.ai(?! (?:gagn|vendu|fait|encaiss))/i.test(msg) && (!/gagn|vendu|encaiss/i.test(msg) || /confondu/i.test(msg))) out.ask = { kind: /cash|caisse|liquide/i.test(msg) && !/confondu|capital|patrimoine|(?:au total|en tout)(?!\s+(?:en|de|du)\s+(?:cash|liquide|caisse))/i.test(msg) ? 'cash' : 'total' };   // 08/11 « je suis à combien au total en cash » = la caisse, pas épargne + cash
    else if (/(?:combien.{0,25}|c.est quoi (?:mon|ma)\s+|quel(?:le)? est (?:mon|ma)\s+)(cash|caisse|liquide)/i.test(msg) && !/gagn|vendu/i.test(msg)) out.ask = { kind: 'cash' };
    else if (/gagn|vend|ventes?\b|encaiss|rentr|b[ée]n[ée]f|fait\b.{0,15}(€|euros?|snus)|snus/i.test(msg)) {
      if (/semaine derni|la semaine pass/i.test(msg)) { const mon = addDays(today, -((wd(today) + 6) % 7) - 7); out.ask = { kind: 'gains', from: mon, to: addDays(mon, 6), title: 'la semaine dernière' }; }
      else if (/cette semaine|la semaine/i.test(msg)) out.ask = { kind: 'gains', from: addDays(today, -((wd(today) + 6) % 7)), to: today, title: 'cette semaine' };
      else if (/mois dernier|le mois pass/i.test(msg)) { const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); const m = d.toISOString().slice(0, 7); out.ask = { kind: 'gains', from: `${m}-01`, to: `${m}-31`, title: 'le mois dernier' }; }
      else if (/ce mois|du mois|le mois/i.test(msg)) out.ask = { kind: 'gains', from: `${today.slice(0, 7)}-01`, to: today, title: 'ce mois-ci' };
      else { const d = dayOf(msg, today); out.ask = d ? { kind: 'gains', from: d, to: d, title: d === today ? "aujourd'hui" : d === addDays(today, -1) ? 'hier' : label(d) } : { kind: 'gains' }; }
    }
    return out.ask ? out : null;
  }

  // ── Enregistrements ──
  // Cash total : « je suis en total en cash à 2400 », « cash 2400 », « j'ai 2400 en cash », « caisse à 2400 »
  let cashPos = -1;
  const cashNums = new Set<number>();   // positions des chiffres déjà lus comme mouvements de caisse (pas des ventes)
  const c1 = /(?:cash|caisse|liquide)\D{0,18}?(\d[\d\s. ,]*\s*k?)/i.exec(msg);
  const c2 = /(\d[\d\s. ,]*\s*k?)\s*(?:€|euros?)?\s*(?:en|de)\s*(?:cash|liquide)/i.exec(msg);
  // 03/11 « -200€ en cash », « cash +400 », « moins 200 de la caisse » = mouvement, JAMAIS « ton cash = 200 »
  const signed = [...msg.matchAll(/(?:^|[\s(:])([+−–-]|moins|plus)\s*(\d[\d\s.,]*\s*k?)\s*(?:€|euros?)?\s*(?:(?:en|de|du|dans|sur)\s+(?:la\s+|le\s+|mon\s+|ma\s+)?)?(?=cash|caisse|liquide)/giu),
    ...msg.matchAll(/(?:cash|caisse|liquide)\s*:?\s*([+−–-]|moins|plus)\s*(\d[\d\s.,]*\s*k?)/giu)]
    .map(m => ({ v: parseNum(m[2]!), sign: /^(\+|plus)$/i.test(m[1]!) ? 1 : -1 })).filter(x => x.v !== null && x.v >= 1 && x.v <= 1_000_000) as Array<{ v: number; sign: number }>;
  if (signed.length && !/retomb|redescend|remont|repass|il me reste|je suis (?:à|a)\s+\d/i.test(msg)) {
    const delta = signed.reduce((t, x) => t + x.sign * x.v, 0);
    // 06/11 « +100€ en cash aujourd'hui » = il a GAGNÉ 100 aujourd'hui → vente du jour aussi (sinon à 21h45 « combien tu as fait aujourd'hui ? »)
    // 08/11 : « +35 en cash », « +110 en cash avec le snus » sans le mot « aujourd'hui » = pareil (des ventes manquaient au compteur du mois)
    const earned = delta > 0 && signed.length === 1 && !/r[ée]cup|remis|remets|rembours|rends|rendu|d[ée]pos/i.test(msg);
    return earned ? { cashDelta: delta, sale: { amount: delta, date: dayOf(msg, today) ?? today, cat: 'snus' } } : { cashDelta: delta };
  }
  const cm = /total|en tout|je suis|j.ai|il me reste|caisse|^\s*(?:mon\s+)?cash\b/i.test(msg) ? (c1 ?? c2) : null;
  if (cm) { const v = parseNum(cm[1]!); if (v !== null && v >= 10 && v <= 1_000_000) { out.cash = Math.round(v); cashPos = cm.index + cm[0].lastIndexOf(cm[1]!); } }
  // Mouvements de caisse (03/11, « je pris 200 € du cash hier donc je suis retombé à 2200 € mais aujourd'hui je récupère 400 € »
  // → rien n'était lu, le cerveau a répondu « Cash +400 € enregistré, 2 600 € » sans rien écrire).
  const cashCtx = /cash|caisse|liquide/i.test(msg);
  const NUM = '(\\d[\\d\\s.,]*\\s*k?)';
  const absM = new RegExp('(?:retomb|redescend|remont|repass|tomb)\\p{L}*\\s+(?:(?:à|a)\\s+)?' + NUM, 'iu').exec(msg)
    ?? (cashCtx ? new RegExp('(?:je suis|j.ai|il me reste)\\s+(?:(?:à|a)\\s+|plus que\\s+)?' + NUM + '\\s*(?:€|euros?)', 'iu').exec(msg) : null);
  const plusRe = new RegExp('(?:r[ée]cup[èée]r\\p{L}*|remets|remis|rajout\\p{L}*|ajout\\p{L}*|reçu|recu|remet\\p{L}*|rembours\\p{L}*|rends|rendu)\\D{0,12}?' + NUM, 'giu');
  const minusRe = new RegExp('(?:pris|prends|retir\\p{L}*|sorti\\p{L}*|enlev\\p{L}*|tir[ée]|pioch\\p{L}*|emprunt\\p{L}*)\\D{0,8}?' + NUM + '\\s*(?:€|euros?)?\\s*(?:du|de|dans|en|sur)\\s+(?:la\\s+|le\\s+|mon\\s+|ma\\s+)?(?:cash|caisse|liquide)', 'giu');
  const moves = (re: RegExp, sign: number) => [...msg.matchAll(re)].map(m => ({ pos: m.index! + m[0].lastIndexOf(m[1]!), v: parseNum(m[1]!), sign })).filter(x => x.v !== null && x.v >= 1 && x.v <= 1_000_000) as Array<{ pos: number; v: number; sign: number }>;
  if (cashCtx || absM) {
    const plus = moves(plusRe, 1), minus = cashCtx ? moves(minusRe, -1) : [];
    if (absM && (cashCtx || plus.length || minus.length)) {
      const base = parseNum(absM[1]!), at = absM.index! + absM[0].lastIndexOf(absM[1]!);
      if (base !== null && base >= 0 && base <= 1_000_000) {
        const after = [...plus, ...minus].filter(x => x.pos > at);   // ce qui est AVANT le total explique comment il y est arrivé
        const total = after.reduce((s, x) => s + x.sign * x.v, base);
        out.cash = Math.max(0, Math.round(total)); cashPos = at;
        if (after.length) out.cashCalc = [eur(base), ...after.map(x => `${x.sign > 0 ? '+' : '−'} ${eur(x.v)}${x.sign > 0 ? ' récupérés' : ' pris'}`)].join(' ') + ` = ${eur(out.cash)}`;
      }
    } else if (out.cash === undefined && (plus.length || minus.length) && cashCtx) {
      out.cashDelta = [...plus, ...minus].reduce((s, x) => s + x.sign * x.v, 0);
    }
    for (const x of [...plus, ...minus]) cashNums.add(x.pos);   // mouvement de caisse ≠ vente
  }
  // Vente : « hier j'ai fait 300 € avec le snus », « snus 180 », « j'ai vendu pour 150 »
  if (!/d[ée]pens|course|essence|achet|achat|command|pay[ée]|factur|amende|loyer/i.test(msg)) {
    const res = [
      /(?:fait|fais|vendu|vends|gagn[ée]?|encaiss[ée]?|rentr[ée]|snus)\D{0,25}?(\d[\d\s. ,]*\s*k?)/gi,
      /(\d[\d\s. ,]*\s*k?)\s*(?:€|euros?)?\s*(?:avec|de|en|du)\s*(?:le\s+|du\s+)?snus/gi,
    ];
    for (const re of res) {
      for (const m of msg.matchAll(re)) {
        const pos = m.index! + m[0].lastIndexOf(m[1]!);
        if (pos === cashPos || cashNums.has(pos)) continue;
        const v = parseNum(m[1]!);
        if (v !== null && v >= 1 && v <= 20_000 && (snus || /€|euros?/i.test(msg))) { out.sale = { amount: Math.round(v * 100) / 100, date: dayOf(msg, today) ?? today, cat: /fik/i.test(msg) && !snus ? 'fik' : 'snus' }; break; }
      }
      if (out.sale) break;
    }
  }
  return out.sale || out.cash !== undefined || out.cashDelta !== undefined ? out : null;
}

// ── Lectures ──
const journal = () => kvJson<Entry[]>(J, []);

/** 01/12 : « si je revends tout mon stock je gagne combien » → pièces en stock × prix de vente, moins le vrai coût d'achat. */
export async function stockValueText(): Promise<string> {
  const so = await (await import('./stock-produits.js')).stockOverview().catch(() => null);
  const rows = (so?.products ?? []).filter(p => (p.stock ?? 0) > 0);
  if (!so?.counted || !rows.length) return '📦 Ton stock n\'est pas compté. Ouvre MON ARGENT › Stock › « Compter mon stock », puis redemande-moi.';
  const n = rows.reduce((s, p) => s + p.stock!, 0), cost = rows.reduce((s, p) => s + p.stock! * p.realCost, 0);
  const px = prixAt(), at6 = n * px.normal, at5 = n * px.low;
  return [`📦 SI TU REVENDS TOUT TON STOCK (${n} pièces, compté le ${dm(so.counted)})`,
    ...rows.sort((a, b) => b.stock! - a.stock!).map(p => `• ${p.label} : ${p.stock}`),
    `💶 À ${px.normal} € la pièce : ${eur(at6)} encaissés → bénéfice ≈ ${eur(at6 - cost)}`,
    `💶 Tout au prix fidèle, ${px.low} € : ${eur(at5)} → bénéfice ≈ ${eur(at5 - cost)}`,
    `(coût d'achat de ce stock ≈ ${eur(cost)}, livraison + taxes compris)`].join('\n');
}

export async function gainsText(from?: string, to?: string, title?: string): Promise<string> {
  const today = localNow().date;
  const l = (await journal()).filter(e => e.t === 'vente' && e.cat !== 'recupere');
  const sumIn = (a: string, b: string) => l.filter(e => e.d >= a && e.d <= b).reduce((s, e) => s + e.amount, 0);
  const detail = (a: string, b: string) => { const m = new Map<string, number>(); for (const e of l.filter(x => x.d >= a && x.d <= b)) m.set(e.cat, (m.get(e.cat) ?? 0) + e.amount); return [...m].map(([k, v]) => `${k} ${eur(v)}`).join(' · '); };
  if (!l.length) return "📒 Je n'ai encore AUCUNE vente notée — je ne te donne pas de chiffre inventé. Dis-moi chaque soir « snus 150 » (ou « hier j'ai fait 300 avec le snus ») et je tiens les comptes jour par jour.";
  if (from && to) {
    const s = sumIn(from, to);
    if (from === to) {
      const m = await (await import('./mon-argent.js')).dayMoney(from);
      if (!m.lines.length && !l.some(e => e.d === from)) return `📒 Rien de noté pour ${title ?? label(from)} (${label(from)}). Si tu as vendu, dis-moi « snus 150 »${from !== today ? ` en précisant le jour` : ''} — je n'invente pas.`;
      const t = title ? title[0]!.toUpperCase() + title.slice(1) : label(from);
      const fik = l.filter(e => e.d === from && e.cat === 'fik').reduce((a, e) => a + e.amount, 0);
      const rows = m.lines.slice(-12).map(x => `• ${x.time ?? '--:--'} ${x.amount < 0 ? '−' : '+'}${eur(Math.abs(x.amount))} ${x.label}`);
      return [`💵 ${t} (${label(from)}, lu à ${m.readAt}) : ${eur(m.net)}`,
        m.pris ? `Ventes ${eur(m.ventes)} − pris ${eur(m.pris)} = ${eur(m.net)}` : '',
        ...rows, m.lines.length > 12 ? `… et ${m.lines.length - 12} lignes avant` : '',
        fik ? `(+ FIK ${eur(fik)})` : '',
        `Pour corriger : « aujourd'hui je suis à 70 ».`].filter(Boolean).join('\n');
    }
    const days = new Set(l.filter(e => e.d >= from && e.d <= to).map(e => e.d)).size;
    return days ? `💵 ${title ? title[0]!.toUpperCase() + title.slice(1) : `Du ${dm(from)} au ${dm(to)}`} : ${eur(s)} sur ${days} jour${days > 1 ? 's' : ''} notés (${detail(from, to)}) — moyenne ${eur(s / days)}/jour noté.` : `📒 Rien de noté ${title ?? `du ${dm(from)} au ${dm(to)}`}.`;
  }
  const mon = addDays(today, -((wd(today) + 6) % 7));
  return [`💵 TES GAINS NOTÉS`, `• Aujourd'hui : ${eur(sumIn(today, today))}`, `• Hier : ${eur(sumIn(addDays(today, -1), addDays(today, -1)))}`, `• Cette semaine : ${eur(sumIn(mon, today))}`, `• Ce mois : ${eur(sumIn(`${today.slice(0, 7)}-01`, today))}`].join('\n');
}

export async function bestDayText(): Promise<string> {
  const l = (await journal()).filter(e => e.t === 'vente' && e.cat !== 'recupere');
  const byDay = new Map<string, number>();
  for (const e of l) byDay.set(e.d, (byDay.get(e.d) ?? 0) + e.amount);
  if (byDay.size < 3) return `📒 Seulement ${byDay.size} jour${byDay.size > 1 ? 's' : ''} noté${byDay.size > 1 ? 's' : ''} pour l'instant — pas assez pour dire quel jour tu gagnes le plus. Note chaque soir (« snus 150 ») : dans 2 semaines je te le dis avec de vrais chiffres.`;
  const w = new Map<number, number[]>();
  for (const [d, v] of byDay) { const k = wd(d); w.set(k, [...(w.get(k) ?? []), v]); }
  const rows = [...w].map(([k, v]) => ({ day: DAYS[k]!, avg: v.reduce((a, b) => a + b, 0) / v.length, n: v.length, total: v.reduce((a, b) => a + b, 0) })).sort((a, b) => b.avg - a.avg);
  const few = rows.some(r => r.n < 2) ? '\n(Certains jours n\'ont qu\'une semaine de données : ça se précise avec le temps.)' : '';
  return [`📊 TES MEILLEURS JOURS (moyenne des jours notés, ${byDay.size} jours)`, ...rows.map((r, i) => `${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '•'} ${r.day[0]!.toUpperCase() + r.day.slice(1)} : ${eur(r.avg)} en moyenne (${r.n} fois, total ${eur(r.total)})`)].join('\n') + few;
}

export async function totalText(): Promise<string> {
  const f = await loadFinances() as Awaited<ReturnType<typeof loadFinances>> & { sideCashAt?: string; savingsAt?: string };
  const save = f.savings ?? 0, cash = f.sideCash ?? 0;
  const rec = await (await import('./real-profit.js')).profitLedger().then(l => l.toCollect).catch(() => 0);   // 27/11 soir : FIK chez Houari compté
  const lines = [`💰 TOTAL TOUT CONFONDU : ${eur(save + cash + rec)}`,
    `• Épargne : ${save ? eur(save) : 'pas notée'}${f.savingsAt ? ` (au ${dm(f.savingsAt)})` : ''}`,
    `• Cash (caisse ${f.side?.label ?? 'appoint'}) : ${cash ? eur(cash) : 'pas noté'}${f.sideCashAt ? ` (au ${dm(f.sideCashAt)})` : ''}`,
    ...(rec ? [`• À récupérer chez Houari (locations FIK) : ${eur(rec)}`] : [])];
  if (f.salary) lines.push(`Revenus : salaire ${eur(f.salary)}/mois${f.side ? ` + ${f.side.label} ≈ ${eur(f.side.dailyMin)}/jour` : ''} (pas comptés dans le total, c'est ce qui rentre).`);
  lines.push('Pour corriger : « cash 2400 », « épargne 15 000 ».');
  return lines.join('\n');
}

// ── Exécution ──
export async function runMoneyCommand(c: MoneyCommand): Promise<string> {
  if (c.zero) { const g = await gainsText(c.zero.date, c.zero.date, "aujourd'hui").catch(() => ''); return `✅ Noté : rien gagné aujourd'hui, aucune vente ajoutée. Pas grave, ça arrive — demain on remet ça.${g ? `\n${g}` : ''}`; }
  if (c.ask) {
    if (c.ask.kind === 'total') return totalText();
    if (c.ask.kind === 'best') return bestDayText();
    if (c.ask.kind === 'stockvalue') return stockValueText();
    if (c.ask.kind === 'recap') return import('./argent-recap.js').then(m => m.sendRecap(c.ask!.from, c.ask!.to ?? localNow().date, c.ask!.title));
    if (c.ask.kind === 'cash') { const f = await loadFinances() as { sideCash?: number; sideCashAt?: string }; return f.sideCash ? `💵 Cash : ${eur(f.sideCash)}${f.sideCashAt ? ` (noté le ${dm(f.sideCashAt)})` : ''}.` : '📒 Ton cash n\'est pas noté. Dis « cash 2400 ».'; }
    return gainsText(c.ask.from, c.ask.to, c.ask.title);
  }
  const out: string[] = [];
  if (c.take || c.setDay) {
    const ma = await import('./mon-argent.js');
    const d = (c.take ?? c.setDay)!.date;
    const msg = c.take ? await ma.monArgentTake(c.take.amount, undefined, d) : await ma.monArgentSetDay(c.setDay!.amount, d);
    const m = await ma.dayMoney(d);
    const t = d === localNow().date ? "aujourd'hui" : label(d);
    return `✅ ${msg[0]!.toUpperCase()}${msg.slice(1)}.\n💵 Argent ${t === "aujourd'hui" ? "d'aujourd'hui" : `du ${t}`} (lu à ${m.readAt}) : ventes ${eur(m.ventes)}${m.pris ? ` − pris ${eur(m.pris)}` : ''} = ${eur(m.net)}${m.last ? ` · dernière ligne ${m.last}` : ''}.\n💵 Cash : ${eur(((await loadFinances()) as { sideCash?: number }).sideCash ?? 0)}.`;
  }
  if (c.pieces) {
    const r = await (await import('./mon-argent.js')).monArgentAdd({ cat: 'snus', qty: c.pieces.qty, tarif: c.pieces.tarif, date: c.pieces.date, ...(c.pieces.total ? { total: c.pieces.total } : {}), ...(c.pieces.pid ? { pid: c.pieces.pid } : {}), ...(c.pieces.who ? { who: c.pieces.who } : {}) });
    const st = await (await import('./mon-argent.js')).snusStock().catch(() => null);
    return `✅ ${r[0]!.toUpperCase()}${r.slice(1)}${c.pieces.date !== localNow().date ? ` le ${label(c.pieces.date)}` : ''}.${st ? ` Stock : ≈ ${st.pieces} pièces.` : ''}`;
  }
  if (c.savings != null) {
    const f = await kvJson<Record<string, unknown>>('perso:finances', {});
    await kvPut('perso:finances', { ...f, savings: c.savings, savingsAt: localNow().date, savingsTs: Date.now() });
    out.push(`✅ Épargne (compte) mise à jour : ${eur(c.savings)}.`);
  }
  if (c.out) {
    const o = c.out, f = await kvJson<Record<string, unknown> & { sideCash?: number }>('perso:finances', {});
    const l = await journal();
    l.push({ d: o.date, t: o.kind, cat: o.cat, amount: o.amount, mode: 'cash', note: 'auto', at: Date.now() });
    await kvPut(J, l);
    const name = o.kind === 'achat' ? `commande ${o.cat}` : o.cat;
    // 27/11 : pendant un voyage (MES VOYAGES, dates en cours) la dépense compte aussi dans le budget du voyage
    const trip = o.kind === 'depense' ? await import('./voyage-plan.js').then(m => m.activeTripSpend(o.amount, o.cat, o.date)).catch(() => '') : '';
    const tl = trip ? `\n${trip}` : '';
    if (f.sideCash == null && o.left === undefined) return `✅ −${eur(o.amount)} pour ${name} noté. Ton cash n'est pas encore noté : dis « cash 2400 » avec le total.${tl}`;
    const before = f.sideCash ?? 0, after = Math.max(0, o.left ?? Math.round(before - o.amount));
    await kvPut('perso:finances', { ...f, sideCash: after, sideCashAt: localNow().date, updated: localNow().date });
    await logCash({ d: o.date, delta: after - before, cash: after, why: name, kind: o.kind === 'achat' ? 'commande' : 'depense' });
    return `✅ −${eur(o.amount)} en cash pour ${name}. Cash : ${eur(before)} → ${eur(after)}.\n${(await totalText()).split('\n')[0]!}${tl}`;
  }
  if (c.sale) {
    const l = await journal();
    const dup = l.some(e => e.t === 'vente' && e.d === c.sale!.date && e.cat === c.sale!.cat && e.amount === c.sale!.amount && e.note === 'auto' && e.at !== undefined && Date.now() - e.at < 120_000);   // 08/11 : doublon = même phrase rejouée en 2 min ; deux « +35 » dans la journée sont deux ventes
    if (!dup) {
      l.push({ d: c.sale.date, t: 'vente', cat: c.sale.cat, amount: c.sale.amount, mode: 'cash', note: 'auto', at: Date.now() }); await kvPut(J, l);
      // 27/11 soir : la vente entre dans le cash (sauf « cash +20 » qui le fait déjà, et le FIK)
      if (c.cashDelta === undefined && c.cash === undefined && c.sale.cat !== 'fik') await (await import('./mon-argent.js')).moveCash(c.sale.amount, 0, `vente ${c.sale.cat} (Telegram)`);
    }
    const day = l.filter(e => e.t === 'vente' && e.d === c.sale!.date).reduce((s, e) => s + e.amount, 0);
    out.push(`✅ Enregistré : ${c.sale.cat} +${eur(c.sale.amount)} le ${label(c.sale.date)}${day !== c.sale.amount ? ` (total ce jour-là ${eur(day)})` : ''}.`);
  }
  if (c.cashDelta !== undefined && c.cash === undefined) {
    const f = await kvJson<{ sideCash?: number }>('perso:finances', {});
    if (f.sideCash == null) return `📒 Ton cash n'est pas encore noté, je ne peux pas faire ${c.cashDelta >= 0 ? '+' : '−'} ${eur(Math.abs(c.cashDelta))}. Dis « cash 2400 » avec le total.`;
    c.cash = Math.max(0, Math.round(f.sideCash + c.cashDelta));
    c.cashCalc = `${eur(f.sideCash)} ${c.cashDelta >= 0 ? '+' : '−'} ${eur(Math.abs(c.cashDelta))} = ${eur(c.cash)}`;
  }
  if (c.cash !== undefined) {
    const f = await kvJson<Record<string, unknown> & { sideCash?: number }>('perso:finances', {});
    await kvPut('perso:finances', { ...f, sideCash: c.cash, sideCashAt: localNow().date, updated: localNow().date, ...(c.cashDelta === undefined ? { sideCashTs: Date.now() } : {}) });
    if (f.sideCash != null && f.sideCash !== c.cash) {
      const delta = c.cash - f.sideCash;
      await logCash({ d: localNow().date, delta, cash: c.cash, ...(c.sale && delta === c.sale.amount ? { why: `vente ${c.sale.cat}`, kind: 'vente' as const } : c.cashDelta !== undefined || c.cashCalc ? { why: delta > 0 ? 'ajout' : 'retrait sans motif', kind: delta > 0 ? 'ajout' as const : 'retrait' as const } : delta < 0 ? { why: 'cash corrigé à la baisse', kind: 'retrait' as const } : { why: 'cash corrigé à la hausse', kind: 'correction' as const }) });
    }
    out.push(`✅ Cash mis à jour : ${eur(c.cash)}${c.cashCalc ? ` (${c.cashCalc})` : ''}.`);
  }
  out.push((await totalText()).split('\n')[0]!);
  return out.join('\n');
}

/** Pour l'outil mes_finances : 'gains' (date | month | from/to), 'meilleur_jour', 'total', 'cash' (amount = nouveau total cash). */
export async function moneyToolAction(action: string, input: Record<string, unknown>): Promise<string | null> {
  const today = localNow().date;
  if (action === 'total') return totalText();
  // 29/11 : location appart / maison / villa (bénéfice = prix client − prix propriétaire) et vente de voiture → MON ARGENT
  const catTxt = String(input['cat'] ?? '').toLowerCase();
  const logement = action === 'logement' || (action === 'vente' && /appart|maison|villa|studio|logement/.test(catTxt));
  const voiture = action === 'vente_voiture' || (action === 'vente' && /voiture|v[ée]hicule|auto/.test(catTxt) && !/loc|fik/.test(catTxt));
  if (logement || voiture) {
    const ma = await import('./mon-argent.js');
    const kind = /maison/.test(catTxt + String(input['kind'] ?? '')) ? 'maison' : /villa/.test(catTxt + String(input['kind'] ?? '')) ? 'villa' : /studio/.test(catTxt + String(input['kind'] ?? '')) ? 'studio' : 'appartement';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input['date'] ?? '')) ? String(input['date']) : today;
    const label = input['label'] ? String(input['label']) : undefined;
    const client = Number(input['client_price']), owner = Number(input['owner_price']), amount = Number(input['amount']);
    const r = logement
      ? await ma.monArgentAdd(client > 0 ? { cat: 'appartement', client, owner: owner > 0 ? owner : 0, kind, date, label } : { cat: 'appartement', client: amount, owner: 0, kind, date, label })
      : await ma.monArgentAdd({ cat: 'vente-voiture', amount, date, label });
    return `✅ ${r} — noté dans MON ARGENT.`;
  }
  if (action === 'meilleur_jour') return bestDayText();
  if (action === 'recap') return runMoneyCommand({ ask: { kind: 'recap', ...(input['from'] ? { from: String(input['from']) } : input['depuis_debut'] ? {} : { from: `${today.slice(0, 7)}-01` }), to: today, ...(input['depuis_debut'] ? { title: 'depuis le début' } : {}) } });
  if (action === 'cash') { const a = Number(input['amount']); if (Number.isFinite(a) && a > 0) return runMoneyCommand({ cash: Math.round(a) }); return runMoneyCommand({ ask: { kind: 'cash' } }); }
  if (action === 'gains') {
    const d = String(input['date'] ?? ''), m = String(input['month'] ?? ''), fr = String(input['from'] ?? ''), to = String(input['to'] ?? '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return gainsText(d, d, d === today ? "aujourd'hui" : undefined);
    if (/^\d{4}-\d{2}$/.test(m)) return gainsText(`${m}-01`, `${m}-31`, `en ${m.slice(5)}/${m.slice(0, 4)}`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fr)) return gainsText(fr, /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today);
    return gainsText();
  }
  return null;
}
