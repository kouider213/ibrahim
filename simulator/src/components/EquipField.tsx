// 29/12 (Kouider : « rajoute 100 options ») : options d'une voiture ou d'un logement. Cochées ici = sur la fiche du site et connues des réponses aux clients.
import { useEffect, useRef, useState } from 'react';
import { T, Field, tone } from './ui/Kit.tsx';
import { Icon } from './ui/Icon.tsx';
import { apiFetch } from '../services/api.ts';

export type EquipKind = 'car' | 'sale' | 'property';
const flat = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** save() n'écrit que s'il a touché une option. */
export function useEquip(open: boolean, kind: EquipKind, id: string | null | undefined, enabled: boolean) {
  const [all, setAll] = useState<Array<[string, string]>>([]), [on, setOn] = useState<string[]>([]), [failed, setFailed] = useState(false), [n, setN] = useState(0), touched = useRef(false);
  useEffect(() => {
    if (!open || !enabled) return;
    let live = true; touched.current = false; setOn([]); setAll([]); setFailed(false);
    apiFetch<{ all: Array<[string, string]>; on: string[] }>(`/api/cars/equip/${kind}/${encodeURIComponent(id ?? 'nouveau')}`).then(r => { if (live) { setAll(r.all); setOn(r.on); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, kind, id, enabled, n]);
  return {
    all, on, failed, enabled, retry: () => setN(x => x + 1),
    toggle: (k: string) => { touched.current = true; setOn(l => (l.includes(k) ? l.filter(x => x !== k) : [...l, k])); },
    /** '' = bon ; sinon la phrase à montrer. */
    save: async (newId: string): Promise<string> => {
      if (!enabled || !touched.current) return '';
      try { await apiFetch(`/api/cars/equip/${kind}/${encodeURIComponent(newId)}`, { method: 'PUT', body: JSON.stringify({ keys: on }) }); touched.current = false; return ''; } catch { return 'mais pas ses options : rouvre la fiche et réessaie'; }
    },
  };
}
export function EquipField({ eq }: { eq: ReturnType<typeof useEquip> }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState('');
  if (!eq.enabled) return null;
  const chosen = eq.all.filter(o => eq.on.includes(o[0])), list = eq.all.filter(o => !q.trim() || flat(o[1]).includes(flat(q.trim())));
  const chip = ([k, label]: [string, string]) => { const y = eq.on.includes(k); return (
    <button key={k} type="button" role="checkbox" aria-checked={y} onClick={() => eq.toggle(k)} style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', borderRadius: 12, border: `1px solid ${y ? tone(T.accent, 0.55) : T.line}`, background: y ? tone(T.accent, 0.14) : 'transparent', color: y ? T.accent : T.text, fontFamily: T.font, fontSize: 14, fontWeight: 600, textAlign: 'left', cursor: 'pointer' }}>{y && <Icon name="check" size={14} />}{label}</button>); };
  return (
    <Field label="Options" hint="Affichées sur sa fiche du site, et Dzaryx s'en sert pour répondre aux clients.">
      <div>
        {eq.failed ? <button type="button" onClick={eq.retry} style={{ width: '100%', minHeight: 46, borderRadius: 13, border: `1px solid ${T.line}`, background: 'transparent', color: T.bad, fontFamily: T.font, fontSize: 14.5, fontWeight: 600, cursor: 'pointer' }}>Options pas chargées. Réessayer</button>
          : <button type="button" aria-expanded={open} onClick={() => setOpen(x => !x)} disabled={!eq.all.length} style={{ width: '100%', minHeight: 48, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 13, border: `1px solid ${T.line}`, background: 'transparent', color: T.text, fontFamily: T.font, fontSize: 14.5, fontWeight: 600, textAlign: 'left', cursor: 'pointer' }}>
            <span style={{ flex: 1, minWidth: 0 }}>{!eq.all.length ? 'Chargement…' : chosen.length ? chosen.map(o => o[1]).join(', ') : 'Aucune pour l’instant, touche pour cocher'}</span>
            {chosen.length > 0 && <span style={{ color: T.accent }}>{chosen.length}</span>}<span style={{ display: 'inline-flex', transform: open ? 'rotate(90deg)' : 'none' }}><Icon name="chevronRight" size={15} /></span>
          </button>}
        {open && !eq.failed && <div style={{ marginTop: 10 }}>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher une option" aria-label="Chercher une option" style={{ width: '100%', boxSizing: 'border-box', minHeight: 46, padding: '0 14px', borderRadius: 13, border: `1px solid ${T.line}`, background: 'var(--dz-card)', color: T.text, fontFamily: T.font, fontSize: 16, marginBottom: 10 }} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{list.map(chip)}</div>
          {!list.length && <div style={{ fontSize: 14, color: T.muted }}>Pas dans la liste : écris-la dans la description.</div>}
        </div>}
      </div>
    </Field>
  );
}
