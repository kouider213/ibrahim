/**
 * GÉRER LE SITE fikconciergerie.com DEPUIS TELEGRAM (13/11/2026, Kouider : « je dois pouvoir gérer le site à 100 % à partir de Telegram »).
 * Ce que les autres outils ne faisaient pas : accepter / refuser une demande AVEC les effets du site (email au client, agenda),
 * réglages du site (annonce, WhatsApp, acompte…), FAQ, conditions, blog, newsletter, dossiers / import.
 * Les routes d'administration du site sont fermées au public (13/11) : Dzaryx passe avec le jeton interne INTERNAL_API_TOKEN.
 */
import { supabase } from './supabase.js';
import { kvGet, kvSet } from './app-store.js';
import { longDay } from './resa-suivi.js';

const SITE = 'https://fikconciergerie.com';
type R = Record<string, unknown>;

const IMPORT_STEPS: Record<string, string> = { REQUESTED: 'demande reçue', SEARCHING: 'recherche en cours', FOUND: 'véhicule trouvé', PURCHASED: 'acheté', SHIPPING: 'en transport', CUSTOMS: 'dédouanement', READY: 'prêt à récupérer', DELIVERED: 'livré', CANCELLED: 'annulé' };
const DOSSIER_STEPS: Record<string, Record<string, string>> = {
  voiture: { REQUESTED: 'demande reçue', RESERVED: 'véhicule réservé', DOCUMENTS: 'dossier et documents', PAYMENT: 'paiement', READY: 'prêt à récupérer', DELIVERED: 'livré', CANCELLED: 'annulé' },
  immo: { REQUESTED: 'demande reçue', VISIT: 'visite programmée', REVIEW: 'dossier en cours', CONTRACT: 'contrat', FINALIZED: 'finalisé', CANCELLED: 'annulé' },
  pack: { REQUESTED: 'demande reçue', CONFIRMED: 'pack confirmé', DEPOSIT: 'acompte versé', PREPARED: 'séjour préparé', ONGOING: 'séjour en cours', COMPLETED: 'terminé', CANCELLED: 'annulé' },
};
/** Ce qui s'est vraiment passé avec le mail (le site le dit depuis le 29/12), jamais une supposition. */
const mailLine = (e?: boolean | null) => (e === true ? 'E-mail envoyé au client.' : e === false ? "⚠️ L'e-mail au client n'est pas parti : préviens-le sur WhatsApp." : "Pas d'e-mail (le client n'en a pas laissé).");

async function siteApi<T = R>(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: T }> {
  const token = process.env['INTERNAL_API_TOKEN'];
  if (!token) return { ok: false, status: 503, data: { error: 'INTERNAL_API_TOKEN manquant sur Railway' } as T };
  const r = await fetch(`${SITE}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-token': token },
    body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  const data = await r.json().catch(() => ({})) as T;
  return { ok: r.ok, status: r.status, data };
}

/** 29/12 : « change une phrase du site » marche-t-il vraiment ? (jeton + page de recherche du site, lecture seule) — auto-test du matin et démarrage. */
export async function siteEditCheck(): Promise<{ ok: boolean; info: string }> {
  const r = await siteApi<{ hits?: unknown[]; error?: string }>('/api/site-texts', { q: 'réserver' }).catch(e => ({ ok: false, status: 0, data: { error: e instanceof Error ? e.message : String(e) } as { hits?: unknown[]; error?: string } }));
  const n = r.data.hits?.length ?? 0;
  return { ok: r.ok && n > 0, info: r.ok ? (n ? `${n} textes trouvés` : 'aucun texte trouvé') : `le site refuse (${r.data.error ?? r.status})` };
}
async function toArabic(texts: string[]): Promise<string[]> {
  try {
    const r = await fetch(`${SITE}/api/translate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts, target: 'ar' }), signal: AbortSignal.timeout(25_000) });
    const d = await r.json() as { translations?: string[] };
    return texts.map((t, i) => d.translations?.[i] || t);
  } catch { return texts; }
}

interface Bk { id: string; client_name: string; client_phone: string | null; start_date: string; end_date: string; nb_days: number | null; final_price: number | null; status: string; notes: string | null; currency: string | null; cars: { name: string } | null }
const fmtBk = (b: Bk) => `• ${b.client_name} — ${b.cars?.name ?? '?'} — du ${longDay(b.start_date)} au ${longDay(b.end_date)}${b.final_price ? ` — ${b.final_price} ${b.currency === 'DZD' ? 'DA' : '€'} au total` : ''} [${b.status}]`;

