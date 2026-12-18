/**
 * Ce que Kouider ouvre à son associé (18/12/2026 soir). Deux entrées : l'app (Réglages › Associé, boutons sur les fiches) et
 * l'outil acces_associe (« montre à Karim le client X », « ouvre-lui l'agenda », « qu'est-ce que Karim voit ? »).
 * Règles de visibilité : auth/assoc-scope.ts. Kouider seulement.
 */
import { supabase, editScope, associateFilterReady } from './supabase.js';
import { SECTIONS, getScope, itemKey, phoneKey, chatId, type Mode, type SectionId } from '../auth/assoc-scope.js';
import { assocName, assocActive, inAssociateContext, assocSince } from '../auth/associate.js';
import { kvGet } from './app-store.js';

export const KINDS = { client: 'client', location: 'bookings', voiture: 'cars', bien: 'properties', voiture_a_vendre: 'vehicles_for_sale', demande: 'demande', partenaire: 'partenaire' } as const;
export type Kind = keyof typeof KINDS;
export class AccessError extends Error {}
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
interface Target { keys: string[]; label: string; partner?: string }
type Row = Record<string, unknown>;

/** Retrouve la chose demandée (id exact, sinon nom). Plusieurs réponses possibles = on demande, jamais au hasard. */
async function find(kind: Kind, q: string): Promise<Target> {
  const n = norm(q); if (!n) throw new AccessError('Dis-moi laquelle ou lequel.');
  const one = <T>(l: T[], id: (x: T) => string, name: (x: T) => string): T => {
    const ex = l.find(x => id(x) === q) ?? l.find(x => norm(name(x)) === n); if (ex) return ex;
    const m = l.filter(x => norm(name(x)).includes(n));
    if (m.length === 1) return m[0]!;
    throw new AccessError(m.length ? `Plusieurs correspondent : ${m.slice(0, 6).map(name).join(', ')}. Précise.` : `Je ne trouve pas « ${q} ».`);
  };
  const rows = async (t: string, sel: string): Promise<Row[]> => { const { data, error } = await supabase.from(t).select(sel).limit(1000); if (error) throw new Error(error.message); return (data ?? []) as unknown as Row[]; };
  switch (kind) {
    case 'voiture': { const c = one(await rows('cars', 'id,name'), x => String(x['id']), x => String(x['name'])); return { keys: [itemKey('cars', String(c['id']))], label: String(c['name']) }; }
    case 'bien': { const nm = (x: Row) => String(x['title'] || x['name'] || 'Bien'), p = one(await rows('properties', 'id,title,name'), x => String(x['id']), nm); return { keys: [itemKey('properties', String(p['id']))], label: nm(p) }; }
    case 'voiture_a_vendre': { const nm = (x: Row) => [x['brand'], x['model'], x['year']].filter(Boolean).join(' '), v = one(await rows('vehicles_for_sale', 'id,brand,model,year'), x => String(x['id']), nm); return { keys: [itemKey('vehicles_for_sale', String(v['id']))], label: nm(v) }; }
    case 'location': { const nm = (x: Row) => `${x['client_name']} (${x['start_date']})`, l = (await rows('bookings', 'id,client_name,start_date,created_at')), b = one(l, x => String(x['id']), x => String(x['client_name'])); return { keys: [itemKey('bookings', String(b['id']))], label: nm(b) }; }
    case 'partenaire': { const p = one(JSON.parse((await kvGet('partners:v1')) ?? '[]') as Array<{ id: string; name: string }>, x => x.id, x => x.name); return { keys: [], label: p.name, partner: p.id }; }
    case 'demande': case 'client': {
      const { collectDemandes } = await import('../api/routes/demandes.js'), dem = await collectDemandes();
      const d = dem.find(x => x.id === q);
      if (d) return target(d);
      const bks = (await rows('bookings', 'id,client_name,client_phone')).filter(b => phoneKey(String(b['client_phone'] ?? '')));
      const people = new Map<string, Target>();
      for (const x of dem) { const t = target(x); people.set(t.keys.join(), t); }
      for (const b of bks) { const k = itemKey('client', phoneKey(String(b['client_phone']))); if (![...people.values()].some(t => t.keys.includes(k))) people.set(k, { keys: [k], label: String(b['client_name']) }); }
      const ph = phoneKey(q); if (ph) { const hit = [...people.values()].find(t => t.keys.includes(itemKey('client', ph))); return hit ?? { keys: [itemKey('client', ph)], label: q.trim() }; }
      return one([...people.values()], () => '', t => t.label);
    }
  }
}
/** Un client = sa discussion + sa demande + son téléphone (ses locations suivent). */
function target(d: { id: string; source: string; client_name?: string; client_phone?: string; title: string; fields?: Record<string, unknown> }): Target {
  const T: Record<string, string> = { lead: 'client_leads', dossier: 'dossiers', import: 'import_orders', booking: 'bookings' }, keys: string[] = [];
  if (d.source === 'whatsapp' || d.source === 'tiktok') keys.push(itemKey('chat', chatId(d.source, String(d.fields?.['chat'] ?? d.client_name ?? ''))));
  else keys.push(itemKey(T[d.source] ?? d.source, d.id.slice(d.id.indexOf('-') + 1)));
  const ph = phoneKey(d.client_phone); if (ph) keys.push(itemKey('client', ph));
  return { keys, label: d.client_name || d.title };
}

