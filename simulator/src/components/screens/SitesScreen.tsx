import { getSimActor } from '../../services/api.ts';
import { errMsg as errText } from '../../services/errors.ts';
import { useState, useEffect, useCallback } from 'react';
import { business, type ClientSiteRow, type SitesOverview, type SiteMessage, type SiteTarifs, type SitePack } from '../../services/api.ts';
import { Hero, StatCard, SkeletonCards, SearchPill } from '../ui/Premium.tsx';
import { Ico, Label } from '../ui/Icon.tsx';
import { KpiGrid, miniBtn } from '../ui/Kit.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// Sites clients (FIK Sites) : démos depuis Google Maps → vrais sites, espace client du patron, abonnements payés à la
// main, noms de domaine, réservations/messages reçus par les sites. Mêmes actions que l'outil vocal manage_client_site.

const C = {
  bg: 'var(--dz-bg)', surface: 'var(--dz-card)', border: 'var(--dz-card-line)',
  accent: '#2f5bff', gold: '#b86e00', blue: '#2f5bff', red: '#e0304f', text: 'var(--dz-text)', muted: 'var(--dz-muted)',
  font: '"Geist", Inter, -apple-system, sans-serif',
};
const btn = miniBtn;
const input = { width: '100%', boxSizing: 'border-box', background: 'var(--dz-surface)', color: C.text, border: `1px solid ${C.border}`, borderRadius: 9, minHeight: 46, padding: '9px 12px', fontSize: 16, fontFamily: C.font } as const;
const KIND: Record<string, string> = {
  restaurant: '🍽️ Restaurant', cafe: '☕ Café', bar: '🍸 Bar', coiffure: '💇 Coiffure', beaute: '💅 Beauté', garage: '🔧 Garage',
  vente_auto: '🚗 Vente auto', boutique: '🛍️ Boutique', librairie: '📚 Librairie', tabac: '🚬 Tabac', hotel: '🏨 Hôtel', sante: '🩺 Santé', autre: '🏪 Commerce',
};
const MSG_KIND = { table: '🍽️ Réservation', rdv: '📅 Rendez-vous', contact: '✉️ Message' } as const;

const money = (n: number, cur: string) => `${n.toLocaleString('fr-FR')} ${cur}`;
const fmtDay = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtAt = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const packPrice = (p: SitePack) => p.once != null
  ? `${money(p.once, p.currency)} une fois + ${money(p.renewal ?? 0, p.currency)}/an`
  : `${money(p.monthly ?? 0, p.currency)}/mois · ${money(p.yearly ?? 0, p.currency)}/an`;
const PERIOD = { mois: 'au mois', an: 'à l\'année', unique: 'achat unique' } as const;

