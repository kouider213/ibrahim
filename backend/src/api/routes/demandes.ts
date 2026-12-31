// Demandes du site agrégées pour l'app Dzaryx : leads + dossiers + importations + réservations en attente.
// Même base Supabase que le site → tout ce qui arrive sur le site apparaît dans l'app.
import { siteHeaders } from '../../integrations/site-auth.js';
import { periodFr } from '../../integrations/period-fr.js';
import { Router } from 'express';
import { supabase } from '../../integrations/supabase.js';
import { requireMobileAuth } from '../middleware/auth.js';
import { inAssociateContext, assocSince } from '../../auth/associate.js';
import { sectionOpen } from '../../auth/assoc-scope.js';
import { listWaDemandes, updateWaDemande, deleteWaDemande, archiveStale, demandeTitle as waTitle, type WaDemande } from '../../integrations/wa-demandes.js';

import { waitOf, askedDates } from '../../integrations/demande-wait.js';
import { clientAge, birthDateAge, lastOuts } from '../../integrations/whatsapp-web.js';
import { ttKey } from '../../integrations/night-guard.js';

const router = Router();

type Demande = {
  id: string; source: 'lead' | 'dossier' | 'import' | 'booking' | 'whatsapp' | 'tiktok';
  ref?: string; title: string; client_name?: string; client_phone?: string;
  client_email?: string; status?: string; lang?: string; created_at?: string;
  meta?: string; admin_path: string; kind?: string;
  wait?: 'nouveau' | 'reecrit' | 'promis' | null;   // 31/12 : qui attend vraiment une réponse
  facts?: { dates?: string; age?: number; never?: boolean };
  fields?: Record<string, unknown>; // champs bruts éditables (fiche de la Carte live)
};

/** Attente réelle + ce que le client a écrit (dates, âge), pour lire la carte d'un coup d'œil. */
function waitInfo(w: WaDemande, lastOut?: { at: number; text: string }): Pick<Demande, 'wait' | 'facts'> {
  const age = clientAge(w.text) ?? birthDateAge(w.text), dates = askedDates(w.text);
  return { wait: waitOf(w, lastOut), facts: { ...(dates ? { dates } : {}), ...(age !== null ? { age } : {}), ...(!w.replied_at && /^(?:nouveau|sans suite)$/.test(w.status) ? { never: true } : {}) } };
}

