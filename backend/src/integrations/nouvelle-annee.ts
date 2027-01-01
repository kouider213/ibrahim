// 01/01/2027 — le changement d'année, à UN seul endroit : tous les cerveaux, la conscience et les messages lisent ici.
//  1. yearLine()   : « on est en 2027 », ce que veulent dire « cette année » et « l'an dernier », son but, et en janvier ce qu'il a fait l'année d'avant
//  2. jobVoeux()   : le 1er janvier, un message de motivation avec SES vrais chiffres (aucune IA, rien d'inventé)
//  3. son but de l'année : il l'écrit une fois, Dzaryx le garde et lui en reparle le 1er du mois
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';
import { stripCtx } from './strip-ctx.js';
import type { AnneeFaits } from './annee.js';

const DAY = 86_400_000;
const n = (x: number, d = 0) => x.toLocaleString('fr-FR', { maximumFractionDigits: d });
const gap = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);
const jour = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });

// ── Son but de l'année ──────────────────────────────────────────────────────
export interface But { text: string; at: string }
const BK = (y: number) => `annee:but:${y}`;
export const butDe = (y: number): Promise<But | null> => kvJson<But | null>(BK(y), null);
/** « mon but 2027 : … », « mon objectif pour cette année c'est … », « en 2027 je veux … ». null = il parle d'autre chose. */
export function parseBut(raw: string, today = localNow().date): { an: number; text: string } | null {
  const s = stripCtx(raw).replace(/\s+/g, ' ').trim(); if (!s || s.length > 400 || /\?\s*$/.test(s)) return null;
  const y = Number(today.slice(0, 4)), AN = "(?:20\\d\\d|cette ann[ée]e|(?:de )?l['’]ann[ée]e)";
  const m = new RegExp(`^(?:(?:ok|alors|bon|donc|dzaryx)[ ,]+)?(?:mon|le) (?:but|objectif|r[êe]ve) (?:(?:de|pour|en) )?(${AN})\\s*(?::|,|=|c['’ ]?est(?: de)?|est(?: de)?)\\s*(.{4,})$`, 'i').exec(s)
    ?? new RegExp(`^(?:en|pour) (20\\d\\d)[ ,]+(?:je veux|j['’]aimerais|mon (?:but|objectif)(?: c['’ ]?est)?(?: de)?)\\s*:?\\s*(.{4,})$`, 'i').exec(s)
    ?? new RegExp(`^la chose que je veux r[ée]ussir (?:en |pour )?(${AN})\\s*(?::|,|c['’ ]?est(?: de)?)\\s*(.{4,})$`, 'i').exec(s);
  if (!m) return null;
  const an = /^20\d\d$/.test(m[1]!) ? Number(m[1]) : y; if (an < y || an > y + 1) return null;
  return { an, text: m[2]!.replace(/[\s.]+$/, '').slice(0, 240) };
}
export async function setBut(b: { an: number; text: string }): Promise<string> {
  const old = await butDe(b.an); await kvPut(BK(b.an), { text: b.text, at: localNow().date });
  return `🎯 C'est gardé. Ton but ${b.an} : ${b.text}.${old && old.text !== b.text ? `\nIl remplace : ${old.text}.` : ''}\nJe m'en sers pour te conseiller, et je t'en reparle le 1er de chaque mois.`;
}
/** Une ligne dans le message du 1er du mois. */
export async function butDuMois(date = localNow().date): Promise<string> {
  const y = Number(date.slice(0, 4)), b = await butDe(y).catch(() => null), m = Number(date.slice(5, 7)) - 1; if (!m) return '';
  return b ? `🎯 Ton but ${y} : ${b.text}. ${m} mois passé${m > 1 ? 's' : ''}, il en reste ${12 - m}. Tu en es où ?` : `🎯 Tu n'as pas encore de but pour ${y}. Écris « mon but ${y} : … » et je le garde.`;
}

