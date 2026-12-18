import { useCallback, useEffect, useState } from 'react';
import { apiFetch, registerWebPush, notifStatus } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { T, tone, Screen, PageHeader, HeadBtn, Btn, Empty, Toggle } from '../ui/Kit.tsx';
import { Panel, List, Item } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';

// NOTIFICATIONS de l'associé (18/12) : il n'a pas Telegram avec Dzaryx, tout arrive ici + sur l'écran de son téléphone.
// Le serveur ne relit que ses pages à lui : rien de privé ne peut apparaître ici.
type Kind = 'demandes' | 'locations' | 'agenda' | 'pubs' | 'affaires' | 'equipe' | 'rappels' | 'resume';
interface Notif { id: string; at: string; kind: Kind; title: string; body: string; page: string; read?: boolean }
interface View { items: Notif[]; unread: number; prefs: Record<Kind, boolean>; kinds: Record<Kind, string> }
const LOOK: Record<Kind, [string, string]> = { demandes: ['inbox', '#25d366'], locations: ['car', '#3d6bff'], agenda: ['calendar', '#8b5cf6'], pubs: ['megaphone', '#ec4899'], affaires: ['tag', '#f97316'], equipe: ['chat', '#22d3ee'], rappels: ['clock', '#8b5cf6'], resume: ['sun', '#f59e0b'] };
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA');
const dayName = (k: string) => { const n = Math.round((Date.parse(dayKey(new Date().toISOString())) - Date.parse(k)) / 86_400_000); return n === 0 ? "Aujourd'hui" : n === 1 ? 'Hier' : new Date(`${k}T12:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); };
const hm = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const post = <X,>(p: string, b: unknown = {}) => apiFetch<X>(`/api/assoc-notifs${p}`, { method: 'POST', body: JSON.stringify(b) });

export default function AssocNotifsScreen({ onOpen }: { onOpen: (page: string) => void }) {
  const [d, setD] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const [st, setSt] = useState(notifStatus());
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  const load = useCallback(async () => { try { setD(await apiFetch<View>('/api/assoc-notifs')); setErr(''); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => {
    void load();
    const on = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', on); window.addEventListener('Dzaryx:notify', on);
    return () => { document.removeEventListener('visibilitychange', on); window.removeEventListener('Dzaryx:notify', on); };
  }, [load]);

  // iPhone : la demande doit partir directement de ce geste
  const enable = async () => {
    setBusy(true); setHint('');
    const p = await registerWebPush(); setSt(notifStatus());
    if (p === 'granted') { const r = await post<{ ok: boolean }>('/test').catch(() => ({ ok: false })); setHint(r.ok ? 'C\'est activé : une première notification arrive.' : 'C\'est activé.'); void load(); }
    else setHint(p === 'denied' ? 'Refusé : autorise Dzaryx dans Réglages › Notifications de ton téléphone.' : p === 'unsupported' ? 'Ouvre Dzaryx depuis l\'écran d\'accueil, puis réessaie.' : 'Demande fermée, réessaie.');
    setBusy(false);
  };
  const open = (n: Notif) => { if (!n.read) { setD(x => x && { ...x, unread: Math.max(0, x.unread - 1), items: x.items.map(i => (i.id === n.id ? { ...i, read: true } : i)) }); void post('/read', { id: n.id }).catch(() => {}); } if (n.page !== 'notifs') onOpen(n.page); };
  const readAll = async () => { try { await post('/read'); await load(); } catch (e) { setErr(errMsg(e)); } };
  const toggle = async (k: Kind) => {
    if (!d) return; const on = !d.prefs[k];
    setD({ ...d, prefs: { ...d.prefs, [k]: on } });
    try { const r = await post<{ prefs: View['prefs'] }>('/prefs', { [k]: on }); setD(x => x && { ...x, prefs: r.prefs }); }
    catch (e) { setErr(errMsg(e)); void load(); }
  };
  const granted = st.permission === 'granted';
  const days = [...new Set((d?.items ?? []).map(n => dayKey(n.at)))];

  return (
    <Screen header={<PageHeader title="Notifications" subtitle={d ? (d.unread ? `${d.unread} à lire` : 'Tout est lu') : ' '} right={<HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} />} />}>
      {!granted && (
        <Panel style={{ border: `1px solid ${tone(T.accent, 0.45)}` }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <span style={{ color: T.accent, marginTop: 2 }}><Icon name="bell" size={22} /></span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 16, fontWeight: 650 }}>Sois prévenu tout de suite</div>
              <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.45, marginTop: 4 }}>Message client, réservation, paiement, rendez-vous, pub, message de Kouider : ton téléphone sonne même si l'app est fermée.</div>
              {!st.standalone && <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.45, marginTop: 8 }}>Sur iPhone : dans Safari, touche Partager puis « Sur l'écran d'accueil », et ouvre Dzaryx depuis cette icône.</div>}
            </div>
          </div>
          <Btn onClick={() => void enable()} disabled={busy} style={{ width: '100%', marginTop: 14 }}>{busy ? 'Activation…' : 'Activer les notifications'}</Btn>
        </Panel>
      )}
      {hint && <div role="status" style={{ fontSize: 13.5, color: T.muted, padding: '0 4px 12px' }}>{hint}</div>}
      {err && <div role="alert" style={{ fontSize: 13.5, color: T.bad, padding: '0 4px 12px' }}>{err}</div>}
      {!d && !err && <SkeletonCards count={4} />}
      {d && !d.items.length && <Empty icon="🔔" title="Rien pour l'instant" text="Dès qu'il se passe quelque chose chez FIK, c'est ici." />}
      {days.map((k, i) => (
        <List key={k} title={dayName(k)} right={i === 0 && d!.unread > 1 ? <button onClick={() => void readAll()} style={{ background: 'none', border: 'none', color: T.accent, fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 36, padding: '0 4px', fontFamily: T.font }}>Tout marquer lu</button> : undefined}>
          {d!.items.filter(n => dayKey(n.at) === k).map(n => (
            <button key={n.id} onClick={() => open(n)} className="dz-press" style={{ display: 'flex', width: '100%', gap: 12, padding: '13px 14px', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', fontFamily: T.font, color: T.text }}>
              <span style={{ width: 36, height: 36, borderRadius: 11, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: LOOK[n.kind][1], background: tone(LOOK[n.kind][1], 0.14) }}><Icon name={LOOK[n.kind][0]} size={18} /></span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 15, fontWeight: n.read ? 500 : 650, lineHeight: 1.3 }}>{n.title}</span>
                <span style={{ display: 'block', fontSize: 13.5, color: T.muted, lineHeight: 1.45, marginTop: 2, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{n.body}</span>
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 7, flexShrink: 0 }}>
                <span className="dz-num" style={{ fontSize: 12, color: T.faint }}>{hm(n.at)}</span>
                {!n.read && <span aria-label="Pas lue" style={{ width: 8, height: 8, borderRadius: '50%', background: T.accent }} />}
              </span>
            </button>
          ))}
        </List>
      ))}
      {d && <List title="Ce qui fait sonner mon téléphone" style={{ marginTop: 18 }}>
        {(Object.keys(d.kinds) as Kind[]).map(k => <Item key={k} icon={LOOK[k][0]} color={LOOK[k][1]} title={d.kinds[k]} right={<Toggle label={d.kinds[k]} on={d.prefs[k]} onChange={() => void toggle(k)} />} />)}
      </List>}
      {d && <div style={{ fontSize: 13, color: T.muted, padding: '2px 4px 0', lineHeight: 1.45 }}>Coupé ici = pas de sonnerie, mais la ligne reste dans cette page.{granted ? '' : ' Active d\'abord les notifications en haut.'}</div>}
    </Screen>
  );
}
