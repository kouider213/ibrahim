// 20/12 — MODE ALGÉRIE (Kouider seul) : l'interrupteur, les partenaires à aller voir à Oran et ce qui fait avancer FIK sur place.
// Les notes viennent du serveur (algeria-partners.ts), calculées sur les vrais avis Google. Rien n'est envoyé à personne d'ici.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { apiFetch, business } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { T, tone, Btn, PageHeader, Screen, Sheet, Toggle, HeadBtn } from '../ui/Kit.tsx';
import { Item, List, Panel, Tabs, IconTile } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

interface Partner { id: string; cat: string; label: string; name: string; addr: string; lat: number; lng: number; rating: number; n: number; phone: string; site: string; score: number; verdict: 'fort' | 'a_voir'; why: string[]; risk: string[]; gain: string; pitch: string; km: number | null }
interface Idea { id: string; title: string; why: string; min: number; page?: string; near?: boolean }
type Opt = 'auto' | 'partners' | 'ideas';
interface View { on: boolean; here: boolean | null; back: string | null; offStay: boolean; cfg: Record<Opt, boolean>; place: { city: string; at: number } | null; scannedCity: string | null; far: boolean; scannedAt: number | null; scanning: boolean; partners: Partner[]; ideas: Idea[] }
const ICON: Record<string, string> = { residence: 'key', loueur: 'car', voyage: 'plane', immo: 'home', hotel: 'bed', salle: 'heart' };
const IDEA: Record<string, string> = { avis: 'star', taches: 'check', recup: 'coins', discussion: 'handshake', film: 'film', saison: 'calendar', proprio: 'key', prix: 'tag', aeroport: 'plane', etat: 'camera', societe: 'building' };
const go = (p: string) => window.dispatchEvent(new CustomEvent('dz:go', { detail: p }));
const A = T.ok;
/** Envoie la position du téléphone (il la demande si besoin). false = refusée ou introuvable. */
const sendPos = () => new Promise<boolean>(ok => {
  if (!navigator.geolocation) return ok(false);
  navigator.geolocation.getCurrentPosition(p => { business.shareLocation(p.coords.latitude, p.coords.longitude).then(() => ok(true), () => ok(false)); }, () => ok(false), { timeout: 10_000, maximumAge: 60_000, enableHighAccuracy: true });
});

