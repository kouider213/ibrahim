import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { showPhone } from '../../services/contact.ts';
import { T, Btn, Sheet, Field, inputStyle, Badge } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';

// CHANGER DE NUMÉRO WHATSAPP (26/12) : le numéro affiché partout ET le compte que Dzaryx lit, au même endroit.
export interface WaLink { online: boolean; connected: boolean; number: string; shown: string; public: string; publicShown: string; same: boolean | null; code: string; needChange?: boolean }
export const loadWa = (live = false) => apiFetch<WaLink>(`/api/company/whatsapp${live ? '?live=1' : ''}`);

export function waStatus(w: WaLink | null): { text: string; color: string } {
  if (!w) return { text: 'Vérification…', color: T.muted };
  if (!w.online) return { text: 'PC cloud éteint', color: T.warn };
  if (!w.connected) return { text: 'Pas relié', color: T.bad };
  return w.same === false ? { text: 'Autre numéro', color: T.bad } : { text: 'Relié', color: T.ok };
}

const Step = ({ n, done, title, children }: { n: number; done?: boolean; title: string; children: React.ReactNode }) => (
  <div style={{ display: 'flex', gap: 12, padding: '16px 0', borderTop: n > 1 ? '1px solid var(--dz-line)' : 'none' }}>
    <span aria-hidden style={{ width: 26, height: 26, borderRadius: 13, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 650, background: done ? T.ok : 'transparent', border: done ? 'none' : '1.5px solid var(--dz-line-strong)', color: done ? '#fff' : T.text }}>{done ? <Icon name="check" size={14} stroke={3} /> : n}</span>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 15.5, fontWeight: 620, lineHeight: 1.6 }}>{title}</div>
      <div style={{ fontSize: 14, color: T.muted, lineHeight: 1.5, marginTop: 4 }}>{children}</div>
    </div>
  </div>
);

export default function WaNumberSheet({ link, onLink, onSaveNumber, onClose }: { link: WaLink | null; onLink: (w: WaLink) => void; onSaveNumber: (n: string) => Promise<string | null>; onClose: () => void }) {
  const [num, setNum] = useState(link?.publicShown ?? '');
  const [busy, setBusy] = useState<'' | 'save' | 'link'>('');
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');
  const [ask, setAsk] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const refresh = useCallback(async () => { try { const w = await loadWa(); if (alive.current) onLink(w); } catch { /* on réessaie */ } }, [onLink]);
  // Le code change souvent et la liaison se fait sur le téléphone : on regarde toutes les 5 s tant que la feuille attend
  useEffect(() => { if (!waiting) return; const t = setInterval(() => void refresh(), 5000); return () => clearInterval(t); }, [waiting, refresh]);

  const ok = !!link?.connected && link.same !== false;
  const typed = num.replace(/\D/g, '').replace(/^00/, '').replace(/^0(?=[567]\d{8}$)/, '213'), changed = typed !== (link?.public ?? '');
  useEffect(() => { if (ok) { setWaiting(false); setAsk(false); } }, [ok]);

  const save = async () => { setBusy('save'); setErr(''); const e = await onSaveNumber(num); if (!alive.current) return; if (e) setErr(e); else { setSaved('Changé partout'); await refresh(); } setBusy(''); };
  const connect = async (change: boolean) => {
    setBusy('link'); setErr(''); setAsk(false); setWaiting(true);
    try {
      const w = await apiFetch<WaLink>('/api/company/whatsapp/link', { method: 'POST', body: JSON.stringify({ change }) });
      if (!alive.current) return;
      onLink(w); if (w.needChange) { setAsk(true); setWaiting(false); }
    } catch (e) { if (alive.current) setErr(errMsg(e)); } finally { if (alive.current) setBusy(''); }
  };
  const other = !!link?.connected && link.same === false;

  return (
    <Sheet title="WhatsApp des clients" subtitle="Le numéro affiché et celui que Dzaryx lit" onClose={onClose}
      footer={<Btn onClick={onClose} style={{ width: '100%' }}>{ok && !changed ? 'Terminé' : 'Fermer'}</Btn>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, paddingBottom: 14 }}>
        {([['Vu par les clients', link?.publicShown || '—', null], ['Lu par Dzaryx', link?.connected ? link.shown || 'Relié' : 'Aucun', waStatus(link)]] as const).map(([l, v, s]) => (
          <div key={l} style={{ minWidth: 0 }}><div style={{ fontSize: 12.5, color: T.muted }}>{l}</div><div className="dz-num" style={{ fontSize: 15, fontWeight: 620, margin: '3px 0 6px' }}>{v}</div>{s && <Badge color={s.color}>{s.text}</Badge>}</div>))}
      </div>
      <Step n={1} title="Sur ton téléphone" done={ok && !!saved}>
        WhatsApp Business → Paramètres → Compte → Changer de numéro. Tu gardes tes discussions, et WhatsApp propose de prévenir tes contacts.
      </Step>
      <Step n={2} title="Écris le nouveau numéro" done={!!saved && !changed}>
        <Field label="Numéro avec l'indicatif"><input style={inputStyle} inputMode="tel" value={num} placeholder="+213 5…" onChange={e => { setNum(e.target.value); setSaved(''); }} /></Field>
        <Btn variant={changed ? 'primary' : undefined} disabled={!!busy || !changed || typed.length < 10} style={{ width: '100%' }} onClick={() => void save()}>{busy === 'save' ? 'Enregistrement…' : saved || (changed ? 'Enregistrer partout' : 'C\'est le numéro actuel')}</Btn>
      </Step>
      <Step n={3} title="Relie Dzaryx à ce numéro" done={ok && !changed}>
        {ok && !changed ? 'C\'est fait : Dzaryx lit et répond depuis ce numéro.' : changed ? 'Enregistre d\'abord le numéro.' : <>
          {link?.code && !link.connected ? <>
            <div className="dz-num" aria-live="polite" style={{ fontSize: 30, fontWeight: 680, letterSpacing: '0.08em', color: T.text, textAlign: 'center', padding: '14px 0', margin: '6px 0 10px', borderRadius: 14, border: '1px solid var(--dz-line-strong)' }}>{link.code}</div>
            Dans WhatsApp Business : Paramètres → Appareils connectés → Connecter un appareil → avec un numéro de téléphone. Tape ce code. Il change tout seul ici s'il expire.
          </> : ask || other ? <>
            Dzaryx est relié au {showPhone(link?.number ?? '')}. Il faut le débrancher pour relier le {link?.publicShown}. Rien n'est effacé sur ton téléphone.
          </> : 'Tu vas recevoir un code à taper dans WhatsApp Business.'}
          <Btn variant={link?.code && !link.connected ? undefined : 'primary'} disabled={!!busy || link?.online === false} style={{ width: '100%', marginTop: 12 }} onClick={() => void connect(other)}>{busy === 'link' ? 'Je prépare le code (1 à 2 min)…' : link?.online === false ? 'PC cloud éteint' : other ? 'Débrancher et avoir le code' : link?.code && !link.connected ? 'Nouveau code' : 'Avoir le code'}</Btn>
        </>}
      </Step>
      <Step n={4} title="À changer toi-même">
        Bio TikTok, Instagram, page Facebook et fiche Google. Les pubs déjà publiées gardent l'ancien numéro : laisse l'ancienne carte SIM active quelques semaines si tu peux.
      </Step>
      {err && <div role="alert" style={{ fontSize: 14, color: T.bad, paddingTop: 8 }}>{err}</div>}
    </Sheet>
  );
}