export async function shareItem(kind: Kind, q: string, mode: 'voir' | '50' | null): Promise<{ label: string; message: string }> {
  if (inAssociateContext()) throw new AccessError('C\'est Kouider qui choisit.');
  if (!(kind in KINDS)) throw new AccessError('Je ne connais pas ce type.');
  const t = await find(kind, q), who = assocName();
  if (t.partner) {
    const { upsertPartner } = await import('./partners.js');
    await upsertPartner({ share_karim: mode === '50', show_karim: mode === 'voir' }, t.partner, undefined, 'kouider');
    await associateFilterReady();
  } else {
    await editScope(s => { for (const k of t.keys) { if (mode) s.items[k] = { m: s.items[k]?.m === 'mine' ? 'mine' : mode, at: new Date().toISOString(), label: t.label.slice(0, 60) }; else delete s.items[k]; } });
    const prop = t.keys[0]?.match(/^(properties|vehicles_for_sale):(.+)$/);
    if (prop) { const { kvSet } = await import('./app-store.js'); const c = JSON.parse((await kvGet('immo:costs')) ?? '{}') as Record<string, Row>, k = `${prop[1] === 'properties' ? 'p' : 'v'}:${prop[2]}`; c[k] = { ...(c[k] ?? {}), solo: mode !== '50' }; await kvSet('immo:costs', JSON.stringify(c)); }
  }
  if (mode) void import('./assoc-notifs.js').then(m => m.notifyAssociate({ kind: 'equipe', title: { client: 'Client à suivre', demande: 'Demande à suivre', location: 'Location à suivre', voiture: 'Voiture ajoutée', bien: 'Bien ajouté', voiture_a_vendre: 'Voiture à vendre ajoutée', partenaire: 'Partenaire ajouté' }[kind], body: t.label, page: { client: 'leads', demande: 'leads', location: 'bookings', voiture: 'fleet', bien: 'immo', voiture_a_vendre: 'vente', partenaire: 'partners' }[kind] })).catch(() => {});
  return { label: t.label, message: mode === '50' ? `${t.label} : ${who} le voit, et le bénéfice est partagé 50/50.` : mode === 'voir' ? `${t.label} : ${who} le voit, le bénéfice reste à toi.` : `${t.label} : ${who} ne le voit plus, et rien n'est partagé.` };
}
/** Réglage actuel d'une chose (bouton « Associé » sur une fiche). */
export async function itemState(kind: Kind, q: string): Promise<{ label: string; mode: Mode | null }> {
  if (inAssociateContext()) throw new AccessError('C\'est Kouider qui choisit.');
  const t = await find(kind, q);
  if (t.partner) { const p = (JSON.parse((await kvGet('partners:v1')) ?? '[]') as Array<{ id: string; share_karim?: boolean; show_karim?: boolean }>).find(x => x.id === t.partner); return { label: t.label, mode: p?.share_karim === true ? '50' : p?.show_karim === true ? 'voir' : null }; }
  return { label: t.label, mode: t.keys.map(k => getScope().items[k]?.m).find(Boolean) ?? null };
}
export async function openSection(id: string, on: boolean): Promise<string> {
  if (inAssociateContext()) throw new AccessError('C\'est Kouider qui choisit.');
  const s = SECTIONS.find(x => x.id === id); if (!s) throw new AccessError(`Rubriques possibles : ${SECTIONS.map(x => x.id).join(', ')}.`);
  await editScope(x => { x.open = [...x.open.filter(o => o !== s.id), ...(on ? [s.id as SectionId] : [])]; });
  return `${s.label} : ${on ? 'ouvert' : 'fermé'} pour ${assocName()}.`;
}
/** Tout refermer d'un coup : rubriques, partages et partenaires. Ce qu'il a ajouté lui-même reste à lui. */
export async function closeAll(): Promise<string> {
  if (inAssociateContext()) throw new AccessError('C\'est Kouider qui choisit.');
  await editScope(s => { s.open = []; for (const [k, v] of Object.entries(s.items)) if (v.m !== 'mine') delete s.items[k]; });
  const { listPartners, upsertPartner } = await import('./partners.js');
  for (const p of await listPartners()) if (p.show_karim) await upsertPartner({ show_karim: false }, p.id, undefined, 'kouider');
  return `Tout est refermé : ${assocName()} ne voit plus que ce qu'il a ajouté lui-même et les partenaires 50/50.`;
}