export default function AlgerieScreen() {
  const [v, setV] = useState<View | null>(null);
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  const [tab, setTab] = useState<'partners' | 'ideas'>('partners');
  const [open, setOpen] = useState<Partner | null>(null);
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3400); };
  const load = useCallback(() => apiFetch<View>('/api/algerie').then(r => { setV(r); setBad(false); }).catch(() => setBad(true)), []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action + String(extra['key'] ?? extra['id'] ?? ''));
    try { const r = await apiFetch<{ message: string; view: View }>('/api/algerie/act', { method: 'POST', body: JSON.stringify({ action, ...extra }) }); setV(r.view); setOpen(null); say(r.message); }
    catch (e) { say(errMsg(e)); }
    finally { setBusy(''); }
  };
  const locate = async () => { setBusy('pos'); const ok = await sendPos(); await load(); setBusy(''); say(ok ? 'Position à jour' : 'Position introuvable. Autorise la localisation pour l\'app dans les réglages du téléphone.'); };
  const search = async () => { setBusy('chercher'); await sendPos(); await act('chercher'); };   // cherche là où il est maintenant
  const header = <PageHeader eyebrow="FIK sur place" title="Mode Algérie" subtitle="La Belgique en pause, FIK sur place" right={<HeadBtn icon="↻" label="Actualiser" onClick={() => void (busy ? undefined : locate())} />} />;
  if (!v) return <Screen header={header}>{bad ? <Panel onClick={() => void load()}><span style={{ fontSize: 14, color: T.muted }}>Page pas chargée. <b style={{ color: T.text }}>Toucher pour réessayer</b></span></Panel> : <SkeletonCards count={3} />}</Screen>;

  const fort = v.partners.filter(p => p.verdict === 'fort').length;
  const state = v.on ? `Allumé${v.back ? ` jusqu'au ${v.back.slice(8)}/${v.back.slice(5, 7)}` : ''}` : v.offStay ? 'Éteint pour ce séjour' : 'Éteint';
  const opt = (k: Opt, title: string, sub: string) => <Item key={k} title={title} sub={sub} right={<Toggle on={v.cfg[k]} busy={busy === 'option' + k} label={title} colorOn={A} colorOff={T.muted} onChange={() => void act('option', { key: k, value: !v.cfg[k] })} />} />;
  return (
    <Screen header={header} toast={toast}>
      <Panel style={v.on ? { background: `radial-gradient(120% 120% at 0% 0%, ${tone(A, 0.2)}, transparent 60%), var(--dz-card)`, border: `1px solid ${tone(A, 0.35)}` } : {}}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
          <IconTile i="flag" color={v.on ? A : T.muted} size={44} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: T.display, fontSize: 19, fontWeight: 650, letterSpacing: '-0.03em' }}>{state}</div>
            <div style={{ fontSize: 13, color: T.muted, marginTop: 2, lineHeight: 1.4 }}>{v.on ? 'Réveil, librairie, salle et rappels de Belgique sont en pause.' : v.cfg.auto && !v.offStay ? 'Il s\'allume tout seul quand tu arrives.' : 'Allume-le quand tu veux.'}</div>
          </div>
          <Toggle on={v.on} busy={busy === 'on' || busy === 'off'} label="Mode Algérie" colorOn={A} colorOff={T.muted} onChange={() => void act(v.on ? 'off' : 'on')} />
        </div>
        {v.on && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--dz-line)', lineHeight: 1.45 }}>Rien n'est supprimé de ton agenda : tout reprend à ton retour.</div>}
      </Panel>

      <List title="Réglages">
        {opt('auto', 'S\'allume tout seul', 'À ton arrivée, et s\'éteint à ton retour')}
        {opt('partners', 'Me proposer des partenaires', 'Un par jour, sauf le vendredi')}
        {opt('ideas', 'Me proposer des idées pour FIK', 'Une par jour, à faire sur place')}
      </List>

      <Tabs<'partners' | 'ideas'> value={tab} onChange={setTab} items={[{ id: 'partners', label: 'Partenaires', count: v.partners.length }, { id: 'ideas', label: 'Idées pour FIK', count: v.ideas.length }]} />

      <div style={{ height: 10 }} />
      <Item icon="pin" color={v.place ? A : T.muted} title={v.place ? `Autour de toi${v.place.city ? ` : ${v.place.city}` : ''}` : v.here === false ? 'Autour d\'Oran' : 'Position inconnue : autour d\'Oran'}
        sub={v.place ? `Position de ${new Date(v.place.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}${v.far ? '. Tu as changé de ville : relance la recherche.' : ''}` : v.here === false ? 'Sur place, je partirai de ta position' : 'Touche pour utiliser ta position'} right={busy === 'pos' ? <span style={{ fontSize: 12.5, color: T.muted }}>Je cherche…</span> : undefined} onClick={busy ? undefined : () => void locate()} />
      {tab === 'partners' && <>
        {v.partners.length > 0 && <div style={{ fontSize: 13, color: T.muted, margin: '2px 4px 10px', lineHeight: 1.45 }}>{fort ? `${fort} avec un vrai potentiel : beaucoup d'avis, bien notés, faciles à joindre.` : 'Aucun vrai potentiel pour le moment, seulement des adresses à vérifier.'}</div>}
        {v.partners.length > 0 && <List>{v.partners.map(p => <Item key={p.id} icon={ICON[p.cat]} color={p.verdict === 'fort' ? A : T.muted} title={p.name} sub={`${p.km != null ? `${String(p.km).replace('.', ',')} km · ` : ''}${p.label} · ${p.why[0] ?? p.risk[0] ?? ''}`} value={p.score} valueSub={p.verdict === 'fort' ? 'fort' : 'à voir'} valueColor={p.verdict === 'fort' ? A : T.text} onClick={() => setOpen(p)} />)}</List>}
        {!v.partners.length && <Panel><div style={{ fontSize: 14.5, lineHeight: 1.5, color: T.muted }}>Je cherche autour de toi les résidences, loueurs, agences, hôtels et salles des fêtes, et je garde seulement ceux qui ont de vrais clients et une bonne note.</div></Panel>}
        <Btn variant={v.partners.length ? 'soft' : 'primary'} disabled={!!busy || v.scanning} onClick={() => void search()} style={{ width: '100%' }}>{busy === 'chercher' || v.scanning ? 'Je cherche, environ 30 secondes…' : v.partners.length ? 'Chercher à nouveau' : 'Chercher des partenaires'}</Btn>
        {v.scannedAt && <div style={{ fontSize: 12, color: T.faint, textAlign: 'center', margin: '8px 0 18px' }}>Dernière recherche{v.scannedCity ? ` à ${v.scannedCity}` : ''} le {new Date(v.scannedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</div>}
      </>}

      {tab === 'ideas' && (v.ideas.length ? v.ideas.map(i => (
        <Panel key={i.id} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', gap: 12 }}>
            <IconTile i={IDEA[i.id] ?? 'bulb'} color={A} size={38} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15.5, fontWeight: 620, letterSpacing: '-0.015em', lineHeight: 1.3 }}>{i.title}</div>
              <div style={{ fontSize: 13.5, color: T.muted, marginTop: 4, lineHeight: 1.45 }}>{i.why}</div>
              <div style={{ fontSize: 12.5, color: T.faint, marginTop: 4 }}>{i.near ? 'Tout près de toi · ' : ''}{i.min} minutes</div>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <Btn disabled={!!busy} onClick={() => void act('idee_fait', { id: i.id })} style={{ flex: '1 1 80px' }}>Fait</Btn>
            {i.page && <Btn onClick={() => go(i.page!)} style={{ flex: '1 1 80px' }}>Ouvrir</Btn>}
            <Btn variant="ghost" disabled={!!busy} onClick={() => void act('idee_non', { id: i.id })} style={{ flex: '1 1 80px' }}>Pas pour moi</Btn>
          </div>
        </Panel>)) : <Panel><div style={{ fontSize: 14.5, color: T.muted }}>Tout est fait pour le moment.</div></Panel>)}

      {open && <PartnerSheet p={open} busy={!!busy} onClose={() => setOpen(null)} act={act} say={say} />}
    </Screen>
  );
}

