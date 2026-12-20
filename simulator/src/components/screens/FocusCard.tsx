// 20/12 — « MAINTENANT » en haut de la page Aujourd'hui : la même chose à faire que le widget d'accueil (home-next.ts), avec les boutons
// qui la règlent. Un client se traite dans « À traiter » juste en dessous (brouillon, 5 s pour annuler) : rien ne part d'ici.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { askText } from '../ui/Dialog.tsx';
import { T, tone } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
import { IconTile } from '../ui/Pro.tsx';

type Next = { k: string; kind: string; tag: string; title: string; why: string; btn: string; late: boolean; go?: { label: string; url: string }; tip?: string; quote?: string };
export type Focus = { mode: string; next: Next | null; after: Next[]; left: number; empty: { title: string; why: string }; done: number; streak: number };
type Res = { ok?: boolean; message?: string; error?: string };
const ICON: Record<string, string> = { seance: 'dumbbell', repas: 'utensils', dodo: 'moon', route: 'route', arrivee: 'car', caisse: 'wallet', client: 'chat', resa: 'calendar', tache: 'check', relance: 'repeat', affaire: 'tag', action: 'target' };
const go = (p: string) => window.dispatchEvent(new CustomEvent('dz:go', { detail: p }));
const show = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' });
const opId = () => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Les boutons de chaque sorte de chose à faire : [texte, action envoyée]. Une action sans nom ouvre seulement un endroit de l'app. */
type B = { l: string; icon?: string; do?: string; run?: () => void; href?: string };
function buttons(n: Next, cash: () => void, meal: () => void): B[] {
  const inApp = n.go?.url.includes('github.io/ibrahim');
  const link: B | null = n.go && !inApp ? { l: n.go.label, icon: 'arrowRight', href: n.go.url } : null;
  switch (n.kind) {
    case 'client': return [{ l: 'Répondre', icon: 'send', run: () => { window.dispatchEvent(new CustomEvent('dz:inbox:show', { detail: n.k })); show('a-traiter'); } }, { l: 'Déjà répondu', do: 'repondu' }, { l: 'Dans 2 h', do: 'later' }];
    case 'resa': case 'relance': return [{ l: n.btn, icon: 'arrowRight', run: () => { window.dispatchEvent(new CustomEvent('dz:inbox:show', { detail: n.k })); show('a-traiter'); } }, { l: 'Dans 2 h', do: 'later' }];
    case 'tache': return [{ l: 'Fait', icon: 'check', do: 'done' }, ...(link ? [link] : inApp ? [{ l: 'Ouvrir', run: () => go('studio') }] : []), { l: 'Dans 1 h', do: 'hour' }, { l: 'Demain', do: 'later' }];
    case 'action': return [{ l: 'Fait', icon: 'check', do: 'done' }, ...(link ? [link] : inApp ? [{ l: 'Ouvrir', run: () => go('studio') }] : []), { l: 'Pas aujourd\'hui', do: 'later' }];
    case 'seance': return [{ l: 'Commencer', icon: 'arrowRight', run: () => go('sport') }, { l: 'Déjà faite', do: 'done' }, { l: 'Pas aujourd\'hui', do: 'later' }];
    case 'repas': return [{ l: 'Noter', icon: 'edit', run: meal }, { l: 'Rien à noter', do: 'later' }];
    case 'caisse': return [{ l: 'Compter', icon: 'wallet', run: cash }, { l: 'Pas ce soir', do: 'later' }];
    case 'dodo': return [{ l: 'Bonne nuit', icon: 'moon', do: 'done' }, { l: 'Pas encore', do: 'later' }];
    case 'route': return [...(link ? [link] : []), { l: 'C\'est vu', do: 'done' }];
    case 'arrivee': return [{ l: 'Vérifier', icon: 'check', run: () => show('a-faire') }, { l: 'C\'est vu', do: 'done' }];
    case 'affaire': if (n.k.startsWith('dz:')) return [{ l: 'Voir', icon: 'arrowRight', run: () => go('algerie') }, ...(n.k.startsWith('dz:i:') ? [{ l: 'Fait', do: 'done' }] : []), { l: 'Pas aujourd\'hui', do: 'later' }];   // mode Algérie
      return [link ?? { l: 'Voir', icon: 'arrowRight', run: () => go('flip') }, { l: 'Pas aujourd\'hui', do: 'later' }];
    default: return link ? [link] : [];
  }
}