async function findBooking(input: R, statuses: string[]): Promise<Bk | string> {
  const id = String(input['id'] ?? '').trim();
  const q = String(input['client'] ?? '').trim();
  let req = supabase.from('bookings').select('id, client_name, client_phone, start_date, end_date, nb_days, final_price, status, notes, currency, cars(name)').in('status', statuses).order('created_at', { ascending: false }).limit(10);
  if (id) req = req.eq('id', id); else if (q) req = req.ilike('client_name', `%${q}%`);
  if (statuses.includes('REJECTED')) req = req.gte('end_date', new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' }));   // jamais une vieille demande refusée
  const { data, error } = await req;
  if (error) return `❌ ${error.message}`;
  const list = (data ?? []) as unknown as Bk[];
  if (!list.length) return `❌ Aucune demande ${statuses.join('/')} trouvée${q ? ` pour « ${q} »` : ''}.`;
  if (list.length > 1) return `⚠️ Plusieurs demandes — dis-moi laquelle (nom complet ou id) :\n${list.map(b => `${fmtBk(b)} id=${b.id}`).join('\n')}`;
  return list[0]!;
}

const SETTINGS: Record<string, string> = {
  annonce: 'announcement', announcement: 'announcement', whatsapp: 'whatsapp', whatsapp2: 'whatsapp2', whatsapp3: 'whatsapp3',
  telephone: 'phone', phone: 'phone', email: 'email', adresse: 'address', address: 'address', maps: 'maps_url', maps_url: 'maps_url',
  titre: 'hero_title', hero_title: 'hero_title', sous_titre: 'hero_subtitle', hero_subtitle: 'hero_subtitle',
  acompte: 'acompte_pct', acompte_pct: 'acompte_pct', instagram: 'instagram', tiktok: 'tiktok', facebook: 'facebook',
  clients: 'stat_clients', satisfaction: 'stat_satisfaction', disponibilite: 'availability_mode', logo: 'logo_url',
};

export async function siteAdminTool(input: R, sessionId?: string): Promise<string> {
  const action = String(input['action'] ?? 'pending');
  if (/^page_(show|set|reset)$/.test(action)) return (await import('./site-more.js')).sitePage(action, input);
  if (action === 'subscribers') return (await import('./site-more.js')).subscribers(input);

  // ── Réservations ────────────────────────────────────────────────────────
  if (action === 'pending') {
    const { data } = await supabase.from('bookings').select('id, client_name, client_phone, start_date, end_date, nb_days, final_price, status, notes, currency, cars(name)').eq('status', 'PENDING').order('created_at', { ascending: false }).limit(15);
    const l = (data ?? []) as unknown as Bk[];
    return l.length ? `📥 Demandes en attente sur le site (${l.length}) :\n${l.map(fmtBk).join('\n')}\n\n👉 « accepte <nom> » (prix final possible) ou « refuse <nom> ».` : '✅ Aucune demande en attente sur le site.';
  }
  if (action === 'accept' || action === 'reject') {
    // 22/11 : « accepte X » marche aussi sur une demande refusée avant (client finalement accepté sur WhatsApp)
    const b = await findBooking(input, action === 'accept' ? ['PENDING', 'REJECTED'] : ['PENDING']);
    if (typeof b === 'string') return b;
    const price = Number(input['price']);
    const r = await siteApi<{ error?: string; wa?: string; emailed?: boolean | null }>('/api/update-booking-status', { bookingId: b.id, status: action === 'accept' ? 'ACCEPTED' : 'REJECTED', ...(price > 0 ? { finalPrice: price } : {}) });
    if (!r.ok) return `❌ Pas fait (site : ${r.data.error ?? r.status}). La demande de ${b.client_name} est toujours en attente.`;
    if (action === 'reject') {
      // 22/11 : lien WhatsApp avec le message poli « pas disponible » déjà écrit (même texte que le bouton Telegram du site)
      let d = String(b.client_phone ?? '').replace(/\D/g, '');
      if (d.startsWith('00')) d = d.slice(2); else if (d.length === 10 && /^0[567]/.test(d)) d = `213${d.slice(1)}`; else if (d.length === 10 && d.startsWith('0')) d = `33${d.slice(1)}`;
      const dm = (x: string) => `${x.slice(8, 10)}/${x.slice(5, 7)}`;
      const first = String(b.client_name ?? '').trim().split(/\s+/)[0] ?? '';
      const when = b.cars?.name ? ` (${b.cars.name}, du ${dm(b.start_date)} au ${dm(b.end_date)})` : ` (du ${dm(b.start_date)} au ${dm(b.end_date)})`;
      // 22/11 : 2 choix — autre véhicule / complet à ces dates (jamais la vraie raison, ex. durée trop courte)
      const autre = `Bonjour ${first}, merci beaucoup pour votre demande de réservation chez FIK Conciergerie${when}. Malheureusement, ce véhicule n'est pas disponible à ces dates, nous en sommes vraiment désolés. Nous pouvons vous proposer un autre véhicule pour les mêmes dates : souhaitez-vous que je vous envoie les modèles disponibles ? Belle journée à vous !`;
      const complet = `Bonjour ${first}, merci beaucoup pour votre demande de réservation chez FIK Conciergerie${when}. Malheureusement, nous sommes complets à ces dates, nous en sommes vraiment désolés. Nous serions ravis de vous accueillir à d'autres dates si vous le souhaitez : dites-nous simplement lesquelles vous arrangent. Belle journée à vous !`;
      const link = (t: string) => `https://wa.me/${d}?text=${encodeURIComponent(t)}`;
      return `✅ Demande de ${b.client_name} REFUSÉE sur le site. ${mailLine(r.data.emailed)}${d.length >= 9 ? `\n💬 Message WhatsApp déjà écrit, choisis (appuie, puis Envoyer) :\n🚗 Autre véhicule : ${link(autre)}\n📅 Complet, autres dates : ${link(complet)}` : ''}`;
    }
    const total = price > 0 ? price : Number(b.final_price ?? 0);
    const days = Number(b.nb_days) || Math.max(1, Math.round((Date.parse(b.end_date) - Date.parse(b.start_date)) / 86_400_000));
    const cal = await siteApi<{ success?: boolean; error?: string }>('/api/calendar-event', {
      clientName: b.client_name, clientPhone: b.client_phone ?? '', carName: b.cars?.name ?? '—', startDate: b.start_date, endDate: b.end_date, nbDays: days, finalPrice: total, notes: b.notes ?? '',
    }).catch(() => ({ ok: false, status: 0, data: {} as { success?: boolean; error?: string } }));
    void import('./resa-suivi.js').then(m => m.markStep(b.id, 'conf')).catch(() => {});   // le suivi (acompte, arrivée…) démarre ici
    // 02/01/2027 : accepter ne bloque pas la voiture → le bouton « acompte reçu » arrive tout de suite
    void (async () => { const { data: full } = await supabase.from('bookings').select('*, cars(name)').eq('id', b.id).single(); if (full) await (await import('./resa-suivi.js')).askDeposit(full as never); })().catch(() => {});
    void import('./night-guard.js').then(m => m.clearClientWaiting(b.client_name)).catch(() => {});
    return `✅ Demande de ${b.client_name} ACCEPTÉE sur le site${(r.data as { wait?: boolean }).wait ? '. La voiture n\'est PAS encore bloquée : elle le sera dès que l\'acompte est noté' : ''} (${b.cars?.name ?? '?'}, du ${longDay(b.start_date)} au ${longDay(b.end_date)}, ${total} ${b.currency === 'DZD' ? 'DA' : '€'} au total, soit ${Math.round(total / days * 100) / 100} ${b.currency === 'DZD' ? 'DA' : '€'}/jour). ${mailLine(r.data.emailed)} Agenda : ${cal.ok && cal.data.success ? 'événement créé ✅' : `⚠️ pas créé (${cal.data.error ?? 'erreur'})`}. ${r.data.wa ? `\n💬 WhatsApp de confirmation prêt, avec son lien agenda et son bon PDF (appuie, puis Envoyer) : ${r.data.wa}` : 'Pense au message WhatsApp de confirmation (whatsapp_web).'}`;
  }

  // ── Corbeille, retour en arrière, état du site (29/12) : même mémoire que la page « Corbeille & historique » de l'admin ──
  if (action === 'history' || action === 'undo' || action === 'restore') {
    type Ch = { key: string; label: string; from: string; to: string }; type Ver = { key: string; at: number; by: string; changes: Ch[] }; type Bin = { key: string; at: number; name: string; type: string; photos: number; days: number };
    type H = { trash?: Bin[]; versions?: Ver[]; error?: string; name?: string; what?: string[] };
    const l = await siteApi<H>('/api/admin-history', { action: 'list' });
    if (!l.ok) return `❌ Historique du site illisible (${l.data.error ?? l.status}). Rien n'est changé.`;
    const plain = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), when = (t: number) => new Date(t).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const q = plain(String(input['text'] ?? input['client'] ?? '').trim()), id = String(input['id'] ?? '').trim();
    const vers = (l.data.versions ?? []).filter(v => !q || v.changes.some(c => plain(`${c.label} ${c.from} ${c.to}`).includes(q))), bin = (l.data.trash ?? []).filter(t => !q || plain(`${t.name} ${t.type}`).includes(q));
    const vLine = (v: Ver) => `• ${when(v.at)} (${v.by}) : ${v.changes.map(c => `${c.label} : ${c.from} → ${c.to}`).join(' ; ')} [id=${v.key}]`, bLine = (t: Bin) => `• ${t.name} (${t.type}${t.photos ? `, ${t.photos} photos` : ''}), supprimé le ${when(t.at)}, encore ${t.days} jours [id=${t.key}]`;
    if (action === 'history') return `Corbeille du site :\n${bin.slice(0, 12).map(bLine).join('\n') || 'vide'}\n\nDerniers changements :\n${vers.slice(0, 8).map(vLine).join('\n') || 'aucun gardé'}`;
    if (action === 'restore') {
      const hits = id ? bin.filter(t => t.key === id) : bin;
      if (!hits.length) return `❌ Rien de tel dans la corbeille du site.${l.data.trash?.length ? ` Elle contient : ${l.data.trash.slice(0, 8).map(t => t.name).join(', ')}.` : ' Elle est vide.'}`;
      if (hits.length > 1) return `⚠️ Plusieurs fiches possibles, demande laquelle remettre :\n${hits.slice(0, 10).map(bLine).join('\n')}`;
      const r = await siteApi<H>('/api/admin-history', { action: 'restore', key: hits[0]!.key });
      return r.ok ? `✅ ${hits[0]!.name} (${hits[0]!.type}) est remis${hits[0]!.photos ? ` avec ses ${hits[0]!.photos} photos` : ''}.` : `❌ Pas remis : ${r.data.error ?? r.status}`;
    }
    const v = id ? vers.find(x => x.key === id) : vers[0];
    if (!v) return `❌ Aucun changement du site à annuler${q ? ` pour « ${q} »` : ''}. L'historique garde les réglages, textes, questions, conditions et pages.`;
    const pick = q && !id ? v.changes.filter(c => plain(`${c.label} ${c.from} ${c.to}`).includes(q)) : v.changes;
    const r = await siteApi<H>('/api/admin-history', { action: 'back', key: v.key, keys: pick.map(c => c.key) });
    return r.ok ? `✅ Remis comme avant le ${when(v.at)} : ${pick.map(c => `${c.label} = ${c.from}`).join(' ; ')}. (Ce retour s'annule aussi.)` : `❌ Pas annulé : ${r.data.error ?? r.status}`;
  }
  if (action === 'google_reviews' || action === 'google_hide' || action === 'google_show') return (await import('./google-reviews.js')).googleReviewsTool(action === 'google_reviews' ? 'list' : action === 'google_hide' ? 'hide' : 'show', String(input['text'] ?? input['client'] ?? '').trim()).catch(e => `❌ Avis Google illisibles : ${e instanceof Error ? e.message : String(e)}`);
  if (action === 'state') {
    const r = await siteApi<{ works?: { label: string; ok: boolean; text: string }[]; todo?: { text: string }[]; unread?: number; error?: string }>('/api/admin-state', {});
    if (!r.ok) return `❌ État du site illisible (${r.data.error ?? r.status}).`;
    return `État du site :\n${(r.data.works ?? []).map(w => `${w.ok ? '✅' : '❌'} ${w.label} : ${w.text.replace(', appuyez pour essayer', '')}`).join('\n')}\n\nÀ régler :\n${(r.data.todo ?? []).map(t => `• ${t.text}`).join('\n') || 'rien'}${r.data.unread ? '\n⚠️ Une partie n\'a pas pu être lue : liste peut-être incomplète.' : ''}`;
  }

  // ── Réglages du site ────────────────────────────────────────────────────
  if (action === 'settings') {
    const { data } = await supabase.from('site_settings').select('*').eq('id', 1).single();
    const s = (data ?? {}) as R;
    return `⚙️ Réglages du site :\n${Object.entries({ annonce: 'announcement', whatsapp: 'whatsapp', whatsapp2: 'whatsapp2', whatsapp3: 'whatsapp3', telephone: 'phone', email: 'email', adresse: 'address', maps: 'maps_url', titre: 'hero_title', sous_titre: 'hero_subtitle', acompte: 'acompte_pct', instagram: 'instagram', tiktok: 'tiktok', facebook: 'facebook', clients: 'stat_clients', satisfaction: 'stat_satisfaction', disponibilite: 'availability_mode', logo: 'logo_url' }).map(([k, c]) => `• ${k} : ${c === 'availability_mode' ? (s[c] === false ? 'réelle' : 'à confirmer') : s[c] === '' || s[c] == null ? '(vide)' : String(s[c])}${k === 'acompte' ? ' %' : ''}`).join('\n')}`;
  }
  if (action === 'set_setting') {
    const field = SETTINGS[String(input['field'] ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s-]/g, '_')];
    // 29/12 : rangés dans content (pas de colonne) — 2e e-mail, sièges bébé possédés
    const ck = ({ email2: 'email2', stock_coque: 'stock_coque', stock_siege: 'stock_siege', stock_rehausseur: 'stock_rehausseur' } as Record<string, string>)[String(input['field'] ?? '').toLowerCase().replace(/[\s-]/g, '_')];
    if (ck) {
      const v = String(input['value'] ?? '').trim();
      if (ck === 'email2' ? v && !/^\S+@\S+\.\S+$/.test(v) : !/^\d{0,2}$/.test(v)) return ck === 'email2' ? '❌ Cet email n\'est pas valable. Rien n\'est changé.' : '❌ Donne un nombre de sièges (vide = pas de limite). Rien n\'est changé.';
      const { data: cur, error: e0 } = await supabase.from('site_settings').select('content').eq('id', 1).single();
      if (e0 || !cur) return `❌ Réglages illisibles, rien n'est changé.`;
      const content = ((cur as R)['content'] ?? {}) as R, next = ck === 'email2' ? { ...content, email2: v } : { ...content, extras: { ...((content['extras'] as R) ?? {}), [ck]: v } };
      const { error: e1 } = await supabase.from('site_settings').update({ content: next }).eq('id', 1);
      return e1 ? `❌ ${e1.message}` : `✅ Site mis à jour : ${ck === 'email2' ? '2e e-mail' : ck.replace('stock_', 'nombre de sièges « ') + ' »'} = ${v || '(vidé)'}.`;
    }
    if (!field) return `❌ Réglage inconnu. Possibles : ${[...new Set(Object.keys(SETTINGS).filter(k => !k.includes('_') || k === 'sous_titre'))].join(', ')}.`;
    let value: unknown = String(input['value'] ?? '').trim();
    if (field === 'acompte_pct') { const n = Number(String(value).replace('%', '')); if (!(n >= 0 && n <= 100)) return '❌ Acompte = un pourcentage entre 0 et 100.'; value = n; }
    if (/^whatsapp/.test(field)) {
      value = String(value).replace(/\D/g, '');
      if (field === 'whatsapp' && String(value).length < 9) return '❌ Le WhatsApp principal doit être un numéro complet avec l\'indicatif (ex. 32466…). Rien n\'est changé.';
    }
    if (/^stat_/.test(field)) { value = String(value).replace(/\D/g, ''); if (field === 'stat_satisfaction' && Number(value) > 100) return '❌ La satisfaction est un pourcentage entre 0 et 100.'; }
    if (field === 'availability_mode') { const v = String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); if (!/confirm|demande|reel|vrai/.test(v)) return '❌ disponibilite = « à confirmer » (le site dit « sur demande ») ou « réelle » (bouton Réserver direct).'; value = /confirm|demande/.test(v); }
    if (/^(maps_url|instagram|tiktok|facebook|logo_url)$/.test(field) && value !== '' && !/^https:\/\//.test(String(value))) return '❌ Il faut une adresse complète qui commence par https://. Rien n\'est changé.';
    if (field === 'email' && !/^\S+@\S+\.\S+$/.test(String(value))) return '❌ Cet email n\'est pas valable. Rien n\'est changé.';
    // 29/12 : adresse changée → le plan et l'itinéraire suivent (sinon ils menaient à l'ancienne agence)
    const map = field === 'address' && value ? { maps_url: `https://maps.google.com/maps?q=${encodeURIComponent(String(value))}` } : {};
    const { error } = await supabase.from('site_settings').update({ [field]: value, ...map, updated_at: new Date().toISOString() }).eq('id', 1);
    if (error) return `❌ ${error.message}`;
    return `✅ Site mis à jour : ${String(input['field'])} = ${value === '' ? '(vidé)' : value === true ? 'à confirmer' : value === false ? 'réelle' : String(value)}. ${'maps_url' in map ? 'La carte et l\'itinéraire suivent. ' : ''}Visible sur fikconciergerie.com dans la minute.`;
  }

  // ── Tous les textes du site (28/12) ─────────────────────────────────────
  if (action === 'text_find') {
    const q = String(input['text'] ?? input['value'] ?? '').trim(); if (!q) return '❌ text requis : quelques mots du texte à changer.';
    type Hit = { key: string; where: string; fr: string; ar?: string; en?: string; label?: string; changed?: boolean; image?: boolean };
    const r = await siteApi<{ hits?: Hit[]; error?: string }>('/api/site-texts', { q });
    if (!r.ok) return `❌ Textes du site illisibles (${r.data.error ?? r.status}).`;
    const h = r.data.hits ?? [];
    return h.length ? `Textes trouvés (clé → texte actuel) :\n${h.map(x => `• ${x.key}${x.label ? ` [${x.where} : ${x.label}]` : x.key.startsWith('tx:') ? ` [${x.where}]` : ''} → ${x.image ? `photo ${x.fr || '(celle d\'origine)'}` : `« ${x.fr} »`}${x.changed ? ' (déjà modifié)' : ''}`).join('\n')}\n\nPour changer : text_set + key + value.` : `Aucun texte modifiable ne contient « ${q} ». Essaie avec un seul mot de la phrase. Un prix, une voiture, un logement, un pack, un avis, un article ou une question de la FAQ se change avec son propre outil, pas ici.`;
  }
  if (action === 'text_set' || action === 'text_reset') {
    const key = String(input['key'] ?? '').trim(); let fr = String(input['value'] ?? '').trim();
    if (!key) return '❌ key requis : fais text_find d\'abord.';
    const mine = input['photo_envoyee'] === true;   // la photo qu'il vient d'envoyer dans la discussion
    if (mine) { fr = (await (await import('./site-more.js')).sentPhotos(sessionId)).at(-1) ?? ''; if (!fr) return '❌ Je n\'ai reçu aucune photo dans cette discussion : envoie-la, puis redemande.'; }
    if (action === 'text_set' && !fr) return '❌ value requis (ou text_reset pour remettre le texte d\'origine).';
    const r = await siteApi<{ before?: string; value?: string | { fr: string; ar?: string; en?: string }; missing?: string[]; error?: string }>('/api/site-texts', action === 'text_reset' ? { key, reset: true } : { key, fr, ...(input['value_ar'] ? { ar: input['value_ar'] } : {}), ...(input['value_en'] ? { en: input['value_en'] } : {}) });
    if (!r.ok) return `❌ Pas changé : ${r.status === 404 ? `la clé « ${key} » n'existe pas (text_find d'abord)` : r.data.error ?? r.status}.`;
    if (mine) await (await import('./site-more.js')).forgetPhotos(sessionId);
    void import('./listings.js').then(m => m.refreshSoon('settings')).catch(() => {});   // écrit par le site lui-même : on refait les pages
    const v = r.data.value, miss = (r.data.missing ?? []).filter(l => l !== 'es');
    return `✅ Texte du site changé.\nAvant : « ${r.data.before ?? ''} »\nMaintenant : « ${typeof v === 'string' ? v : v?.fr ?? ''} »${typeof v === 'object' && v?.ar ? `\nArabe : ${v.ar}` : ''}${typeof v === 'object' && v?.en ? `\nAnglais : ${v.en}` : ''}${miss.length ? `\n⚠️ Traduction pas faite (${miss.join(', ')}) : cette langue garde son ancien texte. Refais text_set plus tard ou donne le texte.` : ''}`;
  }

  // ── FAQ ─────────────────────────────────────────────────────────────────
  if (action === 'faq_list') {
    const { data } = await supabase.from('site_faq').select('id, question_fr, answer_fr, position').order('position');
    return ((data ?? []) as R[]).map(f => `#${f['id']} ${f['question_fr']}\n   → ${String(f['answer_fr']).slice(0, 160)}`).join('\n') || 'FAQ vide.';
  }
  if (action === 'faq_add') {
    const q = String(input['question'] ?? '').trim(), a = String(input['answer'] ?? '').trim();
    if (!q || !a) return '❌ question + answer requis.';
    const [qa, aa] = await toArabic([q, a]);
    const { data: last } = await supabase.from('site_faq').select('position').order('position', { ascending: false }).limit(1);
    const { error } = await supabase.from('site_faq').insert({ question_fr: q, answer_fr: a, question_ar: qa, answer_ar: aa, position: Number((last as R[] | null)?.[0]?.['position'] ?? 0) + 1 });
    return error ? `❌ ${error.message}` : `✅ Question ajoutée à la FAQ du site (français + arabe) : « ${q} »`;
  }
  if (action === 'faq_update') {
    const id = String(input['id'] ?? '').trim(), q = String(input['question'] ?? '').trim(), a = String(input['answer'] ?? '').trim();
    if (!id || (!q && !a)) return '❌ id (faq_list) + question et/ou answer requis.';
    const upd: R = {};
    if (q) { upd['question_fr'] = q; upd['question_ar'] = (await toArabic([q]))[0]; }
    if (a) { upd['answer_fr'] = a; upd['answer_ar'] = (await toArabic([a]))[0]; }
    const { error, count } = await supabase.from('site_faq').update(upd, { count: 'exact' }).eq('id', id);
    return error ? `❌ ${error.message}` : count ? `✅ Question #${id} modifiée sur le site (français + arabe).` : `❌ Question #${id} introuvable.`;
  }
  if (action === 'faq_delete') {
    const id = String(input['id'] ?? '').trim(); if (!id) return '❌ id requis (faq_list).';
    const { error, count } = await supabase.from('site_faq').delete({ count: 'exact' }).eq('id', id);
    return error ? `❌ ${error.message}` : count ? `✅ Question #${id} retirée de la FAQ.` : `❌ Question #${id} introuvable.`;
  }

  // ── Conditions ──────────────────────────────────────────────────────────
  if (action === 'conditions_list') {
    const { data } = await supabase.from('site_conditions').select('id, section, text_fr, position').order('section').order('position');
    return ((data ?? []) as R[]).map(c => `[${c['section']}] ${String(c['text_fr']).slice(0, 200)} (id=${c['id']})`).join('\n') || 'Aucune condition.';
  }
  if ((action === 'conditions_add' || action === 'conditions_update') && /[âa]ge minimum|passeport|\b\d{2}\s*ans\b/i.test(String(input['text'] ?? ''))) return '❌ L\'âge minimum et le passeport se changent avec l\'outil conditions_location (un seul réglage pour tout).';
  if (action === 'conditions_add') {
    const section = String(input['section'] ?? 'location').trim(), text = String(input['text'] ?? '').trim();
    if (!text) return '❌ text requis.';
    const [ar] = await toArabic([text]);
    const { data: last } = await supabase.from('site_conditions').select('position').eq('section', section).order('position', { ascending: false }).limit(1);
    const { error } = await supabase.from('site_conditions').insert({ section, text_fr: text, text_ar: ar, position: Number((last as R[] | null)?.[0]?.['position'] ?? 0) + 1 });
    if (!error) await kvSet('nightguard:site', '', 60).catch(() => {});   // l'assistant IA relit les conditions
    return error ? `❌ ${error.message}` : `✅ Condition ajoutée au site (section ${section}, français + arabe).`;
  }
  if (action === 'conditions_update') {
    const id = String(input['id'] ?? '').trim(), text = String(input['text'] ?? '').trim();
    if (!id || !text) return '❌ id (conditions_list) + text requis.';
    const { error, count } = await supabase.from('site_conditions').update({ text_fr: text, text_ar: (await toArabic([text]))[0] }, { count: 'exact' }).eq('id', id);
    if (!error && count) await kvSet('nightguard:site', '', 60).catch(() => {});
    return error ? `❌ ${error.message}` : count ? '✅ Condition modifiée sur le site (français + arabe).' : '❌ Condition introuvable.';
  }
  if (action === 'conditions_delete') {
    const id = String(input['id'] ?? '').trim(); if (!id) return '❌ id requis (conditions_list).';
    const { error, count } = await supabase.from('site_conditions').delete({ count: 'exact' }).eq('id', id);
    if (!error && count) await kvSet('nightguard:site', '', 60).catch(() => {});
    return error ? `❌ ${error.message}` : count ? '✅ Condition retirée du site.' : '❌ Condition introuvable.';
  }

  // ── Blog ────────────────────────────────────────────────────────────────
  if (action === 'blog_list') {
    const { data } = await supabase.from('blog_posts').select('id, slug, title_fr, published, created_at').order('created_at', { ascending: false }).limit(20);
    return ((data ?? []) as R[]).map(p => `#${p['id']} ${p['published'] ? '🟢' : '⚪'} ${p['title_fr']} — ${SITE}/blog/${p['slug']}`).join('\n') || 'Aucun article.';
  }
  if (action === 'blog_add') {
    const title = String(input['title'] ?? '').trim(), body = String(input['body'] ?? '').trim();
    if (!title || body.length < 50) return '❌ title + body (au moins quelques phrases) requis.';
    const excerpt = String(input['excerpt'] ?? '').trim() || body.replace(/\s+/g, ' ').slice(0, 160);
    const [ta, ea, ba] = await toArabic([title, excerpt, body]);
    const slug = title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
    const published = input['publish'] === true;
    const { data, error } = await supabase.from('blog_posts').insert({ slug, title_fr: title, title_ar: ta, excerpt_fr: excerpt, excerpt_ar: ea, body_fr: body, body_ar: ba, published }).select('id').single();
    return error ? `❌ ${error.message}` : `✅ Article ${published ? 'PUBLIÉ' : 'enregistré en brouillon'} (#${(data as R)['id']}) : ${SITE}/blog/${slug}${published ? '' : ' — « publie l\'article » pour le mettre en ligne.'}`;
  }
  if (action === 'blog_update') {
    const id = String(input['id'] ?? '').trim(); if (!id) return '❌ id requis (blog_list).';
    const upd: R = {};
    for (const [k, c] of [['title', 'title'], ['excerpt', 'excerpt'], ['body', 'body']] as const) { const v = String(input[k] ?? '').trim(); if (v) { upd[`${c}_fr`] = v; upd[`${c}_ar`] = (await toArabic([v]))[0]; } }
    if (!Object.keys(upd).length) return '❌ title, body ou excerpt requis.';
    const { error, count } = await supabase.from('blog_posts').update({ ...upd, updated_at: new Date().toISOString() }, { count: 'exact' }).eq('id', id);
    return error ? `❌ ${error.message}` : count ? `✅ Article #${id} modifié (français + arabe), même adresse.` : '❌ Article introuvable.';
  }
  if (action === 'blog_publish') {
    const id = String(input['id'] ?? '').trim(); if (!id) return '❌ id requis (blog_list).';
    const on = input['published'] !== false;
    const { error, count } = await supabase.from('blog_posts').update({ published: on, updated_at: new Date().toISOString() }, { count: 'exact' }).eq('id', id);
    return error ? `❌ ${error.message}` : count ? `✅ Article #${id} ${on ? 'publié' : 'retiré du site (brouillon)'}.` : '❌ Article introuvable.';
  }
  if (action === 'blog_delete') {
    const id = String(input['id'] ?? '').trim(); if (!id) return '❌ id requis (blog_list).';
    const { error, count } = await supabase.from('blog_posts').delete({ count: 'exact' }).eq('id', id);
    return error ? `❌ ${error.message}` : count ? `✅ Article #${id} supprimé.` : '❌ Article introuvable.';
  }

  // ── Newsletter (envoi à tous les abonnés → relecture obligatoire) ───────
  if (action === 'newsletter') {
    const title = String(input['title'] ?? '').trim(), body = String(input['body'] ?? '').trim();
    if (!title || !body) return '❌ title + body requis.';
    const { count } = await supabase.from('newsletter_subscribers').select('id', { count: 'exact', head: true }).eq('status', 'active');
    const sig = `${title}|${body}`.slice(0, 500);
    if (input['test'] === true) {
      const r = await siteApi<{ error?: string }>('/api/newsletter-send', { title, body, test: true });
      return r.ok ? '✅ Email de TEST envoyé (à l\'adresse de l\'admin). Regarde-le, puis dis « envoie la newsletter » pour l\'envoyer à tous.' : `❌ Test pas parti : ${r.data.error ?? r.status}`;
    }
    if (input['confirmed'] !== true || (await kvGet('site:nl:preview').catch(() => null)) !== sig) {
      await kvSet('site:nl:preview', sig, 30 * 60);
      return `📰 Newsletter à envoyer à ${count ?? '?'} abonné(s) :\nTitre : « ${title} »\n${body.slice(0, 1200)}\n\nDEMANDE À KOUIDER : « Je l'envoie à tout le monde ? » (ou « envoie un test d'abord »). Après son oui → même outil, même texte, confirmed:true.`;
    }
    await kvSet('site:nl:preview', '', 60);
    const r = await siteApi<{ sent?: number; error?: string }>('/api/newsletter-send', { title, body });
    return r.ok ? `✅ Newsletter envoyée (${r.data.sent ?? count ?? '?'} abonnés).` : `❌ Newsletter pas envoyée : ${r.data.error ?? r.status}`;
  }

  // ── Dossiers & import ───────────────────────────────────────────────────
  if (action === 'dossiers') {
    const [{ data: d }, { data: i }] = await Promise.all([
      supabase.from('dossiers').select('id, kind, status, client_name, client_phone, created_at').order('created_at', { ascending: false }).limit(15),
      supabase.from('import_orders').select('id, status, client_name, client_phone, created_at').order('created_at', { ascending: false }).limit(15),
    ]);
    const L = (x: R[] | null, t: string) => (x ?? []).map(r => `• ${t} ${r['client_name'] ?? '?'} (${r['client_phone'] ?? ''}) — ${r['kind'] ? `${r['kind']} · ` : ''}${r['status']} — id=${r['id']}`);
    const all = [...L(d as R[] | null, '📁'), ...L(i as R[] | null, '🚢')];
    return all.length ? `Dossiers et commandes import :\n${all.join('\n')}` : 'Aucun dossier ni commande import.';
  }
  if (action === 'dossier_status') {
    const id = String(input['id'] ?? '').trim(), status = String(input['status'] ?? '').trim().toUpperCase();
    if (!id || !status) return '❌ id + status requis (liste : action dossiers).';
    // 29/12 : une commande d'importation se rangeait au mauvais endroit (« dossier introuvable ») ; une étape inventée était écrite telle quelle
    const [{ data: d }, { data: i }] = await Promise.all([supabase.from('dossiers').select('client_name, kind').eq('id', id).maybeSingle(), supabase.from('import_orders').select('client_name').eq('id', id).maybeSingle()]);
    const row = (i ?? d) as R | null; if (!row) return '❌ Dossier introuvable. Regarde la liste avec action dossiers, puis reprends le bon id.';
    const steps = i ? IMPORT_STEPS : DOSSIER_STEPS[String(row['kind'])] ?? DOSSIER_STEPS['voiture']!;
    if (!steps[status]) return `❌ Étape inconnue. Étapes possibles : ${Object.entries(steps).map(([k, v]) => `${k} (${v})`).join(', ')}.`;
    const r = await siteApi<{ error?: string; emailed?: boolean | null }>(i ? '/api/update-import-order' : '/api/update-dossier', { id, patch: { status } });
    return r.ok ? `✅ ${i ? 'Importation' : 'Dossier'} de ${row['client_name'] ?? '?'} : ${steps[status]}. ${mailLine(r.data.emailed)}` : `❌ ${r.data.error ?? r.status}`;
  }

  return '❌ Action inconnue. Actions : pending, accept, reject, settings, set_setting, text_find, text_set, text_reset, history, undo, restore, state, google_reviews, google_hide, google_show, faq_list, faq_add, faq_update, faq_delete, conditions_list, conditions_add, conditions_update, conditions_delete, blog_list, blog_add, blog_update, blog_publish, blog_delete, newsletter, dossiers, dossier_status.';
}
