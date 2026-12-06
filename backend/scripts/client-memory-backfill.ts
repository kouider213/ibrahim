/**
 * 06/12 — Reprise de TOUT l'historique client dans la mémoire client (client-memory.ts) :
 * journal WhatsApp (45 j), demandes WhatsApp/TikTok, demandes du site, réservations, ancien cerveau client, passeports (+ visage sur le VPS).
 * npx tsx --env-file ../.env scripts/client-memory-backfill.ts [--facts]
 */
import { execFileSync } from 'node:child_process';
import { kvJson, kvPut } from '../src/integrations/ai-util.js';
import { supabase } from '../src/integrations/supabase.js';
import * as M from '../src/integrations/client-memory.js';

async function main() {
  let nMsg = 0, nLink = 0, nFace = 0;
  const conv = await kvJson<Array<{ chat: string; at: number; dir: 'in' | 'out'; text: string }>>('wa:convlog', []);
  const waChats = new Set(conv.map(m => m.chat.toLowerCase()));
  for (const m of conv) { await M.remember('wa', m.chat, m.dir, m.text, m.at); nMsg++; }
  for (const [key, ch] of [['wa:demandes', 'wa'], ['tt:demandes', 'tt']] as const) {
    const list = await kvJson<Array<{ chat: string; phone?: string; text: string; created_at: string; updated_at: string; via?: string }>>(key, []);
    for (const d of list) {
      if (ch === 'tt' && d.via === 'comment') continue;
      if (ch === 'wa' && waChats.has(d.chat.toLowerCase())) continue;   // déjà dans le journal, mot pour mot
      const lines = d.text.split('\n').filter(Boolean);
      const t0 = Date.parse(d.created_at) || Date.now(), t1 = Date.parse(d.updated_at) || t0;
      for (let i = 0; i < lines.length; i++) { await M.remember(ch, d.chat, 'in', lines[i]!, lines.length > 1 ? t0 + (t1 - t0) * i / (lines.length - 1) : t0); nMsg++; }
    }
  }
  const { data: leads } = await supabase.from('client_leads').select('client_name, client_phone, client_email, category, criteria, notes, created_at');
  for (const l of leads ?? []) {
    const r = l as Record<string, unknown>;
    const id = await M.linkIdentity({ name: String(r['client_name'] ?? ''), phone: r['client_phone'] ? String(r['client_phone']) : undefined, email: r['client_email'] ? String(r['client_email']) : undefined });
    const c = id ? await M.loadClient(id) : null;
    const txt = [r['category'], typeof r['criteria'] === 'object' ? JSON.stringify(r['criteria']) : r['criteria'], r['notes']].filter(Boolean).join(' — ');
    if (c && txt) { await M.remember('site', c.chats[0] || c.phones[0] || c.name, 'in', `Demande sur le site : ${txt}`, Date.parse(String(r['created_at'])) || Date.now()); nMsg++; }
    nLink++;
  }
  const { data: bks } = await supabase.from('bookings').select('client_name, client_phone');
  for (const b of bks ?? []) if (b.client_name) { await M.linkIdentity({ name: String(b.client_name), phone: b.client_phone ? String(b.client_phone) : undefined }); nLink++; }
  const { data: intel } = await supabase.from('client_intelligence').select('client_name, client_phone, notes, preferred_cars, avoided_cars, raw_notes_history');
  for (const r of (intel ?? []) as Array<Record<string, unknown>>) {
    const id = await M.linkIdentity({ name: String(r['client_name'] ?? ''), phone: r['client_phone'] ? String(r['client_phone']) : undefined }); if (!id) continue;
    const c = await M.loadClient(id); if (!c) continue;
    const notes = [r['notes'], ...(Array.isArray(r['raw_notes_history']) ? (r['raw_notes_history'] as unknown[]).map(x => typeof x === 'string' ? x : (x as { note?: string })?.note) : [])].filter(x => typeof x === 'string' && x.trim()) as string[];
    c.facts.notes = [...new Set([...(c.facts.notes ?? []), ...notes.map(n => n.slice(0, 200))])].slice(-15);
    const avoided = Array.isArray(r['avoided_cars']) ? (r['avoided_cars'] as string[]) : [];
    if (avoided.length) c.facts.refused = [...new Set([...(c.facts.refused ?? []), ...avoided.map(a => `ne veut pas : ${a}`)])];
    await kvPut(`cmem:${id}`, c); nLink++;
  }
  const { data: docs } = await supabase.from('client_documents').select('client_name, client_phone, type, file_url, extracted_data').order('created_at');
  for (const d of (docs ?? []) as Array<Record<string, unknown>>) {
    const x = (d['extracted_data'] ?? {}) as Record<string, unknown>;
    const name = String(d['client_name'] ?? '').trim(); if (!name || /^client\b/i.test(name)) continue;
    const isPp = /passport|passeport|identit/i.test(String(d['type']));
    const id = await M.linkIdentity({ name, phone: d['client_phone'] ? String(d['client_phone']) : undefined,
      passport: isPp ? { number: x['numéro_document'] ? String(x['numéro_document']) : x['numero_document'] ? String(x['numero_document']) : undefined, expiry: x['date_expiration'] ? String(x['date_expiration']) : undefined, birth: x['date_naissance'] ? String(x['date_naissance']) : undefined, nationality: x['nationalité'] ? String(x['nationalité']) : undefined } : undefined });
    const url = String(d['file_url'] ?? '');
    if (!id || !url.startsWith('http') || !/passport|passeport|identit|license|permis/i.test(String(d['type']))) continue;
    const c = await M.loadClient(id); if (!c) continue;
    if (c.face && !isPp) continue;   // passeport d'abord ; permis seulement s'il n'y a rien
    try {
      const n = Number(execFileSync('/root/dzaryx/cloudpc/.venv/bin/python', ['-I', '/root/dzaryx/tgcall/face_enroll_cli.py', id, c.name, url], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 90_000 }).trim().split('\n').pop());
      if (n) { c.face = { at: new Date().toISOString(), n }; await kvPut(`cmem:${id}`, c); nFace++; }
    } catch (e) { console.warn('visage', name, e instanceof Error ? e.message.slice(0, 80) : e); }
  }
  // index à jour (faces / noms)
  const idx = await kvJson<Array<{ id: string }>>('cmem:idx', []);
  for (const e of idx) { const c = await M.loadClient(e.id); if (c) Object.assign(e, { name: c.name, face: !!c.face }); }
  await kvPut('cmem:idx', idx);
  console.log(`messages ${nMsg}, identités ${nLink}, visages ${nFace}, fiches ${idx.length}`);
  if (process.argv.includes('--facts')) console.log(await M.jobClientMemory(Number(process.argv[process.argv.indexOf('--facts') + 1]) || 60));
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