const link = (primary?: boolean) => ({ flex: 1, minHeight: 48, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, textDecoration: 'none', fontSize: 14.5, fontWeight: 620, background: primary ? T.ink : 'var(--dz-track)', color: primary ? T.onInk : T.text, border: primary ? 'none' : '1px solid var(--dz-card-line)' }) as const;
function Block({ title, children }: { title: string; children: ReactNode }) {
  return <div style={{ marginTop: 18 }}><div style={{ fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 6 }}>{title}</div><div style={{ fontSize: 15, lineHeight: 1.5 }}>{children}</div></div>;
}
function PartnerSheet({ p, busy, onClose, act, say }: { p: Partner; busy: boolean; onClose: () => void; act: (a: string, x?: Record<string, unknown>) => Promise<void>; say: (m: string) => void }) {
  const copy = async () => { try { await navigator.clipboard.writeText(p.pitch); say('Texte copié'); } catch { say('Copie impossible sur ce téléphone'); } };
  return (
    <Sheet title={p.name} subtitle={`${p.label} · ${p.score} sur 100`} onClose={onClose} footer={
      <div style={{ display: 'flex', gap: 8, width: '100%' }}>
        <Btn variant="ghost" disabled={busy} onClick={() => void act('partenaire_non', { id: p.id })} style={{ flex: '1 1 0', minWidth: 0, padding: '0 8px' }}>Pas intéressé</Btn>
        <Btn variant="primary" disabled={busy} onClick={() => void act('partenaire_discussion', { id: p.id })} style={{ flex: '1 1 0', minWidth: 0, padding: '0 8px' }}>En discussion</Btn>
      </div>}>
      <div style={{ display: 'flex', gap: 8 }}>
        {p.phone && <a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`} style={link(true)}><Icon name="phone" size={17} />Appeler</a>}
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&destination_place_id=${encodeURIComponent(p.id)}`} target="_blank" rel="noreferrer" style={link(!p.phone)}><Icon name="pin" size={17} />Y aller</a>
      </div>
      <Block title="Ce que tu y gagnes">{p.gain}</Block>
      <Block title="Pourquoi lui">{[...p.why, p.phone ? 'joignable par téléphone' : '', p.site ? 'a un site internet' : ''].filter(Boolean).map(w => <div key={w} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '2px 0' }}><span style={{ color: A, display: 'flex' }}><Icon name="check" size={16} stroke={2.4} /></span>{w}</div>)}
        {p.risk.map(w => <div key={w} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '2px 0', color: T.warn }}><Icon name="alert" size={16} />{w}</div>)}</Block>
      <Block title="Quoi dire">
        <div style={{ padding: '12px 14px', borderRadius: 14, background: 'var(--dz-track)' }}>{p.pitch}</div>
        <button onClick={() => void copy()} style={{ background: 'none', border: 'none', color: T.text, fontFamily: T.font, fontSize: 13.5, fontWeight: 600, minHeight: 44, padding: '0 2px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="copy" size={15} />Copier le texte</button>
      </Block>
      {p.addr && <Block title="Adresse">{p.addr}</Block>}
    </Sheet>);
}
