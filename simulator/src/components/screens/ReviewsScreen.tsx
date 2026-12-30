import { errMsg } from '../../services/errors.ts';
import { useState, useEffect, useCallback } from 'react';
import { business, type SiteReview } from '../../services/api.ts';
import { LoadError, T, Screen, PageHeader, HeadBtn, Sheet, Field, inputStyle, Btn, Card, Badge, Empty, KpiGrid, Kpi, SectionTitle, Segmented, Chips, Avatar, tone } from '../ui/Kit.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { Ico } from '../ui/Icon.tsx';
import { More } from '../ui/Pro.tsx';
import { askOk } from '../ui/Dialog.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';


export default function ReviewsScreen() {
  const [reviews, setReviews] = useState<SiteReview[]>([]);
  const [counts, setCounts]   = useState({ total: 0, approved: 0, pending: 0, avg: 0 });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter]   = useState<'all' | 'pending' | 'approved'>('all');
  const [busy, setBusy]       = useState('');
  const [toast, setToast]     = useState('');
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2500); };

  const [loadErr, setLoadErr] = useState('');
  const load = useCallback(async () => {
    const quiet = isQuiet(); if (!quiet) setLoadErr('');
    if (!isQuiet()) setLoading(true);
    try { const r = await business.reviewsList(); setReviews(r.reviews ?? []); setCounts(r.counts ?? { total: 0, approved: 0, pending: 0, avg: 0 }); }
    catch (e) { if (!quiet) { setReviews([]); setLoadErr(errMsg(e)); } }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

  const setApproved = async (r: SiteReview, approved: boolean) => {
    setBusy(r.id);
    try { await business.reviewSetApproved(r.id, approved); await load(); flash(approved ? '✅ Publié' : '🔒 Masqué'); }
    catch (e) { flash(errMsg(e)); } finally { setBusy(''); }
  };
  const del = async (r: SiteReview) => {
    setBusy(r.id);
    try { await business.reviewDelete(r.id); setReviews(xs => xs.filter(x => x.id !== r.id)); await load(); }
    catch (e) { flash(errMsg(e)); } finally { setBusy(''); }
  };

  const shown = reviews.filter(r => filter === 'all' || (filter === 'approved' ? r.approved : !r.approved)).sort((a, b) => Number(a.approved) - Number(b.approved));
  const stars = (n: number) => '★'.repeat(Math.max(0, Math.min(5, Math.round(n)))) + '☆'.repeat(5 - Math.max(0, Math.min(5, Math.round(n))));

  const fmt = (d?: string) => d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const FILTERS = [{ id: 'all' as const, label: 'Tous', count: counts.total }, { id: 'pending' as const, label: 'À valider', count: counts.pending }, { id: 'approved' as const, label: 'Publiés', count: counts.approved }];

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow="Réputation" title="Avis clients" subtitle="Choisis ceux qui s'affichent sur le site" />
      <div style={{ padding: '0 16px 10px' }}><Segmented items={FILTERS} value={filter} onChange={setFilter} /></div>
    </>}>
      {reviews.length > 0 && <Card style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ textAlign: 'center', flexShrink: 0 }}><div className="dz-num" style={{ fontSize: 40, fontWeight: 660, letterSpacing: '-0.05em', lineHeight: 1 }}>{counts.avg ? String(counts.avg).replace('.', ',') : '—'}</div><div aria-label={`${counts.avg} sur 5`} style={{ color: T.warn, fontSize: 14, letterSpacing: 1, margin: '6px 0 2px' }}>{stars(counts.avg)}</div><div style={{ fontSize: 13, color: T.muted }}>{counts.total} avis</div></div>
          <div style={{ flex: 1, display: 'grid', gap: 6 }}>{[5, 4, 3, 2, 1].map(n => { const k = reviews.filter(x => Math.round(x.rating) === n).length; return <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13, color: T.muted }}><span className="dz-num" style={{ width: 9 }}>{n}</span><span style={{ flex: 1, height: 7, borderRadius: 4, background: 'rgba(var(--dz-ink-rgb),0.08)', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${(k / reviews.length) * 100}%`, background: T.warn, borderRadius: 4 }} /></span><span className="dz-num" style={{ width: 22, textAlign: 'right' }}>{k}</span></div>; })}</div>
        </div>
        {counts.pending > 0 && filter !== 'pending' && <Btn variant="primary" onClick={() => setFilter('pending')} style={{ width: '100%', marginTop: 16 }}>{counts.pending} avis à valider</Btn>}
      </Card>}
      {loading ? <SkeletonCards count={5} height={92} />
        : loadErr ? <LoadError text={loadErr} onRetry={() => void load()} /> : shown.length === 0 ? <Empty icon="⭐" title={filter === 'pending' ? 'Rien à valider' : 'Aucun avis'} text="Les avis arrivent après chaque location (lien envoyé au client)." />
        : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {shown.map(r => (
              <Card key={r.id} accent={r.approved ? T.ok : T.warn}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Avatar name={r.client_name || 'Client'} color={r.rating >= 4 ? T.ok : r.rating >= 3 ? T.warn : T.bad} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 620 }}>{r.client_name || 'Client'}{r.verified && <span style={{ color: T.ok, fontSize: 12.5, fontWeight: 600 }}> · ✓ vérifié</span>}</div>
                    <div style={{ fontSize: 15, color: T.warn, letterSpacing: 1 }}>{stars(r.rating)}</div>
                  </div>
                  <Badge color={r.approved ? T.ok : T.warn}>{r.approved ? 'Publié' : 'À valider'}</Badge>
                </div>
                {r.comment && <div style={{ fontSize: 14.5, color: 'var(--dz-text)', marginTop: 10, lineHeight: 1.55, }}>{r.comment}</div>}
                <div style={{ fontSize: 12.5, color: T.faint, marginTop: 8 }}>{fmt(r.created_at)}</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  {!r.approved
                    ? <Btn color={T.ok} disabled={busy === r.id} onClick={() => void setApproved(r, true)} style={{ flex: 1 }}>✓ Publier</Btn>
                    : <Btn variant="ghost" disabled={busy === r.id} onClick={() => void setApproved(r, false)} style={{ flex: 1 }}><Ico e="🔒" />Masquer</Btn>}
<More title={r.client_name || 'Avis'} disabled={busy === r.id} items={[{ icon: 'trash', label: 'Supprimer', danger: true, onClick: () => void askOk(`Supprimer l'avis de ${r.client_name || 'ce client'} pour toujours ?\nPour le cacher seulement, touche « Masquer ».`).then(ok => { if (ok) void del(r); }) }]} />
                </div>
              </Card>
            ))}
          </div>
        )}
    </Screen>
  );
}
