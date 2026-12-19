import { useEffect, useState } from 'react';
import { agencies, type AgenciesView } from '../../services/api.ts';
import { Pill } from './Pro.tsx';

// 19/12 : choisir une ville d'un toucher, avec le même nom partout (sinon la fiche ne se range pas dans la bonne ville).
// Rien ne s'affiche tant qu'il n'y a qu'Oran, ni pour un autre compte que Kouider.
let cache: { at: number; p: Promise<AgenciesView> } | null = null;
const view = () => { if (!cache || Date.now() - cache.at > 60_000) { const p = agencies.view(); cache = { at: Date.now(), p }; p.catch(() => { cache = null; }); } return cache.p; };
export interface Town { id: string; city: string; open: boolean }
export function useTowns(actor = 'kouider'): Town[] {
  const [l, setL] = useState<Town[]>([]);
  useEffect(() => { if (actor === 'kouider') view().then(v => setL(v.list.length ? [{ id: 'oran', city: 'Oran', open: true }, ...v.list.map(a => ({ id: a.id, city: a.city, open: a.open }))] : [])).catch(() => {}); }, [actor]);
  return l;
}
export function CityPicks({ value, onPick, actor }: { value: string; onPick: (city: string) => void; actor?: string }) {
  const towns = useTowns(actor), same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  if (!towns.length) return null;
  return <div style={{ display: 'flex', gap: 8, overflowX: 'auto', padding: '8px 0 4px' }}>{towns.map(t => <Pill key={t.id} on={same(value, t.city)} onClick={() => onPick(t.city)}>{t.city}</Pill>)}</div>;
}