/** Toutes les demandes, telles que la personne connectée les voit (contexte associé = filtré). */
export async function collectDemandes(): Promise<Demande[]> {
  const out: Demande[] = [];
  await archiveStale(30).catch(() => 0);   // 24/11 : WhatsApp / TikTok sans nouvelles depuis 30 j → « sans suite »

  // 18/12 soir : l'associé voit aussi une demande du site (depuis son arrivée) qui parle d'une voiture à lui ou vient d'un client à lui
  const asso = inAssociateContext();
  type LeadQ = PromiseLike<{ data: Array<Record<string, any>> | null }>;
  const own = async (_table: string, text: (r: Record<string, any>) => string, q: (from: typeof supabase) => LeadQ): Promise<Array<Record<string, any>>> => {
    const mine = (await q(supabase)).data ?? []; if (!asso || sectionOpen('demandes')) return mine;
    const ids = new Set(mine.map(r => r['id'])), since = assocSince(), S = await import('../../integrations/supabase.js');
    const all = (await S.outsideAssociate(() => q(supabase))).data ?? [];
    return [...mine, ...all.filter(r => !ids.has(r['id']) && String(r['created_at'] ?? '') >= since && (S.visiblePhone(r['client_phone']) || S.mentionsVisibleCar(text(r))))];
  };
  const safe = async (fn: () => Promise<void>) => { try { await fn(); } catch (e) { console.warn('[demandes]', (e as Error).message); } };

  await Promise.all([
    safe(async () => {
      const data = await own('client_leads', r => `${r['criteria'] ?? ''} ${r['category'] ?? ''}`, db => db.from('client_leads')
        .select('id, client_name, client_phone, client_email, category, criteria, budget_max, currency, status, lang, created_at')
        .order('created_at', { ascending: false }).limit(120) as unknown as LeadQ);
      for (const l of data) out.push({
        id: 'lead-' + l.id, source: 'lead', title: l.criteria || l.category || 'Lead',
        client_name: l.client_name, client_phone: l.client_phone, client_email: l.client_email,
        status: l.status, lang: l.lang, created_at: l.created_at,
        meta: [l.category, l.budget_max ? `${l.budget_max} ${l.currency || ''}` : ''].filter(Boolean).join(' · '),
        admin_path: '/admin/leads',
      });
    }),
    safe(async () => {
      const data = await own('dossiers', r => String(r['subject'] ?? ''), db => db.from('dossiers')
        .select('id, ref, kind, status, client_name, client_phone, client_email, subject, budget, currency, lang, created_at')
        .order('created_at', { ascending: false }).limit(120) as unknown as LeadQ);
      for (const d of data) out.push({
        id: 'dossier-' + d.id, source: 'dossier', ref: d.ref, title: d.subject || d.kind, kind: d.kind,
        client_name: d.client_name, client_phone: d.client_phone, client_email: d.client_email,
        status: d.status, lang: d.lang, created_at: d.created_at,
        meta: [d.kind, d.budget ? `${d.budget} ${d.currency || ''}` : ''].filter(Boolean).join(' · '),
        admin_path: '/admin/dossiers',
      });
    }),
    safe(async () => {
      const data = await own('import_orders', _r => '', db => db.from('import_orders')
        .select('id, order_ref, status, client_name, client_phone, client_email, vehicle_brand, vehicle_model, vehicle_year, budget, currency, country_origin, notes_admin, lang, created_at')
        .order('created_at', { ascending: false }).limit(120) as unknown as LeadQ);
      for (const o of data) out.push({
        id: 'import-' + o.id, source: 'import', ref: o.order_ref,
        title: [o.vehicle_brand, o.vehicle_model, o.vehicle_year].filter(Boolean).join(' ') || 'Importation',
        client_name: o.client_name, client_phone: o.client_phone, client_email: o.client_email,
        status: o.status, lang: o.lang, created_at: o.created_at,
        meta: o.budget ? `${o.budget} ${o.currency || ''}` : '',
        admin_path: '/admin/import',
        fields: { vehicle_brand: o.vehicle_brand, vehicle_model: o.vehicle_model, vehicle_year: o.vehicle_year, budget: o.budget, currency: o.currency, country_origin: o.country_origin, notes_admin: o.notes_admin },
      });
    }),
    safe(async () => {
      const { data } = await supabase.from('bookings')
        .select('id, client_name, client_phone, client_email, status, start_date, end_date, final_price, currency, client_lang, created_at, cars(name)')
        .eq('status', 'PENDING').order('created_at', { ascending: false }).limit(60);
      for (const b of (data ?? []) as Array<Record<string, unknown> & { cars?: { name?: string } }>) out.push({
        id: 'booking-' + b.id, source: 'booking',
        title: (b.cars?.name as string) || 'Réservation',
        client_name: b.client_name as string, client_phone: b.client_phone as string, client_email: b.client_email as string,
        status: b.status as string, lang: b.client_lang as string, created_at: b.created_at as string,
        meta: periodFr(String(b.start_date ?? ''), String(b.end_date ?? '')) + (b.final_price ? ` · ${b.final_price} ${b.currency || '€'}` : ''),
        admin_path: '/admin/bookings',
      });
    }),
    safe(async () => {
      // 24/11 : demandes reçues sur WhatsApp (enregistrées par whatsapp-web.ts → wa-demandes.ts)
      const outs = await lastOuts();
      for (const w of await listWaDemandes()) out.push({
        ...waitInfo(w, outs.get(w.chat.toLowerCase())),
        id: 'whatsapp-' + w.id, source: 'whatsapp',
        title: waTitle(w.text),
        client_name: w.chat, client_phone: w.phone, status: w.status, lang: w.lang, created_at: w.updated_at,
        meta: w.count > 1 ? `${w.count} messages` : '',
        admin_path: '', fields: { text: w.text, chat: w.chat, first_at: w.created_at },
      });
    }),
    safe(async () => {
      // 24/11 : messages privés + commentaires TikTok (cloudpc/tiktok_web.py → tiktok-web.ts)
      const outs = await lastOuts();
      for (const w of await listWaDemandes('tiktok')) out.push({
        ...waitInfo(w, outs.get(ttKey(w.chat).toLowerCase())),
        id: 'tiktok-' + w.id, source: 'tiktok',
        title: waTitle(w.text),
        client_name: w.chat, status: w.status, lang: w.lang, created_at: w.updated_at,
        meta: [w.via === 'comment' ? `commentaire${w.video ? ` · ${w.video}` : ''}` : 'message privé', w.count > 1 ? `${w.count} messages` : ''].filter(Boolean).join(' · '),
        admin_path: '', kind: w.via, fields: { text: w.text, chat: w.chat, first_at: w.created_at, video: w.video },
      });
    }),
  ]);

  out.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return out;
}

