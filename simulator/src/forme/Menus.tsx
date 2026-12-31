import { useEffect, useState } from 'react';
import { get, postJson, errText, vibrate } from './api.ts';
import { F, card, darkCard, btn, ghostBtn, input, Sheet, Spinner, Retry, Seg, Bar } from './ui.tsx';
import { askOk } from '../components/ui/Dialog.tsx';

// 31/12 : MENUS DE LA SEMAINE + LISTE DE COURSES. Tout est calculé par le serveur (forme-menu.ts), aucune estimation inventée ici.
type Meal = { slot: string; label: string; id: string; title: string; min: number; x: number; eaten: boolean; love: boolean; kcal: number; p: number; c: number; f: number; how: string[]; people: number; ingredients: Array<{ name: string; g: number }> };
type Day = { date: string; light: boolean; ramadan: boolean; meals: Meal[]; kcal: number; p: number };
type Line = { key: string; name: string; qty: string; rayon: string; stock?: boolean; done: boolean; hand?: boolean };
type View = { start: string; target: { kcal: number; p: number }; people: number; refused: Array<{ id: string; title: string }>; days: Day[]; list: Line[] };

const dayName = (d: string, i: number) => i === 0 ? 'Aujourd’hui' : i === 1 ? 'Demain' : new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', timeZone: 'UTC' }).replace(/^./, c => c.toUpperCase());
const num = (d: string) => Number(d.slice(8));