export default function SitesScreen() {
  const [data, setData] = useState<SitesOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [link, setLink] = useState('');
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    try { setData(await business.sitesOverview()); } catch { /* garde l'ancien affichage */ }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 5000); };
  const run = async (fn: () => Promise<{ message: string } | unknown>, ok?: string) => {
    try {
      const r = await fn() as { message?: string };
      say(ok ?? r?.message ?? 'OK');
      await load();
      return true;
    } catch (e) { say(`❌ ${errText(e)}`); return false; }
  };

  const st = data?.stats;
  const mrr = st ? Object.entries(st.mrr).map(([c, n]) => money(n, c)).join(' + ') : '';
  const demos = (data?.demos ?? []).filter(d => !d.converted);
  const ql = q.trim().toLowerCase();
  const sites = (data?.sites ?? []).filter(s => !ql || `${s.name} ${s.domain?.name ?? ''} ${s.account ?? ''}`.toLowerCase().includes(ql));

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: C.bg, color: C.text, fontFamily: C.font, padding: '20px 16px calc(150px + env(safe-area-inset-bottom))' }}>
      <div style={{ margin: '-20px -16px 0' }}>
        <Hero eyebrow="Dzaryx · FIK Sites" title="Sites clients" subtitle="Démos, sites en ligne et abonnements" accent="#2f5bff" />
      </div>

      {loading ? <SkeletonCards count={5} /> : !data ? (
        <div style={{ textAlign: 'center', padding: 30, color: C.muted, fontSize: 13.5 }}>Impossible de charger les sites. <button onClick={() => { setLoading(true); void load(); }} style={btn('rgba(var(--dz-ink-rgb),0.072)', C.text)}>Réessayer</button></div>
      ) : (<>
        <KpiGrid cols={2}>
          <StatCard icon="🌐" value={String(st?.live ?? 0)} label="EN LIGNE" />
          <StatCard icon="⏸️" value={String(st?.paused ?? 0)} label="EN PAUSE" color={C.muted} />
          <StatCard icon="⏰" value={String(st?.late ?? 0)} label="RETARDS" color={C.red} />
          <StatCard icon="📨" value={String(st?.unread ?? 0)} label="MESSAGES" color={C.gold} />
        </KpiGrid>
        <div style={{ fontSize: 13.5, color: C.muted, marginBottom: 16, textAlign: 'center' }}><Ico e="💰" />Revenus mensuels : <b style={{ color: C.accent }}>{mrr || '—'}</b></div>

        {data.tarifs && <TarifsSection t={data.tarifs} onEdit={changes => run(() => business.sitesTarifs(changes), '✅ Tarifs mis à jour')} />}

        {/* Nouvelle démo */}
        <Section title="➕ Nouvelle démo de site" hint={`Colle le lien Google Maps du commerce (bouton « Partager »), ou son nom + sa ville. ${getSimActor() === 'karim' ? 'Tu es prévenu quand le lien est prêt' : 'Le lien arrive sur Telegram'} en 1 à 2 minutes.`}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, padding: 15 }}>
            <input aria-label="https://maps.app.goo.gl/…  ou  Garage Atlas Oran" value={link} onChange={e => setLink(e.target.value)} placeholder="https://maps.app.goo.gl/…  ou  Garage Atlas Oran" style={input} />
            <input aria-label="Précisions (facultatif) : couleurs, ce qu'il faut mettre en avant…" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Précisions (facultatif) : couleurs, ce qu'il faut mettre en avant…" style={{ ...input, marginTop: 7 }} />
            <button disabled={!link.trim()} onClick={() => run(() => business.sitesDemo(link.trim(), notes.trim())).then(ok => { if (ok) { setLink(''); setNotes(''); } })}
              style={{ ...btn(C.blue, '#ffffff'), marginTop: 9, width: '100%', opacity: link.trim() ? 1 : 0.5 }}><Ico e="🚀" />Créer la démo</button>
          </div>
        </Section>

        {/* Démos pas encore transformées */}
        {demos.length > 0 && (
          <Section title={`🧪 Démos (${demos.length})`} hint="Le client a payé ? « Faire le vrai site » : choisis sa formule, Dzaryx fait tout, il ne restera que le nom de domaine.">
            {demos.slice(0, 20).map(d => <DemoCard key={d.slug} d={d} tarifs={data.tarifs} onCreate={(info, email, extra) => run(() => business.sitesCreate(d.name, info, email, extra))} />)}
          </Section>
        )}

        {/* Vrais sites */}
        <Section title={`🌐 Sites clients (${data.sites.length})`}>
          {data.sites.length > 3 && <div style={{ marginBottom: 9 }}><SearchPill value={q} onChange={setQ} placeholder="Chercher un site, un domaine, un e-mail…" /></div>}
          {sites.length === 0
            ? <div style={{ textAlign: 'center', padding: 24, color: C.muted, fontSize: 13.5 }}>Aucun vrai site pour l'instant. Fais une démo, puis « Faire le vrai site ».</div>
            : sites.map(s => <SiteCard key={s.id} s={s} open={open === s.id} onToggle={() => setOpen(open === s.id ? null : s.id)}
                act={(action, params, ok) => run(() => business.siteAction(s.id, action, params), ok)}
                onRead={() => run(() => business.siteMessagesRead(s.id), 'Messages marqués comme lus')} />)}
        </Section>
      </>)}

      {toast && <div style={{ position: 'fixed', left: 16, right: 16, bottom: 90, background: 'var(--dz-surface)', border: `1px solid ${C.border}`, borderRadius: 12, padding: '11px 14px', fontSize: 13.5, lineHeight: 1.4, whiteSpace: 'pre-wrap', zIndex: 50, maxHeight: '45vh', overflowY: 'auto' }} onClick={() => setToast('')}>{toast}</div>}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 15, fontWeight: 620, letterSpacing: '-0.01em', marginBottom: hint ? 3 : 9 }}><Label size={16}>{title}</Label></div>
      {hint && <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 9, lineHeight: 1.4 }}>{hint}</div>}
      {children}
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, marginTop: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 620, color: C.muted, letterSpacing: '0.04em', marginBottom: 7 }}><Label size={14}>{title}</Label></div>
      {children}
    </div>
  );
}

type CreateExtra = { pack?: string; period?: string; paid_amount?: number; country?: string };
function DemoCard({ d, tarifs, onCreate }: { d: SitesOverview['demos'][number]; tarifs?: SiteTarifs; onCreate: (info: string, email: string, extra: CreateExtra) => Promise<boolean> }) {
  const [form, setForm] = useState(false);
  const [info, setInfo] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState<'DZ' | 'FR'>('DZ');
  const [pack, setPack] = useState('');
  const [period, setPeriod] = useState<'mois' | 'an'>('mois');
  const [paid, setPaid] = useState('');
  const chosen = tarifs?.packs.find(p => p.id === pack);
  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, padding: 15, marginBottom: 7 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14.5, fontWeight: 620, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.name}</div>
          <div style={{ fontSize: 12.5, color: C.muted }}>démo du {fmtDay(d.createdAt.slice(0, 10))}</div>
        </div>
        <button onClick={() => window.open(d.url, '_blank')} style={btn('rgba(var(--dz-ink-rgb),0.063)', C.text)}>Voir</button>
        <button onClick={() => setForm(!form)} style={btn('rgba(47,91,255,0.18)', C.accent)}>{form ? 'Fermer' : 'Faire le vrai site'}</button>
      </div>
      {form && (
        <div style={{ marginTop: 10 }}>
          <textarea aria-label="Les vraies infos, même en vrac : vrai menu et prix, vraies prestations, autre téléphone, horaires… (vide = garder la démo telle quelle)" value={info} onChange={e => setInfo(e.target.value)} rows={6} placeholder="Les vraies infos, même en vrac : vrai menu et prix, vraies prestations, autre téléphone, horaires… (vide = garder la démo telle quelle)" style={{ ...input, resize: 'vertical', lineHeight: 1.45 }} />
          <input aria-label="E-mail du patron (vide = celui du démarchage)" value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="E-mail du patron (vide = celui du démarchage)" style={{ ...input, marginTop: 7 }} />
          {tarifs && (<div style={{ marginTop: 9 }}>
            <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 5 }}>Formule choisie par le client</div>
            <div style={{ display: 'flex', gap: 5, marginBottom: 6 }}>{(['DZ', 'FR'] as const).map(c => <button key={c} onClick={() => { setCountry(c); setPack(''); }} style={btn(country === c ? C.blue : 'rgba(var(--dz-ink-rgb),0.054)', country === c ? '#ffffff' : C.text)}>{c === 'DZ' ? '🇩🇿 Algérie' : '🇫🇷 France'}</button>)}</div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>{tarifs.packs.filter(p => p.country === country).map(p => <button key={p.id} onClick={() => setPack(pack === p.id ? '' : p.id)} style={btn(pack === p.id ? C.accent : 'rgba(var(--dz-ink-rgb),0.054)', pack === p.id ? '#ffffff' : C.text)}>{p.name}</button>)}</div>
            {chosen && <div style={{ fontSize: 12.5, color: C.accent, marginTop: 5 }}>{packPrice(chosen)}</div>}
            {chosen && chosen.once == null && <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>{(['mois', 'an'] as const).map(x => <button key={x} onClick={() => setPeriod(x)} style={btn(period === x ? C.blue : 'rgba(var(--dz-ink-rgb),0.054)', period === x ? '#ffffff' : C.text)}>{x === 'mois' ? 'Payé au mois' : 'Payé à l\'année'}</button>)}</div>}
            {chosen && <input aria-label={`Montant déjà reçu (vide = pas encore payé, 0 = prix normal) en ${chosen.currency}`} value={paid} onChange={e => setPaid(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder={`Montant déjà reçu (vide = pas encore payé, 0 = prix normal) en ${chosen.currency}`} style={{ ...input, marginTop: 6 }} />}
          </div>)}
          <button onClick={() => { void onCreate(info.trim(), email.trim(), chosen ? { pack: chosen.id, country, period: chosen.once != null ? 'unique' : period, ...(paid !== '' ? { paid_amount: Number(paid) } : {}) } : {}).then(ok => { if (ok) setForm(false); }); }} style={{ ...btn(C.accent, '#ffffff'), marginTop: 8, width: '100%' }}><Ico e="✅" />Créer le vrai site</button>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>Prêt en 1 à 2 min : site, abonnement, paiement et espace client. Dzaryx te prévient sur Telegram ; il ne restera que le nom de domaine.</div>
        </div>
      )}
    </div>
  );
}