router.get('/', requireMobileAuth, async (_req, res) => {
  const out = await collectDemandes();
  const counts = {
    total: out.length,
    lead: out.filter(d => d.source === 'lead').length,
    dossier: out.filter(d => d.source === 'dossier').length,
    import: out.filter(d => d.source === 'import').length,
    booking: out.filter(d => d.source === 'booking').length,
    whatsapp: out.filter(d => d.source === 'whatsapp').length,
    tiktok: out.filter(d => d.source === 'tiktok').length,
  };

  const { kvGet } = await import('../../integrations/app-store.js');
  const [wa, tt] = await Promise.all(['wa:sweep:at', 'tt:scan:at'].map(k => kvGet(k).catch(() => null)));
  res.json({ demandes: out, counts, seen: { wa, tt } });
});

/** 18/12 : l'associé ne peut lire / écrire que dans une discussion qu'il voit dans ses Demandes (les autres n'existent pas pour lui). */
async function chatHidden(ch: 'whatsapp' | 'tiktok', chat: string): Promise<boolean> {
  return inAssociateContext() && !(await listWaDemandes(ch)).some(d => d.chat === chat);
}
router.use(requireMobileAuth, async (req, res, next) => {
  const b = (req.body ?? {}) as { source?: string; id?: string };
  if (inAssociateContext() && req.method === 'POST' && (b.source === 'whatsapp' || b.source === 'tiktok') && !(await listWaDemandes(b.source)).some(d => d.id === b.id)) { res.status(404).json({ error: 'Demande introuvable' }); return; }
  next();
});
// 18/12 : répondre avec le WhatsApp de FIK depuis l'app (l'associé n'a pas ce numéro sur son téléphone)
router.post('/wa-draft', async (req, res) => {
  const chat = String(req.body?.chat ?? '');
  if (!chat || await chatHidden('whatsapp', chat)) { res.status(404).json({ error: 'Discussion introuvable' }); return; }
  try { res.json(await (await import('../../integrations/whatsapp-web.js')).waDraftFor(chat)); }
  catch (e) { res.status(500).json({ error: (e as Error).message }); }
});
router.post('/wa-reply', async (req, res) => {
  const chat = String(req.body?.chat ?? ''), text = String(req.body?.text ?? '').trim().slice(0, 2000);
  if (!chat || !text) { res.status(400).json({ error: 'Écris ta réponse' }); return; }
  if (await chatHidden('whatsapp', chat)) { res.status(404).json({ error: 'Discussion introuvable' }); return; }
  const { associateSendBlocked, logTeamAction } = await import('../../integrations/team-fik.js');
  const no = inAssociateContext() ? associateSendBlocked('whatsapp_web', { chat, text }) : null;
  if (no) { res.status(403).json({ error: no }); return; }
  const r = await (await import('../../integrations/whatsapp-web.js')).sendWaText(chat, text);
  if (!r.ok) { res.status(502).json({ error: `Pas envoyé : ${r.error ?? 'WhatsApp ne répond pas'}` }); return; }
  void logTeamAction(inAssociateContext() ? 'karim' : 'kouider', 'whatsapp_web', { chat, text }, 'envoyé').catch(() => {});
  res.json({ ok: true });
});