export function FocusCard({ f, bad, onRetry, hide, cash }: { f: Focus | null; bad: boolean; onRetry: () => void; hide: boolean; cash: number | null }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean; undo?: string } | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), msg.undo ? 7000 : 4000); return () => clearTimeout(t); }, [msg]);

  const act = useCallback(async (k: string, body: Record<string, unknown>) => {
    setBusy(String(body['do']));
    try {
      const r = await apiFetch<Res>('/api/jarvis/home-widget/act', { method: 'POST', body: JSON.stringify({ a: 'next', op: opId(), k, ...body }) });
      const ok = r.ok === true;
      setMsg({ text: (r.message || r.error || (ok ? 'C\'est fait.' : 'Pas enregistré, réessaie.')).replace(/^✅\s*/, ''), ok, undo: ok && body['do'] === 'done' && k.startsWith('tache:') ? k : undefined });
      if (ok) { try { navigator.vibrate?.(12); } catch { /* iPhone */ } }
      window.dispatchEvent(new Event('dz:today:refresh'));
    } catch (e) { setMsg({ text: errMsg(e), ok: false }); }
    finally { setBusy(''); }
  }, []);

  const count = async () => {
    const v = await askText('Combien tu as en main ?', '', { kind: 'amount', ok: 'Vérifier' });
    const real = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
    if (v == null || !v.trim() || !Number.isFinite(real) || real < 0) return;
    const gap = cash == null ? 0 : Math.round(real - cash);
    const why = Math.abs(gap) >= 1 ? await askText(`${Math.abs(gap)} € de ${gap < 0 ? 'moins' : 'plus'} que prévu\nTu sais pourquoi ? Laisse vide sinon.`, '', { ok: 'Noter', placeholder: 'ex. courses' }) : '';
    if (why == null) return;   // fenêtre fermée : rien n'est changé
    void act('caisse', { do: 'check', real: String(real), why });
  };
  const meal = async () => { const v = await askText('Qu\'est-ce que tu as mangé ?', '', { ok: 'Noter', placeholder: 'ex. poulet, riz, une pomme' }); if (v?.trim()) void act('repas', { do: 'log', text: v.trim() }); };

  const toast = msg && (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, padding: '10px 12px', borderRadius: 13, background: tone(msg.ok ? T.ok : T.bad, 0.12), color: T.text, fontSize: 13.5, lineHeight: 1.4 }}>
      <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{msg.text}</span>
      {msg.undo && <button onClick={() => void act(msg.undo!, { do: 'undo' })} style={{ background: 'none', border: 'none', color: T.text, fontFamily: T.font, fontSize: 13.5, fontWeight: 650, minHeight: 36, cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 }}>Annuler</button>}
    </div>);
  const box = { position: 'relative', overflow: 'hidden', borderRadius: 24, padding: 18, marginBottom: 14, background: `radial-gradient(130% 110% at 0% 0%, ${tone(T.accent, 0.2)}, transparent 58%), var(--dz-card)`, border: `1px solid ${tone(T.accent, 0.3)}`, boxShadow: T.shadow } as const;

  if (!f) return bad ? (
    <div className="dz-press" role="button" onClick={onRetry} style={{ ...box, cursor: 'pointer', fontSize: 14, color: T.muted }}>Ta prochaine chose à faire n'est pas chargée. <b style={{ color: T.text }}>Toucher pour réessayer</b></div>
  ) : <div style={{ ...box, height: 168, opacity: 0.5 }} aria-hidden />;

  const n = f.next;
  const score = f.done || f.streak > 1 ? [f.done ? `${f.done} réglée${f.done > 1 ? 's' : ''} aujourd'hui` : '', f.streak > 1 ? `${f.streak} jours de suite` : ''].filter(Boolean).join(' · ') : '';
  if (!n) return (
    <section style={{ ...box, display: 'block' }} aria-label="Maintenant">
      <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
        <IconTile i="checkCircle" color={T.ok} size={42} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: T.display, fontSize: 19, fontWeight: 650, letterSpacing: '-0.03em' }}>{f.empty.title}</div>
          <div style={{ fontSize: 13.5, color: T.muted, marginTop: 2 }}>{f.empty.why}</div>
        </div>
      </div>
      {score && <div style={{ fontSize: 12.5, color: T.faint, marginTop: 12 }}>{score}</div>}
      {toast}
    </section>);

  const bs = buttons(n, () => void count(), () => void meal());
  const why = hide && n.kind === 'caisse' ? 'montant caché' : n.why;
  const btn = (b: B, i: number) => {
    const st = { flex: i ? '1 1 auto' : '1 1 100%', minHeight: i ? 44 : 50, padding: '0 14px', borderRadius: 14, border: i ? '1px solid var(--dz-card-line)' : 'none', background: i ? 'var(--dz-track)' : T.ink, color: i ? T.text : T.onInk,
      fontFamily: T.font, fontSize: i ? 13.5 : 15.5, fontWeight: i ? 600 : 650, letterSpacing: '-0.01em', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, textDecoration: 'none', whiteSpace: 'nowrap', opacity: busy && busy !== b.do ? 0.5 : 1 } as const;
    const inner = <>{b.icon && <Icon name={b.icon} size={17} stroke={2.2} />}{busy && busy === b.do ? 'Un instant…' : b.l}</>;
    return b.href ? <a key={b.l} href={b.href} target={b.href.startsWith('tel:') ? undefined : '_blank'} rel="noreferrer" className="dz-press" style={st}>{inner}</a>
      : <button key={b.l} disabled={!!busy} className="dz-press" onClick={() => (b.run ? b.run() : void act(n.k, { do: b.do }))} style={st}>{inner}</button>;
  };
  return (
    <section style={box} aria-label="Maintenant">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: T.mono, fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.muted }}>
        <span style={{ color: T.text }}>Maintenant</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.tag}</span>
        {f.left > 1 && <span className="dz-num" style={{ marginLeft: 'auto', flexShrink: 0, textTransform: 'none', letterSpacing: 0 }}>1 sur {f.left}</span>}
      </div>
      <div style={{ display: 'flex', gap: 13, marginTop: 14 }}>
        <IconTile i={ICON[n.kind] ?? 'target'} color={T.accent} size={42} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ margin: 0, fontFamily: T.display, fontSize: 20, fontWeight: 650, letterSpacing: '-0.03em', lineHeight: 1.22, color: T.text, overflowWrap: 'anywhere' }}>{n.title}</h2>
          <div style={{ fontSize: 13.5, marginTop: 4, fontWeight: n.late ? 600 : 450, color: n.late ? T.warn : T.muted }}>{why}</div>
        </div>
      </div>
      {n.quote && <div style={{ marginTop: 12, fontSize: 14.5, lineHeight: 1.45, color: T.text, overflowWrap: 'anywhere' }}>{n.quote}</div>}
      {n.tip && <div style={{ marginTop: 12, fontSize: 13.5, lineHeight: 1.45, color: T.muted }}>{n.tip}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>{bs.map(btn)}</div>
      {toast}
      {(f.after.length > 0 || score) && <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--dz-line)', fontSize: 12.5, color: T.muted, lineHeight: 1.5 }}>
        {f.after.length > 0 && <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Ensuite : <span style={{ color: T.text }}>{f.after[0]!.title}</span></div>}
        {score && <div style={{ color: T.faint }}>{score}</div>}
      </div>}
    </section>);
}