type Act = (action: string, params?: Record<string, unknown>, ok?: string) => Promise<boolean>;

function SiteCard({ s, open, onToggle, act, onRead }: { s: ClientSiteRow; open: boolean; onToggle: () => void; act: Act; onRead: () => void }) {
  const b = s.billing;
  const late = b && b.late > 0;
  return (
    <div style={{ background: C.surface, border: `1px solid ${late ? 'rgba(224,48,79,0.4)' : C.border}`, borderRadius: 18, marginBottom: 8, overflow: 'hidden' }}>
      <button onClick={onToggle} style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 10, padding: '10px 12px', background: 'transparent', border: 'none', color: C.text, textAlign: 'left', cursor: 'pointer', fontFamily: C.font }}>
        {s.photo ? <img src={s.photo} alt="" style={{ width: 44, height: 44, borderRadius: 10, objectFit: 'cover', flex: '0 0 auto' }} />
          : <div style={{ width: 44, height: 44, borderRadius: 10, background: 'var(--dz-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>🌐</div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14.5, fontWeight: 620, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</div>
          <div style={{ fontSize: 12.5, color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {KIND[s.kind] ?? s.kind}{s.pack ? ` · ${s.pack.name}` : ''}{b ? ` · ${money(b.monthly, b.currency)}/mois` : ' · abonnement à régler'}{s.clientFor ? ` · client depuis ${s.clientFor}` : ''}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <Badge color={s.status === 'live' ? C.accent : C.muted}>{s.status === 'live' ? 'En ligne' : s.pausedReason === 'billing' ? 'Pause impayé' : 'En pause'}</Badge>
          {late ? <Badge color={C.red}>{b!.late} j de retard</Badge> : s.unread ? <Badge color={C.gold}>{`📨 ${s.unread}`}</Badge> : null}
        </div>
      </button>
      {open && <SiteDetail s={s} act={act} onRead={onRead} />}
    </div>
  );
}

function Badge({ color, children }: { color: string; children: React.ReactNode }) {
  return <span style={{ fontSize: 14.5, fontWeight: 620, color, border: `1px solid color-mix(in srgb, ${color} 33%, transparent)`, borderRadius: 20, padding: '3px 8px', whiteSpace: 'nowrap' }}>{children}</span>;
}

function TarifsSection({ t, onEdit }: { t: SiteTarifs; onEdit: (changes: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState<'DZ' | 'FR'>('DZ');
  const [changes, setChanges] = useState('');
  return (
    <Section title="💶 Mes tarifs FIK Sites" hint={`Ce que tu proposes aux clients. Grille du ${fmtDay(t.updatedAt)}.`}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, padding: 15 }}>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          {(['DZ', 'FR'] as const).map(c => <button key={c} onClick={() => setCountry(c)} style={btn(country === c ? C.blue : 'rgba(var(--dz-ink-rgb),0.054)', country === c ? '#ffffff' : C.text)}>{c === 'DZ' ? '🇩🇿 Algérie' : '🇫🇷 France'}</button>)}
          <span style={{ flex: 1 }} />
          <button onClick={() => setOpen(!open)} style={btn('rgba(var(--dz-ink-rgb),0.063)', C.text)}>{open ? 'Réduire' : 'Détails'}</button>
        </div>
        {t.packs.filter(p => p.country === country).map(p => (
          <div key={p.id} style={{ borderTop: `1px solid ${C.border}`, marginTop: 9, paddingTop: 9 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <b style={{ fontSize: 14.5 }}>{p.name}</b>
              <span style={{ fontSize: 13.5, color: C.accent, fontWeight: 620, textAlign: 'right' }}>{packPrice(p)}</span>
            </div>
            <div style={{ fontSize: 12.5, color: C.muted }}>{p.for}</div>
            {open && p.includes.map((x, i) => <div key={i} style={{ fontSize: 13, marginTop: 2 }}>✓ {x}</div>)}
          </div>
        ))}
        <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 9, paddingTop: 9, fontSize: 13 }}>
          {t.options.filter(o => o.country === country).map(o => <div key={o.id}><Ico e="➕" /><b>{o.name}</b>{o.monthly ? ` +${money(o.monthly, o.currency)}/mois` : ''}{o.once ? ` ${money(o.once, o.currency)}` : ''} <span style={{ color: C.muted }}>— {o.note}</span></div>)}
          <div style={{ color: C.gold, marginTop: 6 }}><Ico e="🎁" />{t.offers[country]}</div>
        </div>
        {open && (<div style={{ marginTop: 10 }}>
          <input aria-label="Changer un prix : « passe le Pro France à 45 € »" value={changes} onChange={e => setChanges(e.target.value)} placeholder="Changer un prix : « passe le Pro France à 45 € »" style={input} />
          <button disabled={!changes.trim()} onClick={() => { void onEdit(changes.trim()).then(ok => { if (ok) setChanges(''); }); }} style={{ ...btn(C.blue, '#ffffff'), marginTop: 7, width: '100%', opacity: changes.trim() ? 1 : 0.5 }}>Mettre à jour les tarifs</button>
        </div>)}
      </div>
    </Section>
  );
}

function ClientFile({ s, act }: { s: ClientSiteRow; act: Act }) {
  const c = s.contact;
  const cur = s.billing?.currency ?? '';
  return (
    <Block title="👤 FICHE CLIENT">
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px', fontSize: 13.5 }}>
        {c?.name && <><span style={{ color: C.muted }}>Contact</span><span>{c.name}</span></>}
        {c?.phone && <><span style={{ color: C.muted }}>Téléphone</span><a href={`tel:${c.phone.replace(/\s/g, '')}`} style={{ color: C.blue }}>{c.phone}</a></>}
        {(c?.email || s.account) && <><span style={{ color: C.muted }}>E-mail</span><a href={`mailto:${c?.email ?? s.account}`} style={{ color: C.blue, wordBreak: 'break-all' }}>{c?.email ?? s.account}</a></>}
        {s.address && <><span style={{ color: C.muted }}>Adresse</span><span>{s.address}</span></>}
        {s.clientSince && <><span style={{ color: C.muted }}>Client depuis</span><span><b>{s.clientFor}</b> (le {fmtDay(s.clientSince)})</span></>}
        <span style={{ color: C.muted }}>Formule</span><span>{s.pack ? `${s.pack.name} · ${PERIOD[s.pack.period]}` : 'pas encore choisie'}</span>
        <span style={{ color: C.muted }}>Il paie</span><span>{s.billing ? (s.pack?.period === 'unique' ? `${money(s.billing.monthly * 12, cur)}/an (hébergement)` : `${money(s.billing.monthly, cur)}/mois`) : '—'}</span>
        <span style={{ color: C.muted }}>Total payé</span><span style={{ color: C.accent, fontWeight: 620 }}>{money(s.totalPaid ?? 0, cur)}</span>
        <span style={{ color: C.muted }}>Services</span><span>{s.services?.length ? s.services.join(' · ') : '—'}</span>
      </div>
      <PackChanger s={s} act={act} />
    </Block>
  );
}

function PackChanger({ s, act }: { s: ClientSiteRow; act: Act }) {
  const [open, setOpen] = useState(false);
  const [pack, setPack] = useState(s.pack?.name.toLowerCase() ?? '');
  const [period, setPeriod] = useState<'mois' | 'an'>(s.pack?.period === 'an' ? 'an' : 'mois');
  if (!open) return <button onClick={() => setOpen(true)} style={{ ...btn('rgba(var(--dz-ink-rgb),0.063)', C.text), marginTop: 8 }}>{s.pack ? 'Changer de formule' : 'Choisir sa formule'}</button>;
  return (
    <div style={{ marginTop: 8, display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
      {['vitrine', 'pro', 'unique'].map(p => <button key={p} onClick={() => setPack(p)} style={btn(pack === p ? C.accent : 'rgba(var(--dz-ink-rgb),0.054)', pack === p ? '#ffffff' : C.text)}>{p === 'unique' ? 'Achat unique' : p[0]!.toUpperCase() + p.slice(1)}</button>)}
      {pack !== 'unique' && (['mois', 'an'] as const).map(x => <button key={x} onClick={() => setPeriod(x)} style={btn(period === x ? C.blue : 'rgba(var(--dz-ink-rgb),0.054)', period === x ? '#ffffff' : C.text)}>{x === 'mois' ? 'Au mois' : 'À l\'année'}</button>)}
      <button disabled={!pack} onClick={() => { void act('pack', { pack, period: pack === 'unique' ? 'unique' : period }).then(ok => { if (ok) setOpen(false); }); }} style={btn(C.accent, '#ffffff')}>Valider</button>
    </div>
  );
}

function SiteDetail({ s, act, onRead }: { s: ClientSiteRow; act: Act; onRead: () => void }) {
  const copy = (t: string) => { void navigator.clipboard?.writeText(t); };
  return (
    <div style={{ padding: '0 12px 12px', fontSize: 13.5, lineHeight: 1.5 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button onClick={() => window.open(s.url, '_blank')} style={btn('rgba(var(--dz-ink-rgb),0.16)', C.blue)}><Ico e="🌐" />Voir le site</button>
        <button onClick={() => window.open(s.adminUrl, '_blank')} style={btn('rgba(var(--dz-ink-rgb),0.063)', C.text)}><Ico e="🔧" />Espace client</button>
        <button onClick={() => copy(s.adminUrl)} style={btn('rgba(var(--dz-ink-rgb),0.063)', C.text)}><Ico e="📋" />Lien espace client</button>
        <OpenAsMe s={s} />
      </div>
      <ClientFile s={s} act={act} />
      <BillingBlock s={s} act={act} />
      <MessagesBlock s={s} onRead={onRead} />
      <EditBlock s={s} act={act} />
      <DomainBlock s={s} act={act} />
      <AccountBlock s={s} act={act} />
      {s.invented.length > 0 && (
        <Block title="✏️ ENCORE INVENTÉ (À REMPLACER)">
          {s.invented.map((t, i) => <div key={i} style={{ color: C.gold }}>• {t}</div>)}
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 4 }}>Donne les vraies infos dans « Modifier le site ».</div>
        </Block>
      )}
      <Block title="ÉTAT DU SITE">
        <div style={{ color: C.muted, fontSize: 12.5, marginBottom: 7 }}>Créé le {fmtDay(s.createdAt.slice(0, 10))} · modifié le {fmtAt(s.updatedAt)}</div>
        {s.status === 'live'
          ? <ConfirmButton label="⏸️ Mettre en pause" confirm="Oui, mettre en pause" color={C.red} onGo={() => act('pause')} />
          : <button onClick={() => act('resume')} style={btn('rgba(47,91,255,0.18)', C.accent)}><Ico e="▶️" />Remettre en ligne</button>}
        {/* 29/11 (Kouider : « je dois pouvoir le supprimer aussi ») */}
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
          <ConfirmButton label="🗑️ Supprimer le site" confirm="Oui, supprimer définitivement" color={C.red} onGo={() => { void act('delete', { confirm: true }); }} />
          <div style={{ color: C.muted, fontSize: 12.5, marginTop: 6 }}>Le site n'est plus en ligne, l'espace du patron est fermé et ses photos sont effacées. La fiche (paiements, contact) est gardée de côté.</div>
        </div>
      </Block>
    </div>
  );
}

function ConfirmButton({ label, confirm, color, onGo }: { label: string; confirm: string; color: string; onGo: () => void }) {
  const [sure, setSure] = useState(false);
  return sure
    ? <span style={{ display: 'inline-flex', gap: 6 }}><button onClick={() => { setSure(false); onGo(); }} style={btn(color, '#0c0e1a')}>{confirm}</button><button onClick={() => setSure(false)} style={btn('rgba(var(--dz-ink-rgb),0.063)', C.muted)}>Annuler</button></span>
    : <button onClick={() => setSure(true)} style={btn(`color-mix(in srgb, ${color} 15%, transparent)`, color)}>{label}</button>;
}

function BillingBlock({ s, act }: { s: ClientSiteRow; act: Act }) {
  const b = s.billing;
  const [edit, setEdit] = useState(!b);
  const [monthly, setMonthly] = useState(b ? String(b.monthly) : '');
  const [currency, setCurrency] = useState(b?.currency ?? 'DA');
  const [paidUntil, setPaidUntil] = useState(b?.paidUntil ?? '');
  const [autoPause, setAutoPause] = useState(b?.autoPause ?? false);
  const [grace, setGrace] = useState(String(b?.graceDays ?? 10));
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [payOpen, setPayOpen] = useState(false);
  return (
    <Block title="💳 ABONNEMENT">
      {b && !edit && (<>
        <div>{money(b.monthly, b.currency)} / mois · payé jusqu'au <b>{fmtDay(b.paidUntil)}</b></div>
        <div style={{ color: b.late > 0 ? C.red : b.late >= -7 ? C.gold : C.accent, fontWeight: 620 }}>
          {b.late > 0 ? `⏰ ${b.late} jour${b.late > 1 ? 's' : ''} de retard` : b.late === 0 ? 'À payer aujourd\'hui' : b.late >= -7 ? `À payer dans ${-b.late} jour${-b.late > 1 ? 's' : ''}` : '✅ À jour'}
        </div>
        <div style={{ color: C.muted, fontSize: 12.5 }}>Pause automatique : {b.autoPause ? `oui, après ${b.graceDays} jours de retard` : 'non (Dzaryx te prévient seulement)'}</div>
        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          <button onClick={() => setPayOpen(!payOpen)} style={btn(C.accent, '#ffffff')}><Ico e="💰" />Paiement reçu</button>
          <button onClick={() => setEdit(true)} style={btn('rgba(var(--dz-ink-rgb),0.063)', C.text)}>Modifier</button>
        </div>
        {payOpen && (
          <div style={{ marginTop: 9, background: 'rgba(var(--dz-ink-rgb),0.022)', borderRadius: 10, padding: 10 }}>
            <div style={{ display: 'flex', gap: 5, marginBottom: 7 }}>
              {[1, 3, 6, 12].map(m => <button key={m} onClick={() => setMonths(m)} style={{ ...btn(months === m ? C.accent : 'rgba(var(--dz-ink-rgb),0.054)', months === m ? '#ffffff' : C.text), flex: 1 }}>{m} mois</button>)}
            </div>
            <input aria-label={`Montant reçu (par défaut ${money(b.monthly * months, b.currency)})`} value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" placeholder={`Montant reçu (par défaut ${money(b.monthly * months, b.currency)})`} style={input} />
            <input aria-label="Comment : espèces, BaridiMob, virement…" value={note} onChange={e => setNote(e.target.value)} placeholder="Comment : espèces, BaridiMob, virement…" style={{ ...input, marginTop: 6 }} />
            <button onClick={() => { void act('paid', { months, ...(amount ? { amount: Number(amount) } : {}), note }).then(ok => { if (ok) { setPayOpen(false); setAmount(''); setNote(''); } }); }}
              style={{ ...btn(C.accent, '#ffffff'), marginTop: 8, width: '100%' }}>Noter le paiement</button>
          </div>
        )}
        {b.payments.length > 0 && (
          <details style={{ marginTop: 8 }}><summary style={{ cursor: 'pointer', color: C.muted, fontSize: 12.5 }}>Historique ({b.payments.length})</summary>
            {b.payments.slice(0, 24).map((p, i) => <div key={i} style={{ fontSize: 12.5, color: C.muted }}>{fmtAt(p.at)} · {money(p.amount, b.currency)} · {p.months} mois{p.note ? ` · ${p.note}` : ''}</div>)}
          </details>
        )}
      </>)}
      {edit && (
        <div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input aria-label="Prix par mois" value={monthly} onChange={e => setMonthly(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" placeholder="Prix par mois" style={{ ...input, flex: 2 }} />
            <input aria-label="DA" value={currency} onChange={e => setCurrency(e.target.value)} placeholder="DA" style={{ ...input, flex: 1 }} />
          </div>
          <label style={{ display: 'block', fontSize: 12.5, color: C.muted, margin: '7px 0 3px' }}>Payé jusqu'au (vide = aujourd'hui)</label>
          <input type="date" value={paidUntil} onChange={e => setPaidUntil(e.target.value)} style={input} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13.5 }}>
            <input type="checkbox" checked={autoPause} onChange={e => setAutoPause(e.target.checked)} /> Mettre le site en pause tout seul en cas d'impayé
          </label>
          {autoPause && <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 13.5 }}>après <input value={grace} onChange={e => setGrace(e.target.value.replace(/\D/g, ''))} inputMode="numeric" style={{ ...input, width: 60 }} /> jours de retard</div>}
          <div style={{ display: 'flex', gap: 6, marginTop: 9 }}>
            <button disabled={!monthly} onClick={() => { void act('billing', { monthly: Number(monthly), currency: currency.trim() || 'DA', ...(paidUntil ? { paid_until: paidUntil } : {}), auto_pause: autoPause, grace_days: Number(grace) || 10 }).then(ok => { if (ok) setEdit(false); }); }}
              style={{ ...btn(C.accent, '#ffffff'), flex: 1, opacity: monthly ? 1 : 0.5 }}>Enregistrer</button>
            {b && <button onClick={() => setEdit(false)} style={btn('rgba(var(--dz-ink-rgb),0.063)', C.muted)}>Annuler</button>}
          </div>
        </div>
      )}
    </Block>
  );
}

function MessagesBlock({ s, onRead }: { s: ClientSiteRow; onRead: () => void }) {
  return (
    <Block title={`📨 RÉSERVATIONS ET MESSAGES (${s.messages.length})`}>
      {s.messages.length === 0 ? <div style={{ color: C.muted, fontSize: 13 }}>Aucun message reçu par le formulaire du site.</div> : (<>
        {s.messages.slice(0, 8).map((m: SiteMessage) => (
          <div key={m.id} style={{ background: m.read ? 'rgba(var(--dz-ink-rgb),0.022)' : 'rgba(184,110,0,0.08)', border: `1px solid ${m.read ? C.border : 'rgba(184,110,0,0.35)'}`, borderRadius: 10, padding: 9, marginBottom: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>{MSG_KIND[m.mode]} · {m.name}</b><span style={{ color: C.muted, fontSize: 12.5 }}>{fmtAt(m.at)}</span></div>
            {m.date && <div>📅 {fmtDay(m.date)}{m.time ? ` à ${m.time}` : ''}{m.people ? ` · ${m.people} pers.` : ''}</div>}
            <div>📞 <a href={`tel:${m.phone.replace(/\s/g, '')}`} style={{ color: C.blue }}>{m.phone}</a>{m.email ? <> · ✉️ <a href={`mailto:${m.email}`} style={{ color: C.blue }}>{m.email}</a></> : null}</div>
            {m.message && <div style={{ color: 'var(--dz-text)', whiteSpace: 'pre-wrap', marginTop: 3 }}>{m.message}</div>}
          </div>
        ))}
        {s.unread > 0 && <button onClick={onRead} style={btn('rgba(var(--dz-ink-rgb),0.063)', C.text)}>Tout marquer comme lu ({s.unread})</button>}
      </>)}
      <NotifyForm s={s} />
    </Block>
  );
}

function NotifyForm({ s }: { s: ClientSiteRow }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(s.notify.email ?? '');
  const [copy, setCopy] = useState(s.notify.kouider);
  const [msg, setMsg] = useState('');
  const save = async () => {
    try { setMsg((await business.siteAction(s.id, 'notify', { notify_email: email.trim(), copy_kouider: copy })).message); } catch (e) { setMsg(`❌ ${errText(e)}`); }
  };
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ fontSize: 12.5, color: C.muted }}>Envoyés par e-mail à {s.notify.email ?? s.account ?? 'personne (ajoute un e-mail)'}{s.notify.kouider ? ' + copie pour toi sur Telegram' : ''}. <button onClick={() => setOpen(!open)} style={{ ...btn('transparent', C.blue), padding: 0, fontSize: 12.5 }}>{open ? 'Fermer' : 'Changer'}</button></div>
      {open && (
        <div style={{ marginTop: 6 }}>
          <input aria-label={`E-mail qui reçoit les messages (défaut : ${s.account ?? 'e-mail du compte'})`} value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder={`E-mail qui reçoit les messages (défaut : ${s.account ?? 'e-mail du compte'})`} style={input} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 13.5 }}><input type="checkbox" checked={copy} onChange={e => setCopy(e.target.checked)} /> Me mettre en copie sur Telegram</label>
          <button onClick={() => { void save(); }} style={{ ...btn('rgba(var(--dz-ink-rgb),0.072)', C.text), marginTop: 6 }}>Enregistrer</button>
          {msg && <div style={{ fontSize: 12.5, marginTop: 5 }}>{msg}</div>}
        </div>
      )}
    </div>
  );
}

