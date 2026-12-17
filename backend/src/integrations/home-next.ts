// 🎯 17/12 Kouider : « relie-le à Dzaryx, regarde où il va changer ma vie vraiment ».
// Constat : les 3 actions du matin n'étaient jamais cochées et des tâches importantes restaient en retard. Le widget d'accueil
// montre donc UNE seule chose à faire maintenant, avec le bouton qui la règle, puis propose la suivante.
// Sources (aucune donnée nouvelle à tenir à jour) : boîte de réception (clients, réservations, relances), Mes tâches, les 3 actions du jour.
// Un message part chez un client SEULEMENT quand il l'a lu sur son écran et appuyé sur « Envoyer » (inboxAct).
import { kvJson, kvPut, tg } from './ai-util.js';
import { localNow } from './morning-routine.js';
import type { InboxItem } from './inbox.js';
import type { TacheView } from './taches.js';

export type NextKind = 'route' | 'arrivee' | 'caisse' | 'client' | 'resa' | 'tache' | 'relance' | 'action';
export interface NextItem { k: string; kind: NextKind; tag: string; title: string; why: string; btn: string; late: boolean; go?: { label: string; url: string }; tip?: string }
export type Mode = 'libre' | 'travail' | 'conge' | 'nuit';
export interface NextInput {
  inbox: InboxItem[]; late: TacheView[]; today: TacheView[];
  actions: Array<{ text: string; done?: boolean }>; skipped: string[]; mode: Mode; date: string; hhmm: string;
  road?: { go: string; road: string; late: string; url?: string } | null;                  // quand partir (même calcul que CarPlay)
  moves?: Array<{ id: string; kind: 'arrivee' | 'retour'; client: string; car: string; date: string; time: string | null; missing: string[] }>;
  cash?: number | null; cashChecked?: boolean;
}

const LOG = 'widget:next:log';
const CASH = (d: string) => `widget:caisse:${d}`;
const SKIP = (d: string) => `widget:next:skip:${d}`;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length <= n ? t : `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…`; };
const waited = (at: string) => { const h = Math.floor((Date.now() - Date.parse(at)) / 3600_000); return h < 1 ? "vient d'écrire" : h < 24 ? `attend depuis ${h} h` : `attend depuis ${Math.floor(h / 24)} j`; };
/** Un papier ou un billet en retard bloque tout un voyage : avant les autres tâches. */
const PAPERS = /passeport|visa|carte d.identit|permis|renouvel|assurance|imp[oô]ts?|notaire|billet|\bvol\b/i;
/** Le passeport d'abord : sans lui, le billet ne sert à rien. */
const weight = (t: string) => /passeport|visa|carte d.identit/i.test(t) ? 2 : PAPERS.test(t) ? 1 : 0;

