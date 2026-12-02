// 02/12 — PUBS PRÉVUES sur la page Aujourd'hui (Kouider : « il m'a dit que j'ai une vidéo de prévue jusqu'à mardi, je vois pas sur l'app »).
// Même source que MONTAGE › Ma pub (/api/studio/planned). Toucher une pub → MONTAGE › Ma pub (vidéo + légende). Rien de prévu → carte cachée.
import { useEffect, useState } from 'react';
import { business } from '../../services/api.ts';
import { T, glass, Badge, SectionTitle } from '../ui/Kit.tsx';
import { Ico } from '../ui/Icon.tsx';

type P = { id: string; at: string; title: string; mode: string };
const when = (iso: string) => {
  const d = new Date(iso), now = new Date(), tom = new Date(now.getTime() + 86_400_000);
  const day = d.toDateString() === now.toDateString() ? 'Ce soir' : d.toDateString() === tom.toDateString() ? 'Demain'
    : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' }).replace(/^./, c => c.toUpperCase());
  return `${day} · ${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`;
};

export function PubsPrevuesCard({ tick }: { tick: number }) {
  const [l, setL] = useState<P[] | null>(null);
  useEffect(() => { business.studioPlanned().then(r => setL(r.planned)).catch(() => setL(null)); }, [tick]);
  if (!l?.length) return null;
  const open = () => { try { sessionStorage.setItem('dz:studio-tab', 'mapub'); } catch { /* rien */ } window.dispatchEvent(new CustomEvent('dz:go', { detail: 'studio' })); };
  return (
    <div style={{ marginBottom: 18 }}>
      <SectionTitle right={<Badge color={T.accent}>{l.length}</Badge>}><Ico e="🎬" />Pubs TikTok prévues</SectionTitle>
      <div style={{ ...glass(T.accent), borderRadius: 24, padding: '4px 16px', border: '1px solid var(--dz-card-line)', boxShadow: T.shadow }}>
        {l.map((p, i) => (
          <div key={p.id + p.at} role="button" onClick={open} className="dz-press" style={{ cursor: 'pointer', padding: '10px 0', borderTop: i ? '1px solid var(--dz-card-line)' : 'none', display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: i === 0 ? T.accent : T.muted }}>{when(p.at)}{p.mode !== 'publish' ? ' · à choisir' : ''}</div>
              <div style={{ fontSize: 14, fontWeight: 600, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</div>
            </div>
            <span style={{ color: T.muted, fontWeight: 700 }}>›</span>
          </div>
        ))}
      </div>
    </div>
  );
}