export interface AccessState { name: string; active: boolean; since: string; sections: Array<{ id: string; label: string; sub: string; open: boolean }>; items: Array<{ kind: string; id: string; label: string; mode: Mode }>; partners: Array<{ id: string; name: string; mode: 'voir' | '50' | null }>; counts: { voitures: number; locations: number; demandes: number } }
const TABLE_LABEL: Record<string, string> = { client: 'Client', chat: 'Client', bookings: 'Location', cars: 'Voiture', properties: 'Bien', vehicles_for_sale: 'Voiture à vendre', client_leads: 'Demande', dossiers: 'Demande', import_orders: 'Demande' };
export async function accessState(): Promise<AccessState> {
  await associateFilterReady();
  const s = getScope(), seen = new Set<string>(), { runAsAssociate } = await import('../auth/associate.js');
  const names = new Map<string, string>();
  for (const [t, sel, f] of [['cars', 'id,name', (r: Row) => r['name']], ['properties', 'id,title,name', (r: Row) => r['title'] || r['name']], ['vehicles_for_sale', 'id,brand,model', (r: Row) => `${r['brand']} ${r['model']}`], ['bookings', 'id,client_name', (r: Row) => r['client_name']]] as Array<[string, string, (r: Row) => unknown]>) {
    const ids = Object.keys(s.items).filter(k => k.startsWith(`${t}:`)).map(k => k.slice(t.length + 1)); if (!ids.length) continue;
    const { data } = await supabase.from(t).select(sel).in('id', ids); for (const r of (data ?? []) as unknown as Row[]) names.set(`${t}:${r['id']}`, String(f(r) ?? ''));
  }
  const items = Object.entries(s.items).flatMap(([k, v]) => {
    const i = k.indexOf(':'), table = k.slice(0, i), kind = TABLE_LABEL[table]; if (!kind) return [];
    const label = names.get(k) || v.label; if (!label) return [];   // supprimé depuis
    const dup = `${kind}|${label}`; if (seen.has(dup)) return []; seen.add(dup); return [{ kind, id: k, label, mode: v.m }];
  });
  const view = await runAsAssociate(async () => {
    const { count } = await supabase.from('bookings').select('id', { count: 'exact', head: true }), { data } = await supabase.from('cars').select('id');
    return { voitures: (data ?? []).length, locations: count ?? 0, demandes: (await (await import('../api/routes/demandes.js')).collectDemandes()).length };
  });
  const partners = (JSON.parse((await kvGet('partners:v1')) ?? '[]') as Array<{ id: string; name: string; share_karim?: boolean; show_karim?: boolean }>).map(p => ({ id: p.id, name: p.name, mode: p.share_karim === true ? '50' as const : p.show_karim === true ? 'voir' as const : null }));
  return { name: assocName(), active: assocActive(), since: assocSince(), sections: SECTIONS.map(x => ({ ...x, open: s.open.includes(x.id) })), items, partners, counts: view };
}
/** Retirer un partage depuis la liste des réglages (clé exacte) ; toutes les clés du même client partent ensemble. */
export async function unshareKey(key: string): Promise<string> {
  if (inAssociateContext()) throw new AccessError('C\'est Kouider qui choisit.');
  const it = getScope().items[key]; if (!it) throw new AccessError('Déjà retiré.');
  await editScope(s => { for (const [k, v] of Object.entries(s.items)) if (k === key || (it.label && v.label === it.label && v.at === it.at)) delete s.items[k]; });
  return `${it.label ?? 'C\'est'} retiré : ${assocName()} ne le voit plus.`;
}
export async function accessText(): Promise<string> {
  const a = await accessState(), open = a.sections.filter(x => x.open), pt = a.partners.filter(p => p.mode), M = { mine: 'à lui', voir: 'il voit', '50': '50/50' };
  if (!a.active) return 'Aucun associé actif : personne d\'autre que toi ne voit FIK.';
  return [`👁️ Ce que ${a.name} voit en ce moment : ${a.counts.voitures} voiture(s), ${a.counts.locations} location(s), ${a.counts.demandes} demande(s).`,
    open.length ? `Rubriques ouvertes : ${open.map(x => x.label).join(', ')}.` : 'Aucune rubrique ouverte.',
    pt.length ? `Partenaires : ${pt.map(p => `${p.name} (${M[p.mode!]})`).join(', ')}.` : 'Aucun partenaire partagé.',
    a.items.length ? `Partagé ou ajouté par lui :\n${a.items.slice(0, 25).map(i => `• ${i.kind} ${i.label} : ${M[i.mode]}`).join('\n')}` : 'Rien d\'autre.', 'Tout le reste est caché.'].join('\n');
}

export async function accesAssocie(input: Record<string, unknown>): Promise<string> {
  try {
    switch (input['action']) {
      case 'partager': return `✅ ${(await shareItem(String(input['type'] ?? 'client') as Kind, String(input['nom'] ?? ''), input['mode'] === '50' ? '50' : 'voir')).message}`;
      case 'cacher': return `✅ ${(await shareItem(String(input['type'] ?? 'client') as Kind, String(input['nom'] ?? ''), null)).message}`;
      case 'ouvrir': return `✅ ${await openSection(String(input['rubrique'] ?? ''), true)}`;
      case 'fermer': return `✅ ${await openSection(String(input['rubrique'] ?? ''), false)}`;
      case 'tout_fermer': return `✅ ${await closeAll()}`;
      default: return await accessText();
    }
  } catch (e) { if (e instanceof AccessError) return e.message; throw e; }
}