function EditBlock({ s, act }: { s: ClientSiteRow; act: Act }) {
  const [changes, setChanges] = useState('');
  return (
    <Block title="✍️ MODIFIER LE SITE">
      <textarea aria-label="Ex. « change les horaires du samedi : 10h – 22h », « ajoute la pizza 4 fromages à 900 DA », « voici le vrai menu : … »" value={changes} onChange={e => setChanges(e.target.value)} rows={3} placeholder="Ex. « change les horaires du samedi : 10h – 22h », « ajoute la pizza 4 fromages à 900 DA », « voici le vrai menu : … »" style={{ ...input, resize: 'vertical', lineHeight: 1.45 }} />
      <button disabled={!changes.trim()} onClick={() => { void act('edit', { changes: changes.trim() }).then(ok => { if (ok) setChanges(''); }); }}
        style={{ ...btn('rgba(var(--dz-ink-rgb),0.16)', C.blue), marginTop: 7, opacity: changes.trim() ? 1 : 0.5 }}>Envoyer à Dzaryx</button>
      <div style={{ fontSize: 12.5, color: C.muted, marginTop: 4 }}>Dzaryx modifie et remet en ligne en moins d'une minute (confirmation sur Telegram). Le patron peut aussi tout changer lui-même dans son espace client.</div>
    </Block>
  );
}

