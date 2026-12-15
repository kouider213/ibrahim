import { randomBytes } from 'crypto';
import { engine, emptyState, clean, okDay } from './engine.js';
import { clientAnswer, bossPlan, type Agency, type Ask, type Car } from './ai.js';

// Les agences clientes de FIK (15/12) : une fiche et un état PAR agence (app_kv agc:a:<id> et agc:s:<id>).
// Toute fonction reçoit l'id déjà vérifié par la route : aucune ne lit deux agences à la fois, sauf la liste de Kouider.

export interface Kv { get(k: string): Promise<string | null>; set(k: string, v: string, ttl?: number): Promise<void>; del(k: string): Promise<void> }
export interface Deps { kv: Kv; ask: Ask; photo(id: string, data: Buffer, type: string): Promise<string> }
interface State { ev: any[]; conv: any[]; price: Record<string, number>; ia: boolean; log: { h: string; t: string }[]; boss: { w: string; t: string }[]; n: number; pend: unknown }
export const okId = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{1,38}$/.test(s);
const RESERVED = new Set(['api', 'admin', 'espace', 'public', 'cal', 'login', 'logout']);
export const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 38);
const link = (v: unknown) => { const s = clean(v, 300); return /^https:\/\/[^\s]+$/.test(s) ? s : ''; };