// ── Ce que l'année d'avant a donné (calculé une fois par jour en janvier) ────
async function faits(y: number, today: string): Promise<AnneeFaits | null> {
  const k = `annee:faits:${y}`, c = await kvJson<{ d: string; f: AnneeFaits } | null>(k, null); if (c?.d === today) return c.f;
  const f = await (await import('./annee.js')).anneeFaits(y, `${y}-12-31`).catch(() => null);
  if (f) await kvPut(k, { d: today, f }, 45 * 86_400).catch(() => {});
  return f ?? c?.f ?? null;
}
/** Ses réussites, une par ligne. Une donnée absente ou qui va dans le mauvais sens n'est pas dite. */
export function reussites(f: AnneeFaits): string[] {
  const p = f.progres[0];
  return [
    f.seances ? `${f.seances} séances de sport${f.tonnes >= 1 ? `, ${n(f.tonnes)} tonnes soulevées` : ''}` : '',
    f.poids && f.poids.a < f.poids.de - 0.4 ? `${n(f.poids.de - f.poids.a, 1)} kg perdus (${n(f.poids.de, 1)} → ${n(f.poids.a, 1)})` : '',
    p ? `${p.name} : de ${n(p.de, 1)} à ${n(p.a, 1)} ${p.unit}` : '',
    f.pas && f.pas >= 8000 ? `${n(Math.round(f.pas / 100) * 100)} pas par jour en moyenne` : '',
    f.famille ? `${f.famille} jours avec un vrai moment en famille` : '',
    f.fik?.locations ? `${f.fik.locations} locations avec FIK` : '',
  ].filter(Boolean);
}
export interface VoeuxCtx { an: number; f: AnneeFaits | null; malade: boolean; depart: { date: string; sure: boolean } | null; but: But | null }
export function voeuxText(c: VoeuxCtx): string {
  const r = c.f ? reussites(c.f) : [], av = c.an - 1, d1 = c.f?.sportDepuis, jours = d1 ? gap(d1, `${av}-12-31`) + 1 : 0;
  // même rythme sur 12 mois : seulement si ce qu'on a mesuré est plus court que l'année
  const suite = c.f && c.f.seances >= 8 && jours >= 30 && jours < 300 ? `Et tout ça, je le compte seulement depuis le ${jour(d1!)}. Au même rythme sur une année entière, ça fait ${n(Math.round(c.f.seances / jours * 365 / 5) * 5)} séances.` : '';
  const left = c.depart ? gap(`${c.an}-01-01`, c.depart.date) : 0;
  return [
    `🎆 Bonne année Kouider ! On est en ${c.an}.`,
    r.length ? `En ${av}, tu as fait ça :\n${r.map(x => `• ${x}`).join('\n')}` : '',
    suite,
    [c.malade ? 'Aujourd\'hui, ton seul objectif est de te soigner. Le reste attend, rien n\'est perdu.' : '',
      c.depart && left > 0 && left < 370 ? `${c.an}, c'est aussi ${c.depart.sure ? `ton départ pour Oran, le ${jour(c.depart.date)}` : `l'année prévue pour Oran, vers le ${jour(c.depart.date)}`} : ${left} jours pour arriver prêt, avec ta femme et Ibrahim.` : ''].filter(Boolean).join('\n'),
    c.but ? `🎯 Ton but ${c.an} : ${c.but.text}. On s'y met ensemble.` : `Il me manque une seule chose : ton but. Écris-moi « mon but ${c.an} : … » et je t'aide à le tenir toute l'année.`,
  ].filter(Boolean).join('\n\n');
}
async function ctx(today: string): Promise<VoeuxCtx> {
  const an = Number(today.slice(0, 4));
  const [f, malade, prime, dep, but] = await Promise.all([faits(an - 1, today), import('./sport-coach.js').then(m => m.sickOn()).catch(() => false),
    kvJson<{ depart?: string } | null>('kouider:prime', null).catch(() => null), kvJson<{ date?: string; sure?: boolean } | null>('kouider:depart', null).catch(() => null), butDe(an).catch(() => null)]);
  const date = dep?.date ?? prime?.depart;
  return { an, f, malade, but, depart: date && date > today ? { date, sure: !!dep?.date && dep.sure !== false } : null };
}
export const voeux = async (today = localNow().date): Promise<string> => voeuxText(await ctx(today));
/** Appelé tous les quarts d'heure : ne fait rien hors du 1er janvier (8 h → 21 h), et une seule fois. */
export async function jobVoeux(now = Date.now()): Promise<boolean> {
  const { date, hhmm } = localNow(now); if (!date.endsWith('-01-01') || hhmm < '08:00' || hhmm >= '21:00') return false;
  const k = `annee:voeux:${date.slice(0, 4)}`; if (await kvJson<string | null>(k, null)) return false;
  const text = await voeux(date);
  await kvPut(k, '1', 40 * 86_400);
  await (await import('../notifications/tg-outbox.js')).queueTelegramMessage(text, undefined, 'kouider', undefined, true);
  return true;
}

// ── Pour tous les cerveaux ──────────────────────────────────────────────────
export function yearText(today: string, but: But | null, f: AnneeFaits | null): string {
  const y = Number(today.slice(0, 4)), nth = gap(`${y}-01-01`, today) + 1, tot = gap(`${y}-01-01`, `${y}-12-31`) + 1, debut = today.slice(5, 7) === '01';
  return [
    `ANNÉE : on est en ${y} (jour ${nth} sur ${tot}). « Cette année » = ${y}, « l'année dernière » = ${y - 1}, « l'année prochaine » = ${y + 1}.${debut ? ` L'année vient de changer : un souvenir, une note ou un ancien message qui dit « cette année » avant le 1er janvier parle de ${y - 1}. Une date sans année = la prochaine fois qu'elle arrive (« 15 mars » = mars ${y}), sauf s'il raconte le passé (« le 20 décembre » = décembre ${y - 1}). Les compteurs « cette année » repartent de zéro : ne présente jamais un zéro de janvier comme un échec.` : ''}`,
    but ? `SON BUT ${y} (écrit par lui) : ${but.text}. Sers-t'en dans tes conseils.` : debut ? `Il n'a pas encore écrit son but ${y} : s'il parle de l'année, demande-le-lui une fois, sans insister.` : '',
    debut && f && reussites(f).length ? `CE QU'IL A FAIT EN ${y - 1} (vrais chiffres, n'en ajoute aucun) : ${reussites(f).join(' ; ')}.` : '',
  ].filter(Boolean).join('\n');
}
export async function yearLine(today = localNow().date): Promise<string> {
  const y = Number(today.slice(0, 4)), janv = today.slice(5, 7) === '01';
  const [but, f] = await Promise.all([butDe(y).catch(() => null), janv ? faits(y - 1, today).catch(() => null) : null]);
  return yearText(today, but, f);
}