// Ouvre l'espace client du patron sans son mot de passe (session FIK de 2 h, le patron reste connecté).
function OpenAsMe({ s }: { s: ClientSiteRow }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    const w = window.open('', '_blank');   // ouvert tout de suite, sinon iOS bloque la fenêtre après l'attente
    setBusy(true); setErr('');
    try {
      const { url } = await business.siteOpenAdmin(s.id);
      if (w) w.location.href = url; else window.location.href = url;
    } catch (e) { w?.close(); setErr(errText(e)); }
    finally { setBusy(false); }
  };
  return (<>
    <button disabled={busy} onClick={() => { void go(); }} style={{ ...btn('rgba(47,91,255,0.16)', C.accent), opacity: busy ? 0.6 : 1 }}>{busy ? '⏳ Ouverture…' : '🔓 Ouvrir son espace (moi)'}</button>
    {err && <div style={{ width: '100%', color: C.red, fontSize: 12.5 }}>❌ {err}</div>}
  </>);
}

function CopyLine({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--dz-surface)', border: `1px solid ${C.border}`, borderRadius: 9, padding: '6px 6px 6px 10px', marginTop: 5 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14.5, color: C.muted }}>{label}</div>
        <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13.5, wordBreak: 'break-all' }}>{value}</div>
      </div>
      <button onClick={() => { void navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}
        style={{ ...btn(done ? 'rgba(47,91,255,0.2)' : 'rgba(var(--dz-ink-rgb),0.16)', done ? C.accent : C.blue), flex: '0 0 auto' }}>{done ? '✓ Copié' : 'Copier'}</button>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 9, marginTop: 10 }}>
      <div style={{ flex: '0 0 22px', height: 22, borderRadius: 11, background: 'rgba(var(--dz-ink-rgb),0.12)', color: C.blue, fontSize: 12.5, fontWeight: 620, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 620 }}>{title}</div>
        {children && <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>{children}</div>}
      </div>
    </div>
  );
}

