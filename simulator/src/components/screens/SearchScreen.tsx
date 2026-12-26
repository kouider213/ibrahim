import { useState, useEffect, useRef } from 'react';
import { business } from '../../services/api.ts';
import { openClient } from '../ClientSheet.tsx';
import { T, Screen, PageHeader, Row, Avatar, Badge, Empty, inputStyle } from '../ui/Kit.tsx';

const TYPE_COL: Record<string, string> = {
  'Véhicule': '#0a9a5e', 'Client/Résa': '#2f5bff', 'Bien': '#2f5bff', 'Dossier': '#2f5bff', 'Import': '#2f5bff', 'Lead': '#b86e00',
};
const TYPE_ICON: Record<string, string> = {
  'Véhicule': '🚗', 'Client/Résa': '👤', 'Bien': '🏠', 'Dossier': '📁', 'Import': '🚢', 'Lead': '📥',
};
type R = { type: string; label: string; sub?: string; ref?: string; phone?: string };
const K = 'dz:search:last';
const flat = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const TYPE_PAGE: Record<string, string> = {
  'Véhicule': 'fleet', 'Client/Résa': 'clients', 'Bien': 'immo',
  'Dossier': 'leads', 'Import': 'leads', 'Lead': 'leads',
};

export default function SearchScreen({ onOpen, pages = [] }: { onOpen?: (p: string) => void; pages?: Array<{ id: string; name: string; hint: string }> }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<R[]>([]);
  const [loading, setLoading] = useState(false);
  const [bad, setBad] = useState(false);
  const [last, setLast] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(K) ?? '[]') as string[]; } catch { return []; } });
  const keep = () => { const s = q.trim(); if (s.length < 2) return; const l = [s, ...last.filter(x => flat(x) !== flat(s))].slice(0, 6); setLast(l); try { localStorage.setItem(K, JSON.stringify(l)); } catch { /* */ } };
  const found = q.trim().length < 2 ? [] : pages.filter(p => flat(`${p.name} ${p.hint}`).includes(flat(q.trim()))).slice(0, 4);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) { seq.current++; setResults([]); setLoading(false); setBad(false); return; }
    timer.current = setTimeout(async () => {
      setLoading(true); setBad(false);
      const mine = ++seq.current;   // une réponse lente d'un ancien mot n'écrase plus la bonne
      try {
        const r = await business.globalSearch(q.trim());
        if (mine !== seq.current) return;
        const seen = new Set<string>();   // un client avec 3 locations = une seule ligne
        setResults((r.results ?? []).filter(x => { const k = x.type === 'Client/Résa' ? `${flat(x.label)}|${(x.phone ?? '').replace(/\D/g, '').slice(-9)}` : `${x.type}|${x.label}|${x.ref ?? ''}|${x.sub ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true; }));
      } catch { if (mine === seq.current) { setResults([]); setBad(true); } }
      finally { if (mine === seq.current) setLoading(false); }
    }, 350);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [q]);

  return (
    <Screen header={<>
      <PageHeader eyebrow="Recherche" title="Tout chercher" subtitle="Clients, réservations, voitures, biens, pages" />
      <div style={{ padding: '0 16px 8px', position: 'relative' }}>
        <span style={{ position: 'absolute', left: 30, top: 14, fontSize: 16, opacity: 0.7 }}>🔍</span>
        <input aria-label="Nom, voiture, référence…" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Nom, voiture, référence…" style={{ ...inputStyle, paddingLeft: 42 }} />
      </div>
    </>}>
      {found.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
        <div style={{ fontSize: 13, color: T.muted, margin: 2 }}>Pages</div>
        {found.map(p => <Row key={p.id} onClick={() => { keep(); onOpen?.(p.id); }} left={<Avatar icon="↗" color="#8b5cf6" />} title={p.name} sub={p.hint} right={<span style={{ color: T.muted, fontSize: 20 }}>›</span>} />)}
      </div>}
      {q.trim().length < 2 && last.length > 0 && <div style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: T.muted }}><span>Dernières recherches</span><button onClick={() => { setLast([]); try { localStorage.removeItem(K); } catch { /* */ } }} style={{ background: 'none', border: 'none', color: T.muted, fontSize: 13, minHeight: 40, cursor: 'pointer', fontFamily: 'inherit' }}>Effacer</button></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{last.map(x => <button key={x} onClick={() => setQ(x)} style={{ minHeight: 40, padding: '0 14px', borderRadius: 20, border: '1px solid var(--dz-card-line)', background: 'var(--dz-card)', color: 'var(--dz-text)', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>{x}</button>)}</div>
      </div>}
      {bad ? <Empty icon="📡" title="Recherche impossible" text="Le serveur n'a pas répondu. Vérifie ta connexion puis retape une lettre." />
        : loading ? <div style={{ textAlign: 'center', padding: 24, color: T.muted, fontSize: 15 }}>Recherche…</div>
        : q.trim().length < 2 ? <Empty icon="🔎" title="Que cherches-tu ?" text="Tape au moins 2 lettres : un nom de client, une voiture, une référence de dossier ou d'import, un bien…" />
        : results.length === 0 ? found.length > 0 ? null : <Empty icon="🤷" title="Aucun résultat" text={`Rien ne correspond à « ${q.trim()} ».`} />
        : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, color: T.muted, margin: '2px 2px 2px' }}>{results.length} résultat{results.length > 1 ? 's' : ''}</div>
            {results.map((r, i) => {
              const col = TYPE_COL[r.type] ?? T.muted;
              const dest = TYPE_PAGE[r.type];
              const client = r.type === 'Client/Résa';
              return (
                <Row key={i} onClick={client ? () => { keep(); openClient({ name: r.label, phone: r.phone }); } : dest ? () => { keep(); onOpen?.(dest); } : undefined}
                  left={<Avatar icon={TYPE_ICON[r.type] ?? '•'} color={col} />}
                  title={r.label}
                  sub={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}><Badge color={col}>{client ? 'Client' : r.type}</Badge>{(r.ref || r.sub) && <span>{r.ref ? `${r.ref} · ` : ''}{r.sub}</span>}</span>}
                  right={dest ? <span style={{ color: T.muted, fontSize: 20 }}>›</span> : undefined} />
              );
            })}
          </div>
        )}
    </Screen>
  );
}