// 26/11 : répondre à un message privé TikTok depuis l'app (brouillon lu dans la vraie discussion, puis envoi par le PC cloud)
router.post('/tt-draft', requireMobileAuth, async (req, res) => {
  const chat = String(req.body?.chat ?? ''); const text = String(req.body?.text ?? '');
  if (!chat) { res.status(400).json({ error: 'chat requis' }); return; }
  if (await chatHidden('tiktok', chat)) { res.status(404).json({ error: 'Discussion introuvable' }); return; }
  try {
    const { draftFor } = await import('../../integrations/tiktok-web.js');
    res.json(await draftFor(chat, text.split('\n').pop() || text));
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});
router.post('/tt-reply', requireMobileAuth, async (req, res) => {
  const chat = String(req.body?.chat ?? ''); const text = String(req.body?.text ?? '').trim();
  if (!chat || !text) { res.status(400).json({ error: 'chat + texte requis' }); return; }
  if (await chatHidden('tiktok', chat)) { res.status(404).json({ error: 'Discussion introuvable' }); return; }
  const { sendTtReply } = await import('../../integrations/tiktok-web.js');
  const r = await sendTtReply(chat, text);
  if (!r.ok) { res.status(502).json({ error: r.error || 'pas envoyé' }); return; }
  res.json({ ok: true });
});

// POST /api/demandes/update — change le statut d'une demande DEPUIS l'app.
// Proxy serveur→serveur vers les APIs du site (déclenche email/WhatsApp auto) — pas de CORS.
const SITE = process.env['FIK_SITE_URL'] || 'https://fikconciergerie.com';

router.post('/update', requireMobileAuth, async (req, res) => {
  const { source, id, status, patch } = (req.body ?? {}) as { source?: string; id?: string; status?: string; patch?: Record<string, unknown> };
  if (!source || !id || (!status && !patch)) { res.status(400).json({ error: 'source + id + status (ou patch) requis' }); return; }

  // Modification des infos d'une importation (véhicule, budget, pays, notes) — le site filtre les champs.
  if (patch && source === 'import') {
    try {
      const r = await fetch(`${SITE}/api/update-import-order`, {
        method: 'POST', headers: siteHeaders(),
        body: JSON.stringify({ id, patch: status ? { ...patch, status } : patch }),
      });
      if (!r.ok) throw new Error(`site update-import-order ${r.status}`);
      if (status) await (await import('../../integrations/importation.js')).noteStage(id, status);
      res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: (e as Error).message }); }
    return;
  }
  if (!status) { res.status(400).json({ error: 'status requis' }); return; }

  if (source === 'whatsapp') {
    res.json({ ok: await updateWaDemande(id, status) }); return;
  }
  if (source === 'tiktok') {
    res.json({ ok: await updateWaDemande(id, status, 'tiktok') }); return;
  }

  try {
    if (source === 'booking') {
      await (await import('../../integrations/booking-status.js')).setBookingStatus(id, status);
    } else if (source === 'dossier') {
      const r = await fetch(`${SITE}/api/update-dossier`, {
        method: 'POST', headers: siteHeaders(),
        body: JSON.stringify({ id, patch: { status } }),
      });
      if (!r.ok) throw new Error(`site update-dossier ${r.status}`);
    } else if (source === 'import') {
      const r = await fetch(`${SITE}/api/update-import-order`, {
        method: 'POST', headers: siteHeaders(),
        body: JSON.stringify({ id, patch: { status } }),
      });
      if (!r.ok) throw new Error(`site update-import-order ${r.status}`);
      await (await import('../../integrations/importation.js')).noteStage(id, status);
    } else if (source === 'lead') {
      const { error } = await supabase.from('client_leads').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) throw new Error(error.message);
    } else {
      res.status(400).json({ error: 'source inconnue' }); return;
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// POST /api/demandes/delete — supprimer une demande (lead/dossier/import/réservation) DEPUIS l'app.
router.post('/delete', requireMobileAuth, async (req, res) => {
  const { source, id } = (req.body ?? {}) as { source?: string; id?: string };
  if (source === 'whatsapp' && id) { res.json({ ok: await deleteWaDemande(id) }); return; }
  if (source === 'tiktok' && id) { res.json({ ok: await deleteWaDemande(id, 'tiktok') }); return; }
  const TABLE: Record<string, string> = { lead: 'client_leads', dossier: 'dossiers', import: 'import_orders', booking: 'bookings' };
  const table = source ? TABLE[source] : undefined;
  if (!table || !id) { res.status(400).json({ error: 'source valide + id requis' }); return; }
  try {
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) throw new Error(error.message);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// POST /api/demandes/create — crée un dossier (achat/immo/pack) ou un import DEPUIS l'app.
// Proxy vers les APIs du site (génère le ref, notifie Telegram). Retourne ref + id.
router.post('/create', requireMobileAuth, async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const type = b['type'] as string | undefined; // 'dossier' | 'import'
  if (!b['client_name'] && !b['client_phone']) { res.status(400).json({ error: 'nom ou téléphone requis' }); return; }

  try {
    if (type === 'import') {
      const r = await fetch(`${SITE}/api/create-import-order`, {
        method: 'POST', headers: siteHeaders(), body: JSON.stringify(b),
      });
      const j = (await r.json()) as { ref?: string; id?: string; error?: string };
      if (!r.ok) throw new Error(j.error || `site create-import-order ${r.status}`);
      res.json({ ok: true, source: 'import', ref: j.ref, id: j.id });
    } else if (type === 'dossier') {
      const r = await fetch(`${SITE}/api/create-dossier`, {
        method: 'POST', headers: siteHeaders(), body: JSON.stringify(b),
      });
      const j = (await r.json()) as { ref?: string; id?: string; error?: string };
      if (!r.ok) throw new Error(j.error || `site create-dossier ${r.status}`);
      res.json({ ok: true, source: 'dossier', ref: j.ref, id: j.id });
    } else {
      res.status(400).json({ error: 'type doit être dossier ou import' });
    }
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// POST /api/demandes/photos — ajoute une photo à un dossier/import DEPUIS l'app.
// 1) upload via le site (bucket) → url  2) append à photos[] existant  3) patch via le site.
const PHOTO_TARGET: Record<string, { table: string; update: string }> = {
  import:  { table: 'import_orders', update: '/api/update-import-order' },
  dossier: { table: 'dossiers',      update: '/api/update-dossier' },
};

router.post('/photos', requireMobileAuth, async (req, res) => {
  const { source, id, base64, fileName, mimeType } = (req.body ?? {}) as
    { source?: string; id?: string; base64?: string; fileName?: string; mimeType?: string };
  const target = source ? PHOTO_TARGET[source] : undefined;
  if (!target || !id || !base64) { res.status(400).json({ error: 'source(import|dossier) + id + base64 requis' }); return; }

  try {
    // 1) upload → url publique
    const up = await fetch(`${SITE}/api/upload-car-image`, {
      method: 'POST', headers: siteHeaders(),
      body: JSON.stringify({ base64, fileName: fileName || `app-${Date.now()}.jpg`, mimeType: mimeType || 'image/jpeg' }),
    });
    if (!up.ok) throw new Error(`upload ${up.status}`);
    const { url } = (await up.json()) as { url?: string };
    if (!url) throw new Error('upload sans url');

    // 2) photos existantes (lecture directe, même base Supabase)
    const { data: row } = await supabase.from(target.table).select('photos').eq('id', id).single();
    const existing: string[] = Array.isArray((row as { photos?: unknown })?.photos) ? (row as { photos: string[] }).photos : [];
    const photos = [...existing, url];

    // 3) patch via le site (write path unique)
    const r = await fetch(`${SITE}${target.update}`, {
      method: 'POST', headers: siteHeaders(),
      body: JSON.stringify({ id, patch: { photos } }),
    });
    if (!r.ok) throw new Error(`site ${target.update} ${r.status}`);

    res.json({ ok: true, url, count: photos.length });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

export default router;