export default function Menus({ toast, onEaten }: { toast: (t: string) => void; onEaten: () => void }) {
  const [v, setV] = useState<View | null>(null), [err, setErr] = useState('');
  const [tab, setTab] = useState<'menu' | 'courses'>('menu'), [i, setI] = useState(0);
  const [open, setOpen] = useState<Meal | null>(null), [busy, setBusy] = useState(''), [name, setName] = useState('');
  const load = () => { setErr(''); get<View>('/api/forme/menu').then(setV).catch(e => setErr(errText(e))); };
  useEffect(load, []);
  const act = async (b: Record<string, unknown>, silent = false): Promise<boolean> => {
    if (busy) return false;
    setBusy(String(b.op));
    try { const r = await postJson<{ message: string; view: View }>('/api/forme/menu', b); setV(r.view); if (!silent) toast(r.message); vibrate(15); return true; }
    catch (e) { toast(errText(e)); return false; } finally { setBusy(''); }
  };
  // Coché tout de suite à l'écran (au magasin le réseau est lent), puis enregistré ; remis comme avant si ça échoue
  const tick = async (l: Line) => {
    const set = (done: boolean) => setV(o => o && ({ ...o, list: o.list.map(x => x.key === l.key ? { ...x, done } : x) }));
    set(!l.done); vibrate(12);
    try { await postJson('/api/forme/menu', { op: 'check', key: l.key, on: !l.done }); } catch (e) { set(l.done); toast(errText(e)); }
  };
  if (err && !v) return <Retry onRetry={load} text={err} />;
  if (!v) return <div style={{ display: 'grid', placeItems: 'center', padding: 50 }}><Spinner /></div>;
  const day = v.days[Math.min(i, v.days.length - 1)];
  const left = v.list.filter(x => !x.done), rays = [...new Set(v.list.map(x => x.rayon))];
  const share = async () => {
    const t = `Liste de courses\n${rays.map(r => { const l = left.filter(x => x.rayon === r); return l.length ? `\n${r}\n${l.map(x => `• ${x.name}${x.qty ? ` : ${x.qty}` : ''}`).join('\n')}` : ''; }).join('')}`;
    try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); toast('Liste copiée'); } } catch { /* partage fermé */ }
  };
  return (
    <div>
      <Seg value={tab} onChange={setTab} sticky={false} items={[['menu', 'Mon menu'], ['courses', left.length ? `Courses · ${left.length}` : 'Courses']]} />
      <div style={{ height: 12 }} />
      {tab === 'menu' && day && <>
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 10, scrollbarWidth: 'none' }}>
          {v.days.map((d, n) => (
            <button key={d.date} onClick={() => setI(n)} aria-pressed={d === day} style={{ flex: '0 0 auto', minWidth: 58, minHeight: 58, borderRadius: 16, border: `1px solid ${d === day ? F.accent : F.line}`, background: d === day ? F.accent : 'var(--f-card)', color: d === day ? '#fff' : F.ink, fontFamily: F.sans, cursor: 'pointer', padding: '6px 10px' }}>
              <div style={{ fontSize: 12, opacity: 0.85 }}>{n < 2 ? dayName(d.date, n) : dayName(d.date, n).slice(0, 3)}</div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{num(d.date)}</div>
            </button>))}
        </div>
        <div style={{ ...darkCard, marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <div><div style={{ fontSize: 22, fontWeight: 700 }}>{day.kcal} kcal</div><div style={{ fontSize: 13, opacity: 0.75 }}>objectif {v.target.kcal}</div></div>
            <div style={{ textAlign: 'right' }}><div style={{ fontSize: 22, fontWeight: 700 }}>{day.p} g</div><div style={{ fontSize: 13, opacity: 0.75 }}>protéines sur {v.target.p}</div></div>
          </div>
          <div style={{ marginTop: 10 }}><Bar value={day.p} max={v.target.p} /></div>
          {day.p < v.target.p - 10 && <div style={{ fontSize: 13, marginTop: 8, opacity: 0.85 }}>Il manque environ {v.target.p - day.p} g : ta whey complète.</div>}
          {day.light && <div style={{ fontSize: 13, marginTop: 8, opacity: 0.85 }}>Journée légère : petites parts, plats doux. Mange lentement et bois bien.</div>}
          {day.ramadan && <div style={{ fontSize: 13, marginTop: 8, opacity: 0.85 }}>🌙 Ramadan : ftour, collation puis souhour.</div>}
        </div>
        {day.meals.map(m => (
          <button key={m.slot} onClick={() => setOpen(m)} style={{ ...card, width: '100%', textAlign: 'left', display: 'flex', gap: 12, alignItems: 'center', marginBottom: 10, cursor: 'pointer', fontFamily: F.sans, color: F.ink }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, color: F.muted, fontWeight: 600 }}>{m.label}{m.love ? ' · ❤️' : ''}{m.eaten ? ' · ✅ mangé' : ''}</div>
              <div style={{ fontSize: 16.5, fontWeight: 650, margin: '2px 0 4px', lineHeight: 1.25 }}>{m.title}</div>
              <div style={{ fontSize: 13, color: F.muted }}>{m.kcal} kcal · {m.p} g protéines · {m.min} min</div>
            </div>
            <span style={{ color: F.muted, fontSize: 20 }}>›</span>
          </button>))}
        <button disabled={!!busy} onClick={async () => { if (await askOk('Refaire tout le menu ? Les cases cochées de la liste repartent à zéro.')) { setI(0); void act({ op: 'new' }); } }} style={{ ...ghostBtn, width: '100%', minHeight: 46 }}>{busy === 'new' ? 'Je prépare…' : 'Refaire tout le menu'}</button>
        {v.refused.length > 0 && <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 13, color: F.muted, marginBottom: 6 }}>Plats que tu ne veux plus (touche pour en remettre un)</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{v.refused.map(r => <button key={r.id} onClick={() => void act({ op: 'unrefuse', id: r.id })} style={{ ...ghostBtn, minHeight: 40, fontSize: 13 }}>{r.title}</button>)}</div>
        </div>}
      </>}
      {tab === 'courses' && <>
        <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1 }}><div style={{ fontWeight: 650 }}>Repas du soir pour {v.people}</div><div style={{ fontSize: 13, color: F.muted }}>Matin, midi et collation pour toi seul</div></div>
          <button aria-label="Une personne de moins" disabled={!!busy || v.people <= 1} onClick={() => void act({ op: 'people', people: v.people - 1 }, true)} style={{ ...ghostBtn, width: 44, height: 44, padding: 0, fontSize: 20 }}>−</button>
          <button aria-label="Une personne de plus" disabled={!!busy || v.people >= 12} onClick={() => void act({ op: 'people', people: v.people + 1 }, true)} style={{ ...ghostBtn, width: 44, height: 44, padding: 0, fontSize: 20 }}>+</button>
        </div>
        {rays.map(r => (
          <div key={r} style={{ ...card, marginBottom: 12, padding: '12px 16px' }}>
            <div style={{ fontSize: 13, fontWeight: 650, color: F.muted, marginBottom: 4 }}>{r}</div>
            {v.list.filter(x => x.rayon === r).map(l => (
              <button key={l.key} role="checkbox" aria-checked={l.done} onClick={() => void tick(l)} style={{ display: 'flex', width: '100%', minHeight: 46, alignItems: 'center', gap: 12, border: 'none', background: 'none', color: F.ink, fontFamily: F.sans, textAlign: 'left', padding: '6px 0', cursor: 'pointer', opacity: l.done ? 0.5 : 1 }}>
                <span style={{ width: 24, height: 24, flex: '0 0 24px', borderRadius: 8, border: `2px solid ${l.done ? F.accent : F.line}`, background: l.done ? F.accent : 'transparent', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 14 }}>{l.done ? '✓' : ''}</span>
                <span style={{ flex: 1, fontSize: 15.5, textDecoration: l.done ? 'line-through' : 'none' }}>{l.name}{l.stock && !l.done && <span style={{ display: 'block', fontSize: 12.5, color: F.muted }}>si tu n’en as plus</span>}</span>
                <span style={{ fontWeight: 650, fontSize: 14.5, whiteSpace: 'nowrap' }}>{l.qty}</span>
              </button>))}
          </div>))}
        <form onSubmit={e => { e.preventDefault(); if (name.trim()) void act({ op: 'add', name: name.trim() }).then(ok => { if (ok) setName(''); }); }} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Ajouter un produit" aria-label="Ajouter un produit" maxLength={60} style={{ ...input, flex: 1, fontSize: 16 }} />
          <button type="submit" disabled={!name.trim() || !!busy} style={{ ...btn, padding: '0 18px', opacity: name.trim() ? 1 : 0.5 }}>Ajouter</button>
        </form>
        <button onClick={() => void share()} disabled={!left.length} style={{ ...btn, width: '100%' }}>{left.length ? 'Envoyer la liste' : 'Tout est coché'}</button>
      </>}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ''}>
        {open && day && <div>
          <div style={{ fontSize: 14, color: F.muted, marginBottom: 12 }}>{open.kcal} kcal · {open.p} g protéines · {open.c} g glucides · {open.f} g lipides · {open.min} min</div>
          <div style={{ fontWeight: 650, marginBottom: 6 }}>Dans ton assiette</div>
          {open.ingredients.map(x => <div key={x.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 0', borderBottom: `1px solid ${F.line}`, fontSize: 15 }}><span>{x.name}</span><b style={{ whiteSpace: 'nowrap' }}>{x.g} g</b></div>)}
          {open.people > 1 && <div style={{ fontSize: 13, color: F.muted, marginTop: 8 }}>La liste de courses compte le plat pour {open.people} personnes.</div>}
          <div style={{ fontWeight: 650, margin: '16px 0 6px' }}>Préparation</div>
          <ol style={{ listStyle: 'decimal', margin: 0, paddingLeft: 20, lineHeight: 1.55, fontSize: 15 }}>{open.how.map(h => <li key={h}>{h}</li>)}</ol>
          <div style={{ display: 'grid', gap: 8, marginTop: 18 }}>
            {day.date === v.days[0]?.date && <button disabled={open.eaten || !!busy} onClick={() => void act({ op: 'eaten', date: day.date, slot: open.slot }).then(ok => { if (ok) { setOpen(null); onEaten(); } })} style={{ ...btn, opacity: open.eaten ? 0.5 : 1 }}>{open.eaten ? 'Déjà compté' : 'Mangé, compte-le'}</button>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button disabled={!!busy} onClick={() => void act({ op: 'swap', date: day.date, slot: open.slot }).then(ok => ok && setOpen(null))} style={{ ...ghostBtn, flex: 1, minHeight: 46 }}>Autre plat</button>
              <button disabled={!!busy} onClick={() => void act({ op: 'love', date: day.date, slot: open.slot }).then(ok => ok && setOpen(null))} style={{ ...ghostBtn, flex: 1, minHeight: 46 }}>{open.love ? '❤️ Retenu' : 'J’adore'}</button>
            </div>
            <button disabled={!!busy} onClick={() => void act({ op: 'refuse', date: day.date, slot: open.slot }).then(ok => ok && setOpen(null))} style={{ ...ghostBtn, minHeight: 46, color: F.muted }}>Je n’aime pas, ne plus proposer</button>
          </div>
        </div>}
      </Sheet>
    </div>
  );
}