function DomainBlock({ s, act }: { s: ClientSiteRow; act: Act }) {
  const [domain, setDomain] = useState('');
  const [sent, setSent] = useState(false);
  const d = s.domain;
  const name = d?.name ?? (domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '') || 'son-domaine.com');
  const t = s.dnsTarget;
  // Message tout prêt si c'est le patron (ou son informaticien) qui règle le DNS chez son vendeur.
  const clientMsg = `Bonjour, pour que votre site s'affiche sur ${name}, il faut régler 2 lignes dans la « zone DNS » du domaine (chez OVH, GoDaddy, Hostinger…) :\n\n` +
    `1) Type A — Nom : @ (ou vide) — Valeur : ${t.a}\n2) Type CNAME — Nom : www — Valeur : ${t.cname}\n\n` +
    `Supprimez les autres lignes A, AAAA ou CNAME qui ont le nom @ ou www. C'est actif en quelques minutes à 24 h. Merci ! — FIK Conciergerie`;
  const copyMsg = () => { void navigator.clipboard?.writeText(clientMsg); setSent(true); setTimeout(() => setSent(false), 1500); };
  const dnsSteps = (
    <>
      <Step n={3} title="Régler le DNS chez le vendeur du domaine">
        Connecte-toi au compte du client (OVH, GoDaddy, Hostinger…) → le domaine → <b style={{ color: C.text }}>Zone DNS</b> (ou « Gérer le DNS »). Ajoute ou modifie ces 2 lignes :
      </Step>
      <div style={{ marginLeft: 31 }}>
        <div style={{ fontSize: 12.5, fontWeight: 620, marginTop: 7 }}>Ligne 1 — type <span style={{ color: C.blue }}>A</span></div>
        <CopyLine label="Nom / Hôte (chez OVH : laisser vide)" value="@" />
        <CopyLine label="Valeur / Pointe vers" value={t.a} />
        <div style={{ fontSize: 12.5, fontWeight: 620, marginTop: 9 }}>Ligne 2 — type <span style={{ color: C.blue }}>CNAME</span></div>
        <CopyLine label="Nom / Hôte" value="www" />
        <CopyLine label="Valeur / Cible" value={t.cname} />
        <div style={{ fontSize: 12.5, color: C.gold, marginTop: 7 }}><Ico e="⚠️" />Supprime les autres lignes A, AAAA ou CNAME qui ont le nom « @ » ou « www » (souvent une page « parking » du vendeur). Ne touche pas aux lignes MX (les e-mails).</div>
        <button onClick={copyMsg} style={{ ...btn(sent ? 'rgba(47,91,255,0.2)' : 'rgba(var(--dz-ink-rgb),0.063)', sent ? C.accent : C.text), marginTop: 8 }}>{sent ? '✓ Message copié' : '💬 Copier le message pour le client'}</button>
        <div style={{ fontSize: 12.5, color: C.muted, marginTop: 3 }}>Si c'est lui (ou son informaticien) qui fait le réglage : colle ce message sur WhatsApp, tout y est.</div>
      </div>
      <Step n={4} title="Attendre que ça devienne actif">
        De quelques minutes à 24 h. Dzaryx vérifie chaque jour et te prévient sur Telegram quand le site s'ouvre sur {name} avec le cadenas https.
      </Step>
    </>
  );
  return (
    <Block title="🔗 NOM DE DOMAINE">
      {!d ? (<>
        <div style={{ color: C.muted, fontSize: 13 }}>Adresse actuelle : {s.netlifyUrl.replace(/^https:\/\//, '')}. Pour avoir son propre nom (ex. restaurant-pralin.com) :</div>
        <Step n={1} title="Le client achète son domaine">
          Chez OVH, Hostinger, GoDaddy ou Namecheap, à son nom (environ 10 à 15 € par an pour un .com, à renouveler chaque année). Le mieux : qu'il te donne l'accès à ce compte, sinon il fera l'étape 3 avec ton message.
        </Step>
        <Step n={2} title="Brancher le domaine ici" />
        <div style={{ display: 'flex', gap: 6, marginTop: 6, marginLeft: 31 }}>
          <input aria-label="restaurant-pralin.com" value={domain} onChange={e => setDomain(e.target.value)} placeholder="restaurant-pralin.com" style={{ ...input, flex: 1 }} autoCapitalize="none" autoCorrect="off" />
          <button disabled={!domain.trim()} onClick={() => { void act('domain', { domain: domain.trim() }).then(ok => { if (ok) setDomain(''); }); }} style={{ ...btn('rgba(var(--dz-ink-rgb),0.16)', C.blue), opacity: domain.trim() ? 1 : 0.5 }}>Brancher</button>
        </div>
        {dnsSteps}
      </>) : (<>
        <div><b>{d.name}</b> · {d.status === 'active' ? <span style={{ color: C.accent }}><Ico e="✅" />actif (https)</span> : <span style={{ color: C.gold }}><Ico e="⏳" />en attente du DNS</span>}</div>
        {d.status === 'pending' && <>
          <Step n={1} title="Domaine acheté" />
          <Step n={2} title={`Branché sur le site ✓`} />
          {dnsSteps}
        </>}
        {d.checkedAt && <div style={{ fontSize: 12.5, color: C.muted, marginTop: 8 }}>Dernière vérification : {fmtAt(d.checkedAt)}</div>}
        <div style={{ display: 'flex', gap: 6, marginTop: 7 }}>
          {d.status === 'pending' && <button onClick={() => { void act('domain_check'); }} style={btn('rgba(var(--dz-ink-rgb),0.16)', C.blue)}><Ico e="🔄" />Vérifier maintenant</button>}
          <ConfirmButton label="Retirer" confirm="Oui, retirer le domaine" color={C.red} onGo={() => { void act('domain_remove'); }} />
        </div>
      </>)}
    </Block>
  );
}

function AccountBlock({ s, act }: { s: ClientSiteRow; act: Act }) {
  const [email, setEmail] = useState(s.account ?? s.contact?.email ?? '');
  const [open, setOpen] = useState(false);
  const [mail, setMail] = useState(true);
  return (
    <Block title="🔑 QUI A ACCÈS À L'ESPACE ADMIN">
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 10px', fontSize: 13.5 }}>
        <span style={{ color: C.muted }}>Toi</span><span style={{ color: C.accent }}><Ico e="✅" />toujours (bouton « Ouvrir son espace »)</span>
        <span style={{ color: C.muted }}>Le patron</span>
        <span style={{ color: s.account ? C.accent : C.gold }}>{s.account ? `✅ ${s.account}` : '⛔ pas d\'accès'}</span>
      </div>
      {!open && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        <button onClick={() => setOpen(true)} style={btn(s.account ? 'rgba(var(--dz-ink-rgb),0.063)' : C.accent, s.account ? C.text : '#ffffff')}>{s.account ? 'Nouveau mot de passe / autre e-mail' : 'Donner l\'accès au patron'}</button>
        {s.account && <ConfirmButton label="⛔ Couper son accès" confirm="Oui, couper" color={C.red} onGo={() => act('account_off')} />}
      </div>}
      {open && (<div style={{ marginTop: 8 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <input aria-label="E-mail du patron" value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="E-mail du patron" style={{ ...input, flex: 1 }} />
          <button disabled={!email.trim()} onClick={() => { void act('account', { client_email: email.trim(), send_to_client: mail }).then(ok => { if (ok) setOpen(false); }); }} style={{ ...btn(C.accent, '#ffffff'), opacity: email.trim() ? 1 : 0.5 }}>Valider</button>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, marginTop: 7, color: C.text }}>
          <input type="checkbox" checked={mail} onChange={e => setMail(e.target.checked)} /> Lui envoyer ses accès par e-mail
        </label>
        <button onClick={() => setOpen(false)} style={{ ...btn('rgba(var(--dz-ink-rgb),0.063)', C.muted), marginTop: 6 }}>Annuler</button>
      </div>)}
      <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>Le mot de passe arrive toujours sur ton Telegram. Changer le mot de passe ou couper l'accès déconnecte le patron tout de suite.</div>
    </Block>
  );
}