/** Le plus dur est de commencer : lien direct + premier geste de 2 minutes, choisis par le code (jamais une info inventée). */
export function startOf(text: string): { go?: { label: string; url: string }; tip?: string } {
  const q = encodeURIComponent(text.replace(/\s*\(.*$/, '').replace(/^\s*(?:re)?(?:cherche[rz]?|trouve[rz]?|ach[eè]?te[rz]?|achter|commande[rz]?)\s+/i, '').replace(/^(?:un|une|des|du|le|la|les)\s+/i, '').slice(0, 80));
  const tel = text.match(/(?:\+|00)\d[\d\s.]{8,16}\d|\b0\d(?:[\s.]?\d{2}){4}\b/)?.[0]?.replace(/[^\d+]/g, '');
  if (tel) return { go: { label: `Appeler ${tel}`, url: `tel:${tel}` } };
  if (/passeport|visa|carte d.identit|permis/i.test(text)) return { tip: "Premier geste : prends le document et regarde la date d'expiration." };
  if (/billet|\bvols?\b/i.test(text)) return { go: { label: 'Voir les vols', url: 'https://www.google.com/travel/flights' }, tip: 'Premier geste : regarde les prix sur 2 dates.' };
  if (/\b(?:pub|vid[ée]o|tiktok)\b/i.test(text)) return { go: { label: "Ouvrir l'app Dzaryx", url: 'https://kouider213.github.io/ibrahim/' } };
  if (/ancien|client|message/i.test(text)) return { tip: 'Premier geste : un seul message. Dzaryx peut le préparer avec toi.' };   // jamais whatsapp:// : il ouvre son WhatsApp privé
  if (/^\s*(?:re)?(?:cherche|trouve|ach[eè]?te|achter|commande)/i.test(text)) return { go: { label: 'Voir les prix', url: `https://www.google.com/search?tbm=shop&q=${q}` }, tip: 'Premier geste : choisis-en deux, pas plus.' };
  return {};
}

/** Ordre : réservation et client qui attendent → papiers en retard → tâches en retard (la plus vieille) → tâches du jour → relances → actions du matin. */
export function decideNext(i: NextInput): NextItem[] {
  if (i.mode === 'nuit') return [];
  const out: NextItem[] = [];
  // Partir à l'heure passe avant tout (seulement quand c'est dans moins de 20 min)
  const go = i.road?.go.match(/^(Partez maintenant|Départ dans un quart d'heure) · (.+)$/);
  if (go) out.push({ k: `route:${go[2]}`, kind: 'route', tag: 'ROUTE', title: `${go[1] === 'Partez maintenant' ? 'Pars maintenant' : 'Pars dans un quart d\'heure'} · ${go[2]}`,
    why: i.road!.late ? 'retard probable' : i.road!.road || 'à l\'heure si tu pars à temps', btn: 'Y aller', late: !!i.road!.late || go[1] === 'Partez maintenant', go: { label: 'Ouvrir Waze', url: i.road!.url ?? 'https://waze.com/ul' } });
  for (const it of i.inbox.filter(x => x.kind !== 'rel' && x.kind !== 'ttc')) {
    const where = it.channel === 'tiktok' ? 'TikTok' : it.channel === 'site' ? 'Site' : 'WhatsApp';
    if (it.kind === 'booking') out.push({ k: it.id, kind: 'resa', tag: 'RÉSERVATION', title: `Accepte ou refuse ${clip(it.name, 24)}`, why: clip(it.text, 70), btn: 'Décider', late: true });
    else out.push({ k: it.id, kind: 'client', tag: `CLIENT · ${where.toUpperCase()}`, title: `Réponds à ${clip(it.name, 26)}`, why: waited(it.at), btn: 'Répondre', late: Date.now() - Date.parse(it.at) > 3600_000 });
  }
  for (const m of (i.moves ?? []).filter(x => x.date === i.date)) out.push({ k: `arrivee:${m.id}`, kind: 'arrivee', tag: m.kind === 'arrivee' ? 'ARRIVÉE CLIENT' : 'RETOUR VOITURE',
    title: clip(`${m.client} · ${m.car}`, 60), why: [m.time ? `aujourd'hui à ${m.time.replace(':', 'h')}` : "aujourd'hui", m.missing.length ? `manque : ${clip(m.missing.join(', '), 40)}` : 'tout est prêt'].join(' · '), btn: 'Vérifier', late: m.missing.length > 0 });
  // La caisse, une fois par soir : l'argent qui part sans être noté se voit tout de suite, pas à la fin du mois
  if (i.cash != null && !i.cashChecked && i.hhmm >= '20:00') out.push({ k: 'caisse', kind: 'caisse', tag: 'CAISSE', title: 'Compte ton cash, 20 secondes', why: `noté : ${Math.round(i.cash)} €`, btn: 'Vérifier', late: false });
  // Au travail il n'a aucune pause : seulement ce qui fait perdre un client
  if (i.mode !== 'travail') {
    const late = [...i.late].sort((a, b) => weight(b.text) - weight(a.text) || (a.due ?? '').localeCompare(b.due ?? ''));
    const soon = i.today.filter(t => !t.time || t.time <= addHour(i.hhmm));
    for (const t of [...late, ...soon]) {
      const n = t.due ? Math.round((Date.parse(i.date) - Date.parse(t.due)) / 86_400_000) : 0;
      out.push({ k: `tache:${t.id}`, kind: 'tache', tag: t.cat === 'famille' ? 'FAMILLE' : 'À FAIRE', title: clip(t.text.replace(/\s*\([^)]{25,}\)\s*$/, ''), 90),
        why: (t.moved ?? 0) >= 3 ? `repoussée ${t.moved} fois : 2 minutes ou supprime-la` : n > 0 ? `en retard de ${n} jour${n > 1 ? 's' : ''}` : t.time ? `aujourd'hui à ${t.time.replace(':', 'h')}` : "aujourd'hui", btn: startOf(t.text).go ? 'Commencer' : 'Ouvrir', late: n > 0 || (t.moved ?? 0) >= 3, ...startOf(t.text) });
    }
    // Congé = famille : pas de business à aller chercher
    if (i.mode === 'libre') {
      for (const it of i.inbox.filter(x => x.kind === 'rel')) out.push({ k: it.id, kind: 'relance', tag: 'RELANCE', title: `Relance ${clip(it.name.split(' — ')[0]!, 28)}`, why: clip(it.why || it.meta || 'message prêt', 70), btn: 'Voir', late: false });
      i.actions.forEach((a, n) => { if (!a.done) out.push({ k: `action:${n + 1}`, kind: 'action', tag: 'BUSINESS', title: clip(a.text, 90), why: 'une de tes 3 actions du jour', btn: startOf(a.text).go ? 'Commencer' : 'Ouvrir', late: false, ...startOf(a.text) }); });
    }
  }
  return out.filter(x => !i.skipped.includes(x.k));
}
const addHour = (hhmm: string) => `${String(Math.min(23, +hhmm.slice(0, 2) + 1)).padStart(2, '0')}${hhmm.slice(2)}`;

export async function currentMode(hhmm = localNow().hhmm): Promise<Mode> {
  if (hhmm >= '22:30' || hhmm < '05:00') return 'nuit';
  const d = await import('./kouider-dossier.js');
  if (await d.isDayOff()) return 'conge';
  if (await d.isAfterWork()) return 'libre';
  // Jours de magasin le matin (congé à partir d'une heure) : au travail jusque-là. Les autres jours : libre avant midi.
  return (await d.dayOffFrom()) || hhmm >= '12:00' ? 'travail' : 'libre';
}

/** Même calcul que le widget CarPlay ; l'adresse part dans le lien Waze, jamais à l'écran. */
async function roadNow(hhmm: string): Promise<NonNullable<NextInput['road']> | null> {
  if (hhmm < '05:00' || hhmm >= '22:30') return null;
  const loc = await import('./location.js').then(m => m.getLocation('kouider')).catch(() => null);
  const cfg = await import('./morning-routine.js').then(m => m.getRoutineConfig());
  const fresh = !!loc && Date.now() - Date.parse(loc.updated_at) < 30 * 60_000;
  const here = fresh ? { lat: loc!.lat, lng: loc!.lng } : await import('./departures.js').then(m => m.geocode(cfg.addresses.home));
  if (!here) return null;
  const r = await import('./car-widget-plus.js').then(m => m.carRoad(here, fresh, false));
  const addr = / · la salle$/.test(r.go) ? cfg.addresses.gym : / · le travail$/.test(r.go) ? cfg.addresses.work : '';
  return { ...r, url: addr ? `https://waze.com/ul?q=${encodeURIComponent(addr)}&navigate=yes` : 'https://waze.com/ul' };
}

async function list(): Promise<{ items: NextItem[]; mode: Mode }> {
  const { date, hhmm } = localNow();
  const mode = await currentMode(hhmm);
  const [inbox, t, big, skipped] = await Promise.all([
    import('./inbox.js').then(m => m.inboxList()).then(r => r.items),
    import('./taches.js').then(m => m.tachesList()),
    import('./grand-coach.js').then(m => m.big3Fresh()).catch(() => null),
    kvJson<string[]>(SKIP(date), []),
  ]);
  const [road, cash, checked] = await Promise.all([
    Promise.race([roadNow(hhmm), new Promise<null>(r => setTimeout(() => r(null), 5000))]).catch(() => null),
    kvJson<{ sideCash?: number }>('perso:finances', {}).then(f => f.sideCash ?? null),
    kvJson<boolean>(CASH(date), false),
  ]);
  return { mode, items: decideNext({ road, cash, cashChecked: checked, moves: t.moves, inbox, late: t.late, today: t.today, actions: big?.items ?? [], skipped, mode, date, hhmm }) };
}

/** Jours d'affilée avec au moins une chose réglée. Aujourd'hui encore vide ne casse pas la série. */
export function streakOf(log: Record<string, number>, today: string): number {
  let n = 0;
  for (let d = log[today] ? today : addDays(today, -1); log[d]; d = addDays(d, -1)) n++;
  return n;
}

/** Choses réglées sur 7 jours, et sur les 7 d'avant (null tant qu'il n'y a pas 2 semaines d'historique). */
export function weekOf(log: Record<string, number>, today: string): { week: number; prev: number | null } {
  const sum = (a: number) => Array.from({ length: 7 }, (_, i) => log[addDays(today, -(a + i))] ?? 0).reduce((x, y) => x + y, 0);
  const first = Object.keys(log).sort()[0];
  return { week: sum(0), prev: first && first <= addDays(today, -13) ? sum(7) : null };
}

const EMPTY: Record<Mode, { title: string; why: string }> = {
  libre: { title: 'Tout est réglé', why: 'Profite de Fatima et Ibrahim' },
  travail: { title: 'Aucun client n\'attend', why: 'Le reste à ta sortie du travail' },
  conge: { title: 'Rien d\'urgent', why: 'Jour de congé : Fatima et Ibrahim' },
  nuit: { title: 'Fini pour aujourd\'hui', why: 'Le reste attend demain. Bonne nuit' },
};

export async function homeNext(): Promise<Record<string, unknown>> {
  const { date } = localNow();
  const [{ items, mode }, log] = await Promise.all([list(), kvJson<Record<string, number>>(LOG, {})]);
  return { mode, next: items[0] ?? null, after: items.slice(1, 3), left: items.length, empty: EMPTY[mode], done: log[date] ?? 0, streak: streakOf(log, date), ...weekOf(log, date) };
}

/** `delta` : +1 chose réglée, −1 si annulée. */
async function count(delta: 1 | -1): Promise<void> {
  const { date } = localNow();
  const log = await kvJson<Record<string, number>>(LOG, {});
  log[date] = Math.max(0, (log[date] ?? 0) + delta);
  for (const d of Object.keys(log).sort().slice(0, -120)) delete log[d];
  await kvPut(LOG, log);
}

type Res = { ok: boolean; message: string; next?: NextItem | null; [x: string]: unknown };
const withNext = async (r: Res): Promise<Res> => ({ ...r, next: (await list()).items[0] ?? null });

export async function homeNextAct(b: Record<string, unknown>): Promise<Res> {
  const k = String(b['k'] ?? ''), act = String(b['do'] ?? '');
  if (act === 'ask' || act === 'help') return askDzaryx(String(b['text'] ?? ''), act === 'help');
  if (!k) return { ok: false, message: 'Rien à faire.' };
  if (k.startsWith('tache:')) {
    const map = { done: 'done', undo: 'undo', later: 'tomorrow', hour: 'hour', remove: 'remove' } as const;
    const a = map[act as keyof typeof map];
    if (!a) return { ok: false, message: 'Action inconnue.' };
    const r = await (await import('./taches.js')).tacheAct(k.slice(6), a);
    if (r.ok && (a === 'done' || a === 'undo')) await count(a === 'done' ? 1 : -1);
    return withNext({ ok: r.ok, message: r.message });
  }
  if (k === 'caisse') return act === 'later' ? skip(k) : checkCash(b);
  if (k.startsWith('route:') || k.startsWith('arrivee:')) return skip(k, act === 'done' ? 'C\'est vu.' : undefined);
  if (k.startsWith('action:')) {
    if (act === 'done') {
      const message = await (await import('./grand-coach.js')).grandCoachTool({ action: 'fait', n: +k.slice(7) });
      const ok = !message.startsWith('❌');
      if (ok) await count(1);
      return withNext({ ok, message });
    }
    return skip(k);
  }
  // Clients, réservations, relances : mêmes règles et mêmes envois que la boîte de réception de l'app
  const ib = await import('./inbox.js');
  if (act === 'open') {
    const it = (await ib.inboxList()).items.find(x => x.id === k);
    if (!it) return withNext({ ok: false, message: 'Déjà réglé.' });
    const draft = it.draft || (it.kind === 'booking' ? '' : (await ib.inboxAct({ id: k, action: 'draft' }).catch(() => null))?.draft) || '';
    const raw = (it.chat ?? it.phone ?? '').replace(/\D/g, '');
    return { ok: true, message: '', kind: it.kind, name: it.name, text: it.text, draft, warn: it.flags.filter(f => f.tone === 'bad').map(f => f.label).join(' · '),
      to: it.ask && /^0[67]\d{8}$/.test(raw) ? [`+33${raw.slice(1)}`, `+213${raw.slice(1)}`] : [] };
  }
  if (act === 'later') { const r = await ib.inboxAct({ id: k, action: 'snooze', hours: 2 }); return withNext({ ok: r.ok, message: r.message ?? '' }); }
  if (act === 'rewrite') { const r = await ib.inboxAct({ id: k, action: 'rewrite', text: String(b['text'] ?? ''), how: String(b['how'] ?? 'court') }); return { ok: r.ok, message: r.message ?? '', draft: r.draft ?? '' }; }
  if (['send', 'repondu', 'ignore', 'accept', 'refuse'].includes(act)) {
    if ((act === 'accept' || act === 'refuse') && !k.startsWith('bk:')) return { ok: false, message: 'Seulement pour une réservation du site.' };
    if (act === 'send' && !String(b['text'] ?? '').trim()) return { ok: false, message: 'Message vide : rien envoyé.' };
    const r = await ib.inboxAct({ id: k, action: act, ...(act === 'send' ? { text: String(b['text']) } : {}), ...(b['to'] ? { to: String(b['to']) } : {}) });
    if (r.ok) await count(1);
    return withNext({ ok: r.ok, message: r.message ?? '' });
  }
  return { ok: false, message: 'Action inconnue.' };
}

/** Caisse du soir : montant réel compté → l'écart est noté au livre de caisse (expliqué = dépense, sinon « écart »). */
async function checkCash(b: Record<string, unknown>): Promise<Res> {
  const { date } = localNow();
  const raw = String(b['real'] ?? '').replace(',', '.').trim(), real = Number(raw);
  if (!raw || !Number.isFinite(real) || real < 0 || real > 100_000) return { ok: false, message: 'Montant invalide : rien changé.' };
  const noted = (await kvJson<{ sideCash?: number }>('perso:finances', {})).sideCash;
  if (noted == null) return { ok: false, message: 'Cash pas encore noté dans Dzaryx.' };
  const gap = Math.round((real - noted) * 100) / 100, why = String(b['why'] ?? '').trim().slice(0, 60);
  let message = '✅ Caisse juste, au centime.';
  if (Math.abs(gap) >= 1) {
    const ma = await import('./mon-argent.js');
    if (gap < 0 && why) await ma.monArgentExpense('autre', -gap, true, why);
    else {
      await ma.moveCash(gap, 0, undefined, 'none');
      await (await import('./argent-direct.js')).logCash({ d: date, delta: gap, cash: real, why: why || 'écart au comptage (widget)', kind: gap > 0 && why ? 'ajout' : 'ecart' });
    }
    message = gap < 0 ? `Il manquait ${-gap} € : noté${why ? ` (${why})` : ' comme écart sans explication'}.` : `${gap} € de plus que prévu : noté${why ? ` (${why})` : ''}.`;
  }
  await kvPut(CASH(date), true, 3 * 86_400);
  await count(1);
  return withNext({ ok: true, message });
}

/** Il écrit n'importe quoi depuis le widget → le MÊME cerveau que Telegram, avec tous ses outils. Trop long → la réponse arrive sur Telegram. */
export async function askDzaryx(text: string, help = false): Promise<Res> {
  const t = text.trim().slice(0, 1500);
  if (!t) return { ok: false, message: 'Écris ta demande.' };
  const ctx = `[WIDGET IPHONE : Kouider t'écrit depuis son écran d'accueil. Réponds en 6 lignes maximum, sans tableau ni titre. ${help ? 'Il veut avancer sur cette tâche : fais toi-même ce que tes outils permettent, puis donne UN seul prochain geste. ' : ''}Rien ne part chez un client sans son oui.]`;
  const { runInChannel } = await import('./turn-channel.js');
  const job = runInChannel('siri', async () => {
    const { processMessage } = await import('../conversation/orchestrator.js');
    const { stripToolTrace } = await import('./supabase.js');
    return stripToolTrace((await processMessage(`${ctx}\n${help ? `Aide-moi à faire ça maintenant : ${t}` : t}`, 'voice_kouider', true)).text ?? '').replace(/PHONE_URL:\s*\S+/gi, '').replace(/\*\*/g, '').trim();
  });
  const out = await Promise.race([job, new Promise<null>(r => setTimeout(() => r(null), 70_000))]);
  if (out === null) {
    void job.then(async x => { if (x) await tg(`📱 Ta demande du widget « ${t.slice(0, 80)} » :\n\n${x}`); }).catch(e => console.warn('[home-next] réponse tardive', e));
    return { ok: true, message: 'C\'est plus long que prévu. La réponse arrive sur Telegram.' };
  }
  return { ok: !!out, message: out || 'Pas de réponse, réessaie dans un instant.' };
}

async function skip(k: string, message = 'Passée pour aujourd\'hui.'): Promise<Res> {
  const { date } = localNow();
  const l = await kvJson<string[]>(SKIP(date), []);
  await kvPut(SKIP(date), [...new Set([...l, k])], 2 * 86_400);
  return withNext({ ok: true, message });
}
