// 16/11 : protéines en 1 geste (Kouider à 0/154 g en sèche) — aliments prêts + « refaire » un repas récent, sans IA ni photo.
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { get, postJson, errText, vibrate, type FoodBudget } from './api.ts';
import { F, card } from './ui.tsx';

type Preset = { id: string; label: string; p: number; kcal: number; supp?: boolean; dose?: number; taken?: boolean };
type Recent = { date: string; id: string; title: string; kcal: number; p: number };

export default function QuickProtein({ b, onBudget, toast }: { b: FoodBudget; onBudget: (b: FoodBudget) => void; toast: (t: string) => void }) {
  const [d, setD] = useState<{ presets: Preset[]; recent: Recent[] } | null>(null);
  const [busy, setBusy] = useState('');
  const load = () => get<{ presets: Preset[]; recent: Recent[] }>('/api/forme/food/quick').then(setD).catch(() => {});
  useEffect(() => { void load(); }, []);
  if (!d) return null;
  const left = Math.max(0, b.proteinGoal - b.eaten.p);
  const add = async (key: string, body: unknown, label: string) => {
    if (busy) return;
    setBusy(key); vibrate(15);
    try {
      const r = await postJson<{ budget: FoodBudget }>('/api/forme/food/quick', body);
      onBudget(r.budget); vibrate(50);
      const still = Math.max(0, r.budget.proteinGoal - r.budget.eaten.p);
      toast(`✅ ${label} noté · ${still > 0 ? `encore ${still} g de protéines` : 'protéines du jour atteintes'}`);
      void load();
    } catch (e) { toast(errText(e)); } finally { setBusy(''); }
  };
  // 23/11 : complément (créatine) = coché « pris aujourd'hui », pas un repas
  const supp = async (p: Preset) => {
    if (busy) return;
    setBusy(p.id); vibrate(15);
    try {
      await postJson('/api/forme/food/supp', { slot: p.id, on: !p.taken }); vibrate(50);
      toast(p.taken ? `${p.label} décochée` : `✅ ${p.label} prise aujourd'hui`);
      await load();
    } catch (e) { toast(errText(e)); } finally { setBusy(''); }
  };
  const chip = (key: string, top: string, sub: string, onClick: () => void, strong = false) => (
    <motion.button key={key} whileTap={{ scale: 0.95 }} onClick={onClick} disabled={!!busy}
      style={{ border: `1px solid ${strong ? 'color-mix(in srgb, #7fb2ff 45%, transparent)' : F.line}`, background: strong ? 'color-mix(in srgb, #7fb2ff 12%, var(--f-card))' : 'var(--f-card)', color: F.ink, borderRadius: 14, padding: '9px 11px', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer', opacity: busy && busy !== key ? 0.5 : 1, minWidth: 0 }}>
      <div style={{ fontSize: 13.5, fontWeight: 650, lineHeight: 1.25, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', wordBreak: 'break-word' }}>{busy === key ? '…' : top}</div>
      <div style={{ fontSize: 11.5, color: F.muted, marginTop: 1 }}>{sub}</div>
    </motion.button>
  );
  return (
    <div style={{ ...card, marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 15.5 }}>Protéines en 1 geste</div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: left > 0 ? '#7fb2ff' : F.green }}>{left > 0 ? `il manque ${left} g` : 'objectif atteint'}</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 7 }}>
        {d.presets.map(p => p.supp
          ? chip(p.id, `${p.taken ? '✓ ' : ''}${p.label}`, p.taken ? 'prise aujourd\'hui' : `${p.dose} g · à prendre`, () => void supp(p), !!p.taken)
          : chip(p.id, p.label, `+${String(p.p).replace('.', ',')} g · ${p.kcal} kcal`, () => void add(p.id, { preset: p.id }, p.label), p.p >= 20))}
      </div>
      {d.recent.length > 0 && <>
        <div style={{ fontSize: 12, color: F.muted, fontWeight: 600, margin: '12px 2px 7px' }}>REFAIRE UN REPAS RÉCENT</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 7 }}>
          {d.recent.slice(0, 4).map(r => chip(r.id, r.title, `${r.p} g P · ${r.kcal} kcal`, () => void add(r.id, { from: { date: r.date, id: r.id } }, r.title)))}
        </div>
      </>}
    </div>
  );
}

/** 17/12 : 1 dose de whey en un seul geste, sur la page Aujourd'hui (75 g de protéines notés par jour pour 150 visés). */
export function WheyButton({ toast }: { toast: (t: string) => void }) {
  const [p, setP] = useState<Preset | null>(null);
  const [b, setB] = useState<FoodBudget | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    get<{ presets: Preset[] }>('/api/forme/food/quick').then(d => setP(d.presets.find(x => x.id === 'my:whey') ?? d.presets.find(x => x.id === 'shake') ?? null)).catch(() => {});
    get<{ budget: FoodBudget }>('/api/forme/food').then(d => setB(d.budget)).catch(() => {});
  }, []);
  if (!p || !b) return null;
  const pct = Math.min(100, Math.round(b.eaten.p / Math.max(1, b.proteinGoal) * 100));
  const add = async () => {
    if (busy) return;
    setBusy(true); vibrate(15);
    try { const r = await postJson<{ budget: FoodBudget }>('/api/forme/food/quick', { preset: p.id }); setB(r.budget); vibrate(50); toast(`✅ 1 dose notée : +${String(p.p).replace('.', ',')} g de protéines`); }
    catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  return (
    <div style={{ ...card, marginTop: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: F.muted, fontWeight: 600 }}>Protéines du jour</div>
        <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>{b.eaten.p} <span style={{ fontSize: 13, color: F.muted, fontWeight: 600 }}>/ {b.proteinGoal} g</span></div>
        <div style={{ height: 5, borderRadius: 3, background: F.bg2, marginTop: 7, overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', borderRadius: 3, background: pct >= 100 ? F.green : '#7fb2ff' }} /></div>
      </div>
      <motion.button whileTap={{ scale: 0.95 }} onClick={() => void add()} disabled={busy}
        style={{ border: 'none', borderRadius: 14, padding: '12px 14px', background: F.accent, color: '#fff', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, lineHeight: 1.25, cursor: 'pointer', whiteSpace: 'nowrap' }}>{busy ? '…' : '+ 1 dose de whey'}</motion.button>
    </div>
  );
}
