// 12/12 Kouider : « le plan de départ ne doit plus compter sur l'AdBlue, je vais peut-être lancer autre chose ou développer FIK ;
// les chiffres doivent être justes et s'adapter au business que je vais lancer ». Le plan ne compte QUE ses rentrées réelles
// + les business qu'il a lui-même mis dans cette liste (fiche « Ton plan de départ » ou Telegram). Vide = aucun business compté.
// PRIVÉ : app_kv perso:plan:biz — jamais de montant dans ce fichier (dépôt public).
import { kvJson, kvPut, uid } from './ai-util.js';
import { localNow } from './morning-routine.js';

/** kind 'fik' = jours de location EN PLUS par mois (× sa vraie marge par jour) ; 'autre' = ce que ça lui rapporte par mois, frais payés, SA part. */
export interface PlanBiz { id: string; name: string; kind: 'fik' | 'autre'; perMonth: number; days?: number; start: string; invest: number; on: boolean }
export interface PlanBizCalc extends PlanBiz { net: number }
const KEY = 'perso:plan:biz';
const ymAdd = (ym: string, n: number) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const pos = (v: unknown) => { const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Sa vraie marge FIK par jour loué (bénéfice réel noté ÷ jours de toutes les locations) ; 8 € si pas encore de location. */
export async function fikMarginDay(): Promise<number> {
  try {
    const { rows, total } = await (await import('./real-profit.js')).profitLedger();
    const days = rows.reduce((s, r) => s + Math.max(1, Math.round((Date.parse(r.end) - Date.parse(r.start)) / 86_400_000)), 0);
    if (rows.length >= 3 && days > 0 && total > 0) return Math.round(total / days * 100) / 100;
  } catch { /* défaut */ }
  return 8;
}

export async function planBiz(): Promise<PlanBizCalc[]> {
  const l = await kvJson<PlanBiz[]>(KEY, []);
  if (!l.length) return [];
  const m = await fikMarginDay();
  return l.map(b => ({ ...b, net: Math.round(b.kind === 'fik' ? (b.days ?? 0) * m : b.perMonth) }));
}

export async function setPlanBiz(list: unknown[]): Promise<void> {
  const next = ymAdd(localNow().date.slice(0, 7), 1);
  const clean = (list as Array<Partial<PlanBiz>>).slice(0, 10).map((b): PlanBiz => {
    const kind = b?.kind === 'fik' ? 'fik' : 'autre';
    return { id: String(b?.id || uid()), name: String(b?.name ?? '').trim().slice(0, 60) || (kind === 'fik' ? 'Développer FIK' : ''), kind,
      perMonth: kind === 'fik' ? 0 : pos(b?.perMonth), ...(kind === 'fik' ? { days: pos(b?.days) } : {}),
      start: /^\d{4}-(0[1-9]|1[0-2])$/.test(String(b?.start ?? '')) ? String(b!.start) : next, invest: pos(b?.invest), on: b?.on !== false };
  }).filter(b => b.name && (b.kind === 'fik' ? b.days! > 0 : b.perMonth > 0));
  await kvPut(KEY, clean);
}

/** Ce que les business choisis rapportent un mois donné : 1/3, 2/3 puis 100 % (un business ne tourne pas à plein dès le 1er mois). */
export function bizMonth(l: PlanBizCalc[], m: string): { net: number; invest: number } {
  let net = 0, invest = 0;
  for (const b of l) {
    if (!b.on) continue;
    if (m === b.start) invest += b.invest;
    if (m < b.start) continue;
    const k = (+m.slice(0, 4) - +b.start.slice(0, 4)) * 12 + (+m.slice(5, 7) - +b.start.slice(5, 7));
    net += b.net * Math.min(1, (k + 1) / 3);
  }
  return { net, invest };
}

/** Telegram : « compte la salle de sport dans mon plan, 500 €/mois dès mars » / « retire X du plan ». */
export async function planBizTool(input: Record<string, unknown>): Promise<string> {
  const l = await kvJson<PlanBiz[]>(KEY, []);
  const days = pos(input['days']), amount = pos(input['amount']), op = String(input['op'] ?? '');
  const name = String(input['name'] ?? input['project'] ?? '').trim() || (days ? 'Développer FIK' : '');
  if (name) {
    const i = l.findIndex(b => b.name.toLowerCase() === name.toLowerCase() || b.name.toLowerCase().includes(name.toLowerCase()));
    if (op === 'remove') { if (i < 0) return `« ${name} » n'est pas compté dans le plan de départ.`; l.splice(i, 1); }
    else {
      if (i < 0 && !days && !amount) return `❌ Combien « ${name} » te rapporte par mois (ta part, frais payés) ? Sans chiffre je ne le compte pas.`;
      const old = i >= 0 ? l[i]! : undefined;
      const b = { ...(old ?? { id: uid(), name, invest: 0, on: true, start: '', perMonth: 0, kind: 'autre' as const }),
        ...(days ? { kind: 'fik' as const, days } : amount ? { kind: 'autre' as const, perMonth: amount } : {}),
        ...(input['start'] ? { start: String(input['start']) } : {}), ...(input['invest'] !== undefined ? { invest: pos(input['invest']) } : {}), on: true };
      if (i >= 0) l[i] = b; else l.push(b);
    }
    await setPlanBiz(l);
  }
  const d = await (await import('./mon-argent.js')).departDetail(true);
  const cur = await planBiz();
  return [`🇩🇿 Départ réaliste : ${d?.departLabel ?? 'non calculé'}.`,
    cur.length ? `Business comptés dans le plan :` : 'Aucun business en plus dans le plan : seulement tes vraies rentrées.',
    ...cur.map(b => `• ${b.name} : +${b.net} €/mois dès ${b.start}${b.invest ? `, mise ${b.invest} €` : ''}${b.on ? '' : ' (en pause, pas compté)'}`),
    cur.some(b => b.on) && d?.business ? `Sans eux : ${d.business.noBizLabel}.` : ''].filter(Boolean).join('\n');
}