/** Le ruban de la journée (le même que le widget) : travail, séance, rendez-vous, et où il en est. */
export type Day = { blocks: Array<{ s: string; e: string; kind: string; label: string }>; next: Array<{ hhmm: string; label: string }>; prayers: Array<{ n: string; hhmm: string }>; meteo: { temp: number; label: string } | null; tomorrow: string };
const BLOCK: Record<string, string> = { work: '#3d6bff', sport: '#ff5a1f', rdv: '#8b5cf6' };
const min = (h: string) => { const [a, b] = h.split(':').map(Number); return a! * 60 + b!; };
export function DayRibbon({ day, now }: { day: Day; now: string }) {
  const from = Math.min(6 * 60, ...day.blocks.map(b => min(b.s))), to = 24 * 60, pc = (m: number) => Math.min(100, Math.max(0, (m - from) / (to - from) * 100));
  const pray = day.prayers.find(p => p.hhmm > now), next = day.next.filter(x => x.hhmm > now).slice(0, 2), evening = now >= '20:00' && !!day.tomorrow;
  return (
    <div style={{ padding: '4px 0 10px' }}>
      <div style={{ position: 'relative', height: 30, borderRadius: 10, background: 'var(--dz-track)', marginTop: 6 }} role="img" aria-label={day.blocks.map(b => `${b.label} de ${b.s} à ${b.e}`).join(', ') || 'Rien de prévu à heure fixe'}>
        {day.blocks.map((b, i) => { const l = pc(min(b.s)), w = pc(min(b.e)) - l, c = BLOCK[b.kind] ?? T.accent;
          return <div key={i} style={{ position: 'absolute', left: `${l}%`, width: `${Math.max(1.5, w)}%`, top: 0, bottom: 0, borderRadius: 8, background: tone(c, 0.38), color: T.text, fontSize: 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', whiteSpace: 'nowrap' }}>{w > 17 ? b.label : ''}</div>; })}
        <div style={{ position: 'absolute', left: `${pc(min(now))}%`, top: -4, bottom: -4, width: 2, borderRadius: 2, background: T.bad, boxShadow: `0 0 8px ${T.bad}` }} />
      </div>
      <div className="dz-num" style={{ position: 'relative', height: 14, marginTop: 5, fontFamily: T.mono, fontSize: 10.5, color: T.faint }}>
        {[8, 12, 16, 20].map(h => <span key={h} style={{ position: 'absolute', left: `${pc(h * 60)}%`, transform: 'translateX(-50%)' }}>{h}h</span>)}
      </div>
      <div className="dz-num" style={{ display: 'flex', flexWrap: 'wrap', columnGap: 14, rowGap: 3, fontSize: 12.5, color: T.muted, marginTop: 7 }}>
        {next.map(x => <span key={x.hhmm + x.label}><b style={{ color: T.text, fontWeight: 600 }}>{x.hhmm.replace(':', 'h')}</b> {x.label}</span>)}
        {pray && <span><b style={{ color: T.text, fontWeight: 600 }}>{pray.hhmm.replace(':', 'h')}</b> {pray.n}</span>}
        {evening && <span>Demain : {day.tomorrow}</span>}
      </div>
    </div>);
}