export function agencies({ kv, ask, photo }: Deps) {
  const locks = new Map<string, Promise<unknown>>();
  function lock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const run = (locks.get(id) ?? Promise.resolve()).catch(() => {}).then(fn);
    locks.set(id, run); void run.catch(() => {}).finally(() => { if (locks.get(id) === run) locks.delete(id); });
    return run;
  }
  const get = async (id: string) => (okId(id) ? JSON.parse((await kv.get(`agc:a:${id}`)) ?? 'null') as Agency | null : null);
  const saveAgency = (a: Agency) => kv.set(`agc:a:${a.id}`, JSON.stringify(a));
  const state = async (id: string) => JSON.parse((await kv.get(`agc:s:${id}`)) ?? 'null') as State | null ?? emptyState() as State;
  const ids = async () => JSON.parse((await kv.get('agc:index')) ?? '[]') as string[];

  /** Lit, modifie, enregistre l'état d'UNE agence, un seul écrivain à la fois. */
  function edit<T>(id: string, fn: (E: any, DB: State, a: Agency) => T | Promise<T>): Promise<T> {
    return lock(id, async () => {
      const a = await get(id); if (!a) throw new Error('Agence introuvable');
      const DB = await state(id), E = engine(a, DB), r = await fn(E, DB, a);
      E.flush(); await kv.set(`agc:s:${id}`, JSON.stringify(DB)); return r;
    });
  }
  /** Ce que voit l'écran de l'espace (jamais le mot de passe ni les notes internes du moteur). */
  async function view(id: string) {
    const a = await get(id); if (!a) return null;
    const DB = await state(id), E = engine(a, DB), { account, ...pub } = a;
    return { agency: { ...pub, login: account?.email ?? '' }, today: E.todayIso, ev: DB.ev, price: DB.price, ia: DB.ia, log: DB.log, boss: DB.boss,
      conv: DB.conv.map((c: any) => ({ id: c.id, name: c.name, tel: c.tel, ia: c.ia, need: c.need, un: c.un, m: c.m })) };
  }

  async function clientSays(id: string, conv: string | null, text: string): Promise<string> {
    const t = clean(text, 500); if (!t) return conv ?? '';
    let ai = false;
    const cid = await edit(id, (E, DB) => {
      const c = (conv && E.conv(conv)) || E.newConv(`Client ${DB.n}`, ''); ai = E.incoming(c, t); return c.id as string;
    });
    if (ai) {
      const a = (await get(id))!, DB = await state(id), c = DB.conv.find((x: any) => x.id === cid);
      const ans = c ? await clientAnswer(ask, a, DB.price, c.m) : null;
      await edit(id, E => { const k = E.conv(cid); if (!k || k.m.at(-1)?.w !== 'c') return; if (ans) { E.say(k, 'ia', ans); k.need = ''; } else E.handoff(k); });
    }
    return cid;
  }
  async function bossSays(id: string, text: string): Promise<string> {
    const t = clean(text, 300); if (!t) return '';
    let out = await edit(id, (E, DB) => { const r = E.boss(t) as string | null; DB.boss.push({ w: 'v', t }); if (r) DB.boss.push({ w: 'ia', t: r }); return r; });
    if (!out) {
      const a = (await get(id))!, DB = await state(id), E0 = engine(a, DB), p = await bossPlan(ask, a, E0.todayIso, E0.summary(), t, DB.boss.slice(0, -1));
      out = await edit(id, (E, D) => { const r = (p ? E.fromAi(p) : E.HELP) as string; D.boss.push({ w: 'ia', t: r }); return r; });
    }
    await edit(id, (_E, DB) => { DB.boss = DB.boss.slice(-60); });
    return out;
  }

  const saveCar = (id: string, o: any) => lock(id, async () => {
    const a = await get(id); if (!a) throw new Error('Agence introuvable');
    const name = clean(o.name, 60); if (name.length < 2) return { err: 'Il manque le nom de la voiture.' };
    let c = a.cars.find(x => x.id === o.id);
    if (!c) { if (a.cars.length >= 200) return { err: '200 voitures au maximum.' }; c = { id: `${slug(name).slice(0, 24) || 'auto'}-${randomBytes(2).toString('hex')}`, name, tag: '', info: '', img: '' } as Car; a.cars.push(c); }
    c.name = name; c.tag = clean(o.tag, 30); c.info = clean(o.info, 80);
    if (typeof o.photo === 'string' && o.photo) {
      const m = o.photo.match(/^data:image\/(jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$/), buf = m ? Buffer.from(m[2]!, 'base64') : null;
      if (!m || !buf || buf.length > 3_000_000) return { err: 'Photo illisible ou trop lourde.' };
      c.img = await photo(id, buf, `image/${m[1]}`); delete c.pos;
    }
    await saveAgency(a); return { msg: `${c.name} est enregistrée.`, id: c.id };
  });

  /** Une action de l'espace. who = « vous » ; tout passe par le moteur. */
  async function op(id: string, o: any): Promise<{ msg?: string; err?: string; conv?: string; id?: string }> {
    const a = await get(id); if (!a) return { err: 'Agence introuvable' };
    switch (o?.op) {
      case 'accept': case 'refuse': case 'dates': case 'add': case 'maint': case 'price': return edit(id, (E, DB) => {
        const n = DB.log.length ? JSON.stringify(DB.log[0]) + DB.log.length : '', msg = E.write(o) as string;   // rien d'écrit au journal = refusé
        return n === (DB.log.length ? JSON.stringify(DB.log[0]) + DB.log.length : '') ? { err: msg } : { msg };
      });
      case 'ia': return edit(id, (E, DB) => { const on = !!o.on, c = o.conv && E.conv(o.conv); if (c) c.ia = on; else DB.ia = on; E.log(`${c ? c.name + ' : r' : 'R'}éponses automatiques ${on ? 'activées' : 'coupées'}`); return { msg: on ? 'L’assistant répond.' : 'L’assistant ne répond plus.' }; });
      case 'read': return edit(id, E => { const c = E.conv(o.conv); if (c) c.un = 0; return {}; });
      case 'say': return edit(id, E => { const c = E.conv(o.conv), t = clean(o.t, 500); if (!c || !t) return { err: 'Message vide.' }; E.say(c, 'v', t); c.need = ''; c.ia = false; E.log(`${c.name} : vous avez repris la conversation`); return {}; });
      case 'client': return a.demo ? { conv: await clientSays(id, typeof o.conv === 'string' ? o.conv : null, String(o.t ?? '')) } : { err: 'Réservé à la démo.' };
      case 'boss': return { msg: await bossSays(id, String(o.t ?? '')) };
      case 'car': return saveCar(id, o);
      case 'carOff': return lock(id, async () => { const x = (await get(id))!, c = x.cars.find(y => y.id === o.id); if (!c) return { err: 'Voiture introuvable.' }; c.off = !!o.off; await saveAgency(x); return { msg: c.off ? `${c.name} est retirée du site et de l’agenda.` : `${c.name} est de retour.` }; });
      case 'infos': return lock(id, async () => {
        const x = (await get(id))!; x.address = clean(o.address, 160); x.hours = clean(o.hours, 80); x.phones = String(o.phones ?? '').split(/[,\n]/).map(p => clean(p, 24)).filter(p => /\d{6}/.test(p.replace(/\D/g, ''))).slice(0, 4);
        x.conditions = String(o.conditions ?? '').split('\n').map(l => clean(l, 400)).join('\n').slice(0, 3000); x.instagram = link(o.instagram); x.tiktok = link(o.tiktok); x.map = link(o.map);
        await saveAgency(x); return { msg: 'Enregistré. Le site et l’assistant utilisent ces informations.' };
      });
      default: return { err: 'Action inconnue.' };
    }
  }

  async function create(o: any): Promise<{ id?: string; err?: string }> {
    const name = clean(o.name, 60), id = slug(name); if (!okId(id) || RESERVED.has(id)) return { err: 'Donnez un nom d’agence.' };
    return lock('index', async () => {
      if (await get(id)) return { err: 'Cette agence existe déjà.' };
      const a: Agency = { id, name, city: clean(o.city, 40), address: '', hours: '', phones: clean(o.phone, 24) ? [clean(o.phone, 24)] : [], whatsapp: '', conditions: '', accent: /^#[0-9a-f]{6}$/i.test(o.accent) ? o.accent : '#FF6A1A',
        currency: o.currency === '€' ? '€' : 'DA', tz: o.currency === '€' ? 'Europe/Paris' : 'Africa/Algiers', cars: [], sites: ['vitrine'], site: 'vitrine', status: 'live', public: false, demo: true, cal: randomBytes(16).toString('hex'), createdAt: new Date().toISOString() };
      await saveAgency(a); await kv.set('agc:index', JSON.stringify([id, ...(await ids())])); return { id };
    });
  }
  const list = async () => Promise.all((await ids()).map(async id => {
    const a = (await get(id))!, DB = await state(id);
    return { id, name: a.name, city: a.city, site: a.site, sites: a.sites, status: a.status, public: a.public, login: a.account?.email ?? '', cars: a.cars.filter(c => !c.off).length, wait: DB.ev.filter((e: any) => e.st === 'wait').length, booked: DB.ev.filter((e: any) => e.st === 'ok').length, need: DB.conv.filter((c: any) => c.need).length, createdAt: a.createdAt };
  }));
  const patch = (id: string, fn: (a: Agency) => void) => lock(id, async () => { const a = await get(id); if (!a) throw new Error('Agence introuvable'); fn(a); await saveAgency(a); return a; });

  /** Calendrier à ajouter dans Google Agenda ou l'iPhone (adresse secrète, lecture seule). */
  async function ics(id: string, secret: string): Promise<string | null> {
    const a = await get(id); if (!a || a.status !== 'live' || !secret || secret !== a.cal) return null;
    const DB = await state(id), d = (s: string) => s.replace(/-/g, ''), x = (s: string) => s.replace(/([\;,])/g, '\\$1').replace(/\n/g, '\\n'), next = (s: string) => new Date(Date.parse(`${s}T12:00Z`) + 864e5).toISOString().slice(0, 10);
    const now = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FIK//Agences//FR', `X-WR-CALNAME:${x(a.name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
      ...DB.ev.filter((e: any) => okDay(e.a) && okDay(e.b)).flatMap((e: any) => ['BEGIN:VEVENT', `UID:${a.id}-${e.id}@fik`, `DTSTAMP:${now}`, `DTSTART;VALUE=DATE:${d(e.a)}`, `DTEND;VALUE=DATE:${d(next(e.b))}`,
        `SUMMARY:${x(`${e.st === 'wait' ? 'À valider : ' : ''}${a.cars.find(c => c.id === e.car)?.name ?? 'Voiture'}, ${e.who}`)}`, 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');
  }
  const fromSite = (id: string, v: unknown) => edit(id, E => E.fromSite(v ?? {}) as string);
  return { get, view, op, create, list, patch, ics, fromSite, edit };
}
