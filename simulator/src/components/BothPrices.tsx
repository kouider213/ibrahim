// 27/12 : option « afficher aussi en euros / en dinars » d'une annonce. Le site calcule l'autre prix au taux du square ; ici on montre ce que verra le client.
import { useEffect, useRef, useState } from 'react';
import { T, Toggle } from './ui/Kit.tsx';
import { apiFetch } from '../services/api.ts';
import { readNum } from '../services/photoFile.ts';

interface Both { rate: number | null; at: string | null; ids: string[] }
const step = (v: number, l: Array<[number, number]>) => (l.find(([m]) => v < m) ?? l[l.length - 1]!)[1];
/** Même arrondi que le site. */
export function convertPrice(a: number | null | undefined, from: string, rate: number): string {
  if (!a || !(a > 0)) return '';
  const eur = from === 'EUR', v = eur ? a * rate : a / rate;
  const s = eur ? step(v, [[2000, 10], [20_000, 100], [200_000, 500], [2_000_000, 5000], [Infinity, 10_000]]) : step(v, [[10, 0.1], [200, 1], [2000, 5], [10_000, 10], [100_000, 50], [Infinity, 100]]);
  return `${(Math.round(Math.round(v / s) * s * 10) / 10).toLocaleString('fr-FR')} ${eur ? 'DA' : '€'}`;
}
/** open = fiche ouverte ; id = annonce modifiée (null = nouvelle, option éteinte). save() n'écrit que s'il a touché l'option. */
export function useBoth(open: boolean, id: string | null | undefined, enabled: boolean) {
  const [d, setD] = useState<Both | null>(null), [on, setOn] = useState(false), touched = useRef(false);
  useEffect(() => {
    if (!open || !enabled) return;
    let live = true; touched.current = false; setOn(false); setD(null);
    apiFetch<Both>('/api/immo/both').then(r => { if (!live) return; setD(r); if (!touched.current) setOn(!!id && r.ids.includes(id)); }).catch(() => {});
    return () => { live = false; };
  }, [open, id, enabled]);
  return {
    on, rate: d?.rate ?? null, ready: !!d, enabled,
    toggle: () => { touched.current = true; setOn(x => !x); },
    /** '' = bon ; sinon la phrase à montrer. */
    save: async (newId: string): Promise<string> => {
      if (!enabled || !touched.current) return '';
      try { await apiFetch('/api/immo/both', { method: 'POST', body: JSON.stringify({ id: newId, on }) }); touched.current = false; return ''; } catch { return 'mais pas l\'option « deux prix » : rouvre la fiche et réessaie'; }
    },
  };
}
export function BothPrices({ both, price, currency, per = '' }: { both: ReturnType<typeof useBoth>; price: string; currency: string; per?: string }) {
  if (!both.enabled) return null;
  const other = both.rate ? convertPrice(readNum(price), currency, both.rate) : '';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', marginBottom: 14, borderRadius: 14, background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14.5, fontWeight: 600, color: T.text }}>Afficher aussi en {currency === 'EUR' ? 'dinars' : 'euros'}</div>
        <div style={{ fontSize: 13, color: T.muted, marginTop: 3, lineHeight: 1.45 }}>{both.rate ? `${other ? `≈ ${other}${per} · ` : ''}square : 1 € = ${String(both.rate).replace('.', ',')} DA` : both.ready ? 'Pas de taux sûr aujourd\'hui : le site montrera le 2e prix dès son retour.' : 'Au taux du square, calculé tout seul.'}</div>
      </div>
      <Toggle on={both.on} onChange={both.toggle} label="Afficher les deux prix" colorOff="var(--dz-line-strong)" />
    </div>
  );
}
