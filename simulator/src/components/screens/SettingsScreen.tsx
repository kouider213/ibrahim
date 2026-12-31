import { askOk } from '../ui/Dialog.tsx';
import { askChoice } from '../ui/Dialog.tsx';
import { useState, useEffect } from 'react';
import { T, PageHeader, glass, tone, Toggle, inputStyle, btnStyle, Sheet } from '../ui/Kit.tsx';
import { getThemeMode, setThemeMode, type ThemeMode } from '../../services/theme.ts';
import { business, setSimActor, getSimActor, registerWebPush, notifStatus, changePassword, apiFetch, setAssoc, getAssoc } from '../../services/api.ts';
import { useAssoc } from '../useAssoc.ts';
import { AssocScope } from '../AssocShare.tsx';
import CapacitesScreen from './CapacitesScreen.tsx';
import { Icon } from '../ui/Icon.tsx';

interface StoredLocation { lat: number; lng: number; city?: string; country: string; updated_at: string; }

interface Job { name: string; cron: string; next: number | null; }
interface NexusInfo {
  nexus_online?: boolean; connected?: boolean;
  hostname?: string; cpu_percent?: number;
  ram_used_mb?: number; ram_total_mb?: number;
  uptime_s?: number; latency_ms?: number;
  os?: string;
}

const RULES = [
  { id: 1, rule: 'Acompte minimum 30% à la réservation pour les nouveaux clients', cat: 'BUSINESS',   priority: 9, col: '#e0304f' },
  { id: 2, rule: 'Vérifier disponibilité voiture avant de confirmer une résa',      cat: 'BUSINESS',   priority: 10, col: '#e0304f' },
  { id: 3, rule: 'Profit = (client_price - owner_price) × nb_jours. Jamais catalogue.', cat: 'PRICING', priority: 10, col: '#b86e00' },
  { id: 4, rule: 'Kouider préfère les réponses courtes et directes',                cat: 'COMM',       priority: 7, col: '#2f5bff' },
  { id: 5, rule: 'Houari gère les opérations terrain à Oran directement',           cat: 'OPÉRATIONS', priority: 8, col: '#7a3cff' },
  { id: 6, rule: 'Houari préfère le darija oranais pour communiquer',               cat: 'COMM',       priority: 9, col: '#7a3cff' },
];

const ACTORS = [
  { id: 'kouider' as const, label: 'KOUIDER', role: 'Gérant principal', col: '#2f5bff', icon: 'K' },
  { id: 'houari'  as const, label: 'HOUARI',  role: 'Propriétaire',     col: '#7a3cff', icon: 'H' },
];

export default function SettingsScreen() {
  const [actor, setActorLocal] = useState<'kouider' | 'houari' | 'karim'>(getSimActor());
  const assoc = useAssoc();   // 30/11 : nom de l'associé
  const [health, setHealth]    = useState<{ status: string; uptime?: number } | null>(null);
  const [nexus, setNexus]      = useState<NexusInfo | null>(null);
  const [jobs, setJobs]        = useState<Job[]>([]);
  const [loadingH, setLH]      = useState(false);
  const [triggering, setTrig]  = useState<string | null>(null);
  const [clearing, setClear]   = useState(false);
  const [showCaps, setShowCaps] = useState(false);
  const [msg, setMsg]          = useState('');
  const [locData, setLocData]  = useState<StoredLocation | null>(null);
  const [locLoading, setLocL]  = useState(false);

  const checkHealth = async () => {
    setLH(true);
    const [h, n] = await Promise.all([
      business.health().catch(() => ({ status: 'error' })),
      business.nexus().catch(() => ({ connected: false })),
    ]);
    setHealth(h); setNexus(n); setLH(false);
  };

  const loadJobs = async () => {
    try { setJobs((await business.fetchJobs()).jobs ?? []); } catch { setJobs([]); }
  };

  const loadLocation = async () => {
    try {
      const r = await business.getMyLocation();
      setLocData(r.location);
    } catch { setLocData(null); }
  };

  // silent = détection auto en arrière-plan (pas de toast ni spinner).
  const shareLocation = (silent = false) => {
    if (!navigator.geolocation) { if (!silent) setMsg('❌ Géolocalisation non supportée'); return; }
    if (!silent) setLocL(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const r = await business.shareLocation(pos.coords.latitude, pos.coords.longitude);
          setLocData(r.location);
          if (!silent) { const city = r.location.city ?? r.location.country; setMsg(`✅ Position partagée — ${city}`); }
        } catch { if (!silent) setMsg('❌ Erreur partage position'); }
        setLocL(false);
        if (!silent) setTimeout(() => setMsg(''), 3000);
      },
      () => { if (!silent) { setMsg('❌ Permission refusée ou timeout'); setTimeout(() => setMsg(''), 3000); } setLocL(false); },
      { timeout: 10000, enableHighAccuracy: false },
    );
  };

  useEffect(() => { void checkHealth(); if (getSimActor() !== 'karim') { void loadJobs(); void loadLocation(); } }, []);

  // Détection GPS AUTOMATIQUE : si la permission est déjà accordée, on rafraîchit
  // la position en silence à l'ouverture (plus besoin de cliquer à chaque fois).
  // Le fuseau horaire des rappels suit déjà le device via l'en-tête X-Timezone.
  useEffect(() => {
    if (!navigator.geolocation || getSimActor() === 'karim') return;   // 29/11 : jamais la position de l'associé dans celle de Kouider
    const np = navigator.permissions;
    if (!np?.query) { shareLocation(true); return; } // pas d'API permissions → tente quand même
    np.query({ name: 'geolocation' as PermissionName })
      .then(p => { if (p.state === 'granted') shareLocation(true); })
      .catch(() => {});
  }, []);

  const selectActor = (id: 'kouider' | 'houari') => {
    setActorLocal(id); setSimActor(id);
    setMsg(`ACTEUR → ${id.toUpperCase()}`);
    setTimeout(() => setMsg(''), 2000);
  };

  const triggerJob = async (name: string) => {
    setTrig(name);
    const ok = await business.triggerJob(name).catch(() => false);
    setMsg(ok ? `✅ "${name}" déclenché` : `❌ Erreur: "${name}"`);
    setTimeout(() => setMsg(''), 3000);
    setTrig(null);
  };

  const clearCache = async () => {
    setClear(true);
    try { const r = await business.clearCache(); setMsg(`✅ Cache vidé (${r.deleted ?? 0} clés)`); }
    catch { setMsg('❌ Erreur cache'); }
    setTimeout(() => setMsg(''), 3000);
    setClear(false);
  };

  const fmtUptime = (s?: number) => {
    if (!s) return '—';
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return `${h}h${m}m`;
  };

  const fmtNext = (next: number | null) => {
    if (!next) return '—';
    try { return new Date(next).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); }
    catch { return '—'; }
  };

  const apiOk   = health?.status === 'ok';
  const nexusOk = nexus?.nexus_online ?? nexus?.connected ?? false;

  const fmtRam = (used?: number, total?: number) => {
    if (!used) return '—';
    return total ? `${Math.round(used / 1024)}/${Math.round(total / 1024)}GB` : `${Math.round(used / 1024)}GB`;
  };

  const [version, setVersion] = useState('');
  const [openSec, setOpenSec] = useState<string | null>(null);
  useEffect(() => {
    fetch(`${((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL) ?? "/ibrahim/"}sw.js`, { cache: 'no-store' }).then(r => r.text())
      .then(t => { const m = /dzaryx-(v\d+)/.exec(t); if (m) setVersion(m[1]!); }).catch(() => {});
  }, []);
  const toggleSec = (k: string) => setOpenSec(o => o === k ? null : k);
  const flag = locData ? (locData.country === 'Algeria' ? '🇩🇿' : locData.country === 'Belgium' ? '🇧🇪' : locData.country === 'France' ? '🇫🇷' : '') : '';

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: T.bg, color: T.text, fontFamily: T.font, position: 'relative', overflow: 'hidden' }}>
      <PageHeader eyebrow="Configuration" title="Réglages" subtitle={msg || undefined} />
      <div className="dz-scroll" style={{ flex: 1, overflowY: 'auto', padding: '4px 16px 130px' }}>
      <div className="dz-in" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>

        {/* Carte profil */}
        <div style={{ ...glass(T.accent2), borderRadius: 24, padding: 16, display: 'flex', alignItems: 'center', gap: 14, position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', right: -50, top: -60, width: 170, height: 170, borderRadius: '50%', background: T.grad, opacity: 0.2, filter: 'blur(28px)' }} />
          <div style={{ width: 58, height: 58, borderRadius: 20, background: T.grad, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontFamily: T.display, fontSize: 24, fontWeight: 620, letterSpacing: '-0.04em', flexShrink: 0, boxShadow: '0 10px 30px -10px rgba(139,92,246,0.7)' }}>{actor === 'houari' ? 'H' : actor === 'karim' ? assoc.name.slice(0, 2) : 'K'}</div>
          <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
            <div style={{ fontFamily: T.display, fontSize: 20, fontWeight: 650, letterSpacing: '-0.03em' }}>{actor === 'houari' ? 'Houari' : actor === 'karim' ? assoc.name : 'Kouider'}</div>
            <div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>{actor === 'kouider' ? 'Gérant' : actor === 'karim' ? 'Associé' : 'Partenaire'} · FIK Conciergerie</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              <Pill ok={apiOk} label={health ? (apiOk ? 'Dzaryx en ligne' : 'Serveur injoignable') : 'Vérification…'} />
              {version && <span style={{ fontFamily: T.mono, fontSize: 11, color: T.muted, padding: '3px 8px', borderRadius: 8, background: 'var(--dz-track)' }}>{version}</span>}
            </div>
          </div>
        </div>


        {actor !== 'karim' ? <NotifPrefs /> : <Group title="Notifications"><Item icon="bell" hue="#3d6bff" title="Mes notifications" sub="Les activer, choisir lesquelles, revoir les dernières" onClick={() => window.dispatchEvent(new CustomEvent('dz:go', { detail: 'notifs' }))} /></Group>}

        {(actor === 'karim' || assoc.active) && <Group title="Aide">
          <Item icon="bulb" hue="#8b5cf6" title={actor === 'karim' ? 'Revoir la visite guidée' : `Visite guidée (celle de ${assoc.name})`} sub="Chaque bouton de l'app expliqué, étape par étape" onClick={() => window.dispatchEvent(new Event('dz:tour'))} />
        </Group>}

        {actor === 'kouider' && <AssociateAccess />}

        <Group title="Compte & sécurité">
          <SecurityPanel open={openSec === 'sec'} onToggle={() => toggleSec('sec')} devOpen={openSec === 'dev'} onDevToggle={() => toggleSec('dev')} />
        </Group>

        {actor !== 'karim' && <>
        <Group title="Position" foot="Sert à calculer tes trajets et l'heure de départ pour les livraisons. Mise à jour automatique à l'ouverture.">
          <Item icon="pin" hue="#12b76a" title={locData ? `${flag ? flag + ' ' : ''}${locData.city ?? locData.country}` : 'Position non partagée'}
            sub={locData ? `Mise à jour à ${new Date(locData.updated_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'Dzaryx ne peut pas calculer tes trajets'}
            right={<SmallBtn busy={locLoading} onClick={() => shareLocation()}>{locLoading ? '…' : 'Actualiser'}</SmallBtn>} />
        </Group>

        <Group title="État du système">
          <Item icon="cloud" hue="#3d6bff" title="Serveur Dzaryx" sub={health?.uptime ? `Allumé depuis ${fmtUptime(health.uptime)}` : undefined} right={<Pill ok={apiOk} label={health ? (apiOk ? 'OK' : 'Erreur') : '…'} />} />
          <Item icon="monitor" hue="#8b5cf6" title="Mon PC" sub={nexusOk && nexus ? [nexus.hostname, nexus.cpu_percent != null ? `CPU ${nexus.cpu_percent.toFixed(0)} %` : '', nexus.ram_used_mb ? `RAM ${fmtRam(nexus.ram_used_mb, nexus.ram_total_mb)}` : ''].filter(Boolean).join(' · ') : 'Éteint ou non connecté'} right={<Pill ok={nexusOk} label={nexusOk ? 'Connecté' : 'Hors ligne'} />} />
          <Item icon="refresh" hue="#22d3ee" title="Tester la connexion" onClick={() => void checkHealth()} right={loadingH ? <Spin /> : undefined} />
          <Item icon="bolt" hue="#f59e0b" title="Vider le cache des calculs" sub="Si un chiffre du CA te paraît pas à jour" onClick={() => void clearCache()} right={clearing ? <Spin /> : undefined} />
        </Group>

        {jobs.length > 0 && (
          <Group title="Tâches automatiques">
            <Item icon="clock" hue="#64748b" title={`${jobs.length} tâches programmées`} sub="Briefings, rappels, relances…" onClick={() => toggleSec('jobs')} right={<Chev open={openSec === 'jobs'} />} />
            {openSec === 'jobs' && jobs.map(j => (
              <Item key={j.name} title={<span style={{ fontSize: 14 }}>{j.name}</span>} sub={`Prochaine : ${fmtNext(j.next)}`}
                right={<SmallBtn busy={triggering === j.name} onClick={() => void triggerJob(j.name)}>{triggering === j.name ? '…' : 'Lancer'}</SmallBtn>} />
            ))}
          </Group>
        )}

        <Group title="Dzaryx">
          <Item icon="brain" hue="#ec4899" title="Règles apprises" sub={`${RULES.length} règles · dis « sauvegarde cette règle : … »`} onClick={() => toggleSec('rules')} right={<Chev open={openSec === 'rules'} />} />
          {openSec === 'rules' && RULES.map(r => (
            <Item key={r.id} title={<span style={{ fontSize: 14, fontWeight: 500, whiteSpace: 'normal', lineHeight: 1.4 }}>{r.rule}</span>} sub={r.cat.charAt(0) + r.cat.slice(1).toLowerCase()} />
          ))}
          <Item icon="bot" hue="#3d6bff" title="Capacités & agents" sub="Ce que Dzaryx sait faire" onClick={() => setShowCaps(true)} />
        </Group>
        </>}

        <div style={{ textAlign: 'center', padding: '4px 0 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div style={{ width: 34, height: 34, borderRadius: 11, background: T.grad, opacity: 0.9 }} />
          <div style={{ fontSize: 13, fontWeight: 600, color: T.muted }}>Dzaryx {version}</div>
          <div style={{ fontFamily: T.mono, fontSize: 11, color: T.faint, letterSpacing: '0.12em' }}>FIK CONCIERGERIE · ORAN</div>
        </div>
      </div>
      </div>
      {showCaps && <Sheet title="Capacités de Dzaryx" subtitle="14 agents, alertes automatiques et tout ce qu'il sait faire" onClose={() => setShowCaps(false)}><CapacitesScreen /></Sheet>}
    </div>
  );
}

// ── Briques façon Réglages iPhone : groupe arrondi + lignes avec tuile d'icône colorée ──
function Group({ title, foot, children }: { title?: string; foot?: string; children: React.ReactNode }) {
  return (
    <section>
      {title && <div style={{ fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: T.muted, padding: '0 6px 8px' }}>{title}</div>}
      <div style={{ ...glass(), borderRadius: 20, overflow: 'hidden' }}>{children}</div>
      {foot && <div style={{ fontSize: 12.5, color: T.faint, padding: '8px 8px 0', lineHeight: 1.45 }}>{foot}</div>}
    </section>
  );
}

function Item({ icon, hue = T.accent, title, sub, right, onClick }: { icon?: string; hue?: string; title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; onClick?: () => void }) {
  return (
    <div onClick={onClick} role={onClick ? 'button' : undefined} className={onClick ? 'dz-press' : undefined}
      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', minHeight: 52, boxSizing: 'border-box', cursor: onClick ? 'pointer' : undefined, borderTop: '1px solid var(--dz-line)', marginTop: -1 }}>
      {icon && (
        <div style={{ width: 32, height: 32, borderRadius: 9, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', background: `linear-gradient(145deg, ${hue}, color-mix(in srgb, ${hue} 70%, #000))` }}>
          <Icon name={icon} size={17} stroke={2} />
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.015em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
        {sub != null && sub !== '' && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.35 }}>{sub}</div>}
      </div>
      {right ?? (onClick ? <Icon name="chevronRight" size={16} color="var(--dz-faint)" stroke={2.2} /> : null)}
    </div>
  );
}

function Chev({ open }: { open: boolean }) {
  return <Icon name="chevronDown" size={16} color="var(--dz-faint)" stroke={2.2} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .25s' }} />;
}
function Spin() {
  return <Icon name="refresh" size={16} color={T.muted} style={{ animation: 'dzSpin 1s linear infinite' }} />;
}
function SmallBtn({ children, onClick, busy }: { children: React.ReactNode; onClick: () => void; busy?: boolean }) {
  return (
    <button onClick={e => { e.stopPropagation(); onClick(); }} disabled={busy} style={{ fontFamily: T.font, fontSize: 13, fontWeight: 600, padding: '7px 12px', borderRadius: 10, border: '1px solid var(--dz-card-line)', background: 'var(--dz-track)', color: T.text, cursor: 'pointer', flexShrink: 0 }}>{children}</button>
  );
}
function Pill({ ok, label }: { ok: boolean; label: string }) {
  const c = ok ? T.ok : T.bad;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: c, padding: '3px 9px', borderRadius: 8, background: tone(c, 0.12), flexShrink: 0 }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: c, boxShadow: `0 0 8px ${c}` }} />{label}
    </span>
  );
}

function NotifPrefs() {
  const TYPES: Array<{ k: string; label: string; sub: string; icon: string; hue: string }> = [
    { k: 'morning', label: 'Briefing du matin', sub: 'Ta journée résumée au réveil', icon: 'sun', hue: '#f59e0b' },
    { k: 'alert', label: 'Alertes', sub: 'Retards, paiements, urgences', icon: 'alert', hue: '#f04438' },
    { k: 'reminder', label: 'Rappels', sub: 'Ce que tu as demandé de te rappeler', icon: 'bell', hue: '#8b5cf6' },
    { k: 'info', label: 'Infos & idées', sub: 'Dzaryx te prévient de lui-même', icon: 'sparkles', hue: '#3d6bff' },
  ];
  const [prefs, setPrefs] = useState<Record<string, boolean>>({ morning: true, alert: true, reminder: true, info: true });
  const [st, setSt] = useState(notifStatus());
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  useEffect(() => { business.pushPrefsGet().then(r => setPrefs(r.prefs)).catch(() => {}); }, []);
  const toggle = (k: string) => {
    const next = { ...prefs, [k]: !prefs[k] };
    setPrefs(next);
    business.pushPrefsSet({ [k]: next[k] }).catch(() => {});
  };

  // iOS : la demande de permission DOIT partir d'un tap direct (ce handler).
  const enableNotifs = async () => {
    setBusy(true); setHint('');
    const perm = await registerWebPush();
    setSt(notifStatus());
    if (perm === 'granted')      setHint('Notifications activées');
    else if (perm === 'denied')  setHint('Refusé : autorise les notifications dans Réglages iOS pour Dzaryx');
    else if (perm === 'unsupported') setHint("Non supporté ici : ouvre l'app depuis l'écran d'accueil");
    else                          setHint('Demande fermée, réessaie');
    setBusy(false);
    setTimeout(() => setHint(''), 6000);
  };

  const granted = st.permission === 'granted';
  const needsInstall = !st.standalone && !granted && st.permission !== 'unsupported';

  return (
    <Group title="Notifications" foot={needsInstall ? "Sur iPhone : ouvre d'abord l'app depuis l'écran d'accueil (Partager → « Sur l'écran d'accueil »), puis active." : hint || undefined}>
      {granted
        ? <Item icon="checkCircle" hue="#12b76a" title="Activées sur ce téléphone" />
        : <Item icon="bell" hue="#3d6bff" title={busy ? 'Activation…' : 'Activer les notifications'} sub="Pour recevoir alertes et rappels" onClick={() => void enableNotifs()} />}
      {TYPES.map(t => (
        <Item key={t.k} icon={t.icon} hue={t.hue} title={t.label} sub={t.sub} right={<Toggle label={t.label} on={!!prefs[t.k]} onChange={() => toggle(t.k)} colorOn={T.ok} colorOff="#64748b" />} />
      ))}
    </Group>
  );
}

// Sécurité : le mot de passe est vérifié par le serveur ; chaque téléphone connecté a son propre jeton.
function SecurityPanel({ open, onToggle, devOpen, onDevToggle }: { open: boolean; onToggle: () => void; devOpen: boolean; onDevToggle: () => void }) {
  const [cur, setCur]   = useState('');
  const [next, setNext] = useState('');
  const [others, setOthers] = useState(true);
  const [msg, setMsg]   = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState<Array<{ id: string; actor: string; label: string; last: string | null; created: string }>>([]);

  useEffect(() => {
    if (getSimActor() === 'karim') return;   // 29/11 (6) : liste des appareils = Kouider seulement
    apiFetch<{ devices: typeof devices }>('/api/auth/devices').then(d => setDevices(d.devices ?? [])).catch(() => {});
  }, [msg]);

  const submit = async () => {
    if (next.length < 6) { setMsg({ ok: false, text: 'Au moins 6 caractères.' }); return; }
    setBusy(true);
    const r = await changePassword(cur, next, others).catch(() => ({ error: 'Réseau indisponible' } as { error: string; ok?: boolean; loggedOut?: number }));
    setBusy(false);
    if (r.ok) {
      setCur(''); setNext('');
      setMsg({ ok: true, text: `Mot de passe changé${r.loggedOut ? ` · ${r.loggedOut} ${r.loggedOut > 1 ? 'autres appareils déconnectés' : 'autre appareil déconnecté'}` : ''}.` });
    } else setMsg({ ok: false, text: r.error ?? 'Échec' });
  };

  const ago = (iso: string | null) => {
    if (!iso) return 'jamais';
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 2) return 'maintenant';
    if (m < 60) return `il y a ${m} min`;
    const h = Math.round(m / 60); if (h < 24) return `il y a ${h} h`;
    const d = Math.round(h / 24); return d < 31 ? `il y a ${d} j` : `il y a ${Math.round(d / 30)} mois`;
  };
  const sorted = [...devices].sort((a, b) => String(b.last ?? b.created).localeCompare(String(a.last ?? a.created)));
  const active = sorted.filter(d => d.last && Date.now() - new Date(d.last).getTime() < 7 * 86400000).length;

  return (
    <>
      <Item icon="lock" hue="#64748b" title="Mot de passe" sub="Vérifié par le serveur" onClick={onToggle} right={<Chev open={open} />} />
      {open && (
        <div style={{ padding: '4px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <input aria-label="Mot de passe actuel" type="password" placeholder="Mot de passe actuel" value={cur} onChange={e => setCur(e.target.value)} autoComplete="current-password" style={inputStyle} />
          <input aria-label="Nouveau (6 caractères min.)" type="password" placeholder="Nouveau (6 caractères min.)" value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" style={inputStyle} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '4px 2px' }}>
            <span style={{ fontSize: 13.5, color: T.muted }}>Déconnecter mes autres appareils</span>
            <Toggle on={others} onChange={() => setOthers(o => !o)} colorOn={T.ok} colorOff="#64748b" />
          </div>
          <button onClick={() => void submit()} disabled={busy || !cur || !next} style={{ ...btnStyle('primary'), width: '100%', minHeight: 48, opacity: !cur || !next ? 0.5 : 1 }}>
            {busy ? 'Enregistrement…' : 'Changer mon mot de passe'}
          </button>
          {msg && <div style={{ fontSize: 13, color: msg.ok ? T.ok : T.bad }}>{msg.text}</div>}
        </div>
      )}
      {getSimActor() !== 'karim' && <Item icon="smartphone" hue="#3d6bff" title="Appareils connectés" sub={devices.length ? `${devices.length} au total · ${active} actif${active > 1 ? 's' : ''} cette semaine` : 'Chargement…'} onClick={onDevToggle} right={<Chev open={devOpen} />} />}
      {devOpen && sorted.map(d => (
        <Item key={d.id} title={<span style={{ fontSize: 14 }}>{d.actor === 'houari' ? 'Houari' : d.actor === 'karim' ? getAssocLabel() : 'Kouider'} · {d.label.replace(/\s*—\s*\d{2}\/\d{2}\/\d{4}$/, '')}</span>}
          sub={`Vu ${ago(d.last)} · ajouté le ${new Date(d.created).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`}
          right={d.last && Date.now() - new Date(d.last).getTime() < 3600000 ? <Pill ok label="Actif" /> : undefined} />
      ))}
    </>
  );
}

// ── 29/11 → 30/11 : Réglages › Associé — un bouton actif / inactif, son nom, partager l'app ──
// Kouider : « quand je l'active tout est actif pour lui, sinon non ; je dois pouvoir changer de nom ».
type Period = { name: string; from: string; to: string | null };
type AssocState = { appUrl: string; user: string; name: string; lien: string; active: boolean; fik_off?: boolean; since: string | null; periods: Period[]; blocked: boolean; hasPassword: boolean; devices: Array<{ id: string; label: string; created: string; last: string | null }>; password?: string; loggedOut?: number; notes?: string[] };
const getAssocLabel = () => { try { return (JSON.parse(localStorage.getItem('dz:assoc') ?? '{}') as { name?: string }).name || 'Associé'; } catch { return 'Associé'; } };
const frDate = (d: string) => d.split('-').reverse().join('/');
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });

function shareText(st: AssocState, password?: string): string {
  return [
    `Salut ${st.name}, voici l’app FIK (Dzaryx) 👇`,
    `${st.appUrl}?u=${st.user}`,
    '',
    `Identifiant : ${st.user}`,
    password ? `Mot de passe : ${password}` : 'Mot de passe : celui que je t’ai donné',
    '',
    'Sur iPhone : ouvre le lien dans Safari → bouton Partager → « Sur l’écran d’accueil ». Une visite guidée te montre tout au premier lancement.',
  ].join('\n');
}

async function shareOut(text: string): Promise<'shared' | 'copied' | 'wa'> {
  const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
  if (nav.share) {
    try { await nav.share({ text }); return 'shared'; }
    catch (e) { if ((e as Error)?.name === 'AbortError') return 'shared'; }
  }
  try { await navigator.clipboard.writeText(text); return 'copied'; }
  catch { window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank'); return 'wa'; }
}

function AssociateAccess() {
  const [st, setSt] = useState<AssocState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pw, setPw] = useState<string | null>(null);   // nouveau mot de passe, affiché une seule fois
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<{ name: string; lien: string } | null>(null);
  const [since, setSince] = useState(todayIso());
  const [askOn, setAskOn] = useState(false);

  const keep = (r: AssocState) => { if (!Array.isArray(r?.devices)) throw new Error('réponse incomplète'); setSt(r); setAssoc({ ...getAssoc(), name: r.name, login: r.user, active: r.active && !r.fik_off, since: r.since, fik_off: r.fik_off }); };
  useEffect(() => { apiFetch<AssocState>('/api/auth/access').then(keep).catch(() => setMsg({ ok: false, text: 'Impossible de lire le réglage de l’associé.' })); }, []);

  const post = async (busyKey: string, body: Record<string, unknown>): Promise<AssocState | null> => {
    setBusy(busyKey); setMsg(null);
    try {
      const r = await apiFetch<AssocState>('/api/auth/access', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      keep(r);
      if (r.notes?.length) setMsg({ ok: true, text: r.notes.join(' ') });
      return r;
    } catch { setMsg({ ok: false, text: 'Échec, réessaie.' }); return null; }
    finally { setBusy(null); }
  };

  const toggle = async () => {
    if (!st) return;
    if (st.active) {
      if (!(await askOk(`Désactiver ${st.name} comme associé ?\n\n• il est déconnecté tout de suite et ne peut plus se connecter\n• plus de 50/50 sur les nouvelles affaires (ce qui a déjà été partagé le reste)\n• plus de messages d’équipe`))) return;
      await post('toggle', { action: 'config', active: false });
    } else setAskOn(true);
  };
  const activate = async () => {
    setAskOn(false);
    await post('toggle', { action: 'config', active: true, since });
  };

  const saveName = async () => {
    if (!st || !edit) return;
    const name = edit.name.trim();
    if (!name) return;
    let newPerson = false;
    if (name !== st.name) {
      const other = await askChoice(`« ${name} », c’est une AUTRE personne que ${st.name} ?\n\nAutre personne : ${st.name} est déconnecté, son mot de passe effacé, et ${name} ne verra rien de ses échanges.\nMême personne : on corrige seulement l’orthographe du nom.`, { ok: 'Autre personne', no: 'Même personne', danger: false });
      if (other === null) return;
      newPerson = other;
    }
    const r = await post('name', { action: 'config', name, lien: edit.lien, newPerson });
    if (r) setEdit(null);
  };

  const shareWithPassword = async () => {
    if (!st) return;
    if (!st.active && !(await askOk(`${st.name} n’est pas encore associé. Partager l’app l’active comme associé à partir d’aujourd’hui (accès + 50/50). Continuer ?`))) return;
    if (st.hasPassword && !(await askOk(`Créer un nouveau mot de passe pour ${st.name} ? L’ancien ne marchera plus et ses appareils seront déconnectés.`))) return;
    const r = await post('new_password', { action: 'new_password' });
    if (!r?.password) return;
    setPw(r.password);
    const how = await shareOut(shareText(r, r.password));
    setMsg({ ok: true, text: how === 'copied' ? `Message copié : colle-le à ${r.name} sur WhatsApp.` : `Accès donné : envoie le message à ${r.name}.` });
  };

  const shareLink = async () => {
    if (!st) return;
    const how = await shareOut(shareText(st));
    if (how === 'copied') setMsg({ ok: true, text: `Lien copié : colle-le à ${st.name}.` });
  };

  const last = st?.devices.map(d => d.last ?? d.created).sort().pop();
  const seen = last ? new Date(last).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
  const status = !st ? 'Chargement…'
    : !st.active ? 'Inactif : pas d’accès, pas de 50/50, tout est à toi'
    : `Associé depuis le ${frDate(st.since ?? todayIso())} · ${!st.hasPassword ? 'pas encore de mot de passe' : st.devices.length ? `${st.devices.length} appareil${st.devices.length > 1 ? 's' : ''} · vu le ${seen}` : 'pas encore connecté'}`;
  const past = (st?.periods ?? []).filter(p => p.to);

  return (
    <Group title="Associé" foot={st?.active
      ? `Actif : ${st.name} se connecte, et ne voit que ce qu’il ajoute ou ce que tu partages avec lui, depuis le ${frDate(st.since ?? todayIso())}. 50/50 seulement là où tu le choisis. Jamais tes anciens chiffres, le snus, ta santé, ton argent ni ta vie privée.`
      : 'Inactif : personne d’autre que toi. Active-le quand tu es décidé : accès à l’app, 50/50 et messages d’équipe s’allument ensemble.'}>
      <Item icon="users" hue={st?.active ? '#12b76a' : '#94a3b8'} title={st ? `${st.name} · associé` : 'Associé'} sub={status}
        right={st ? (busy === 'toggle' ? <Spin /> : <Toggle on={st.active} onChange={() => void toggle()} colorOn={T.ok} colorOff="#94a3b8" />) : <Spin />} />
      {st?.active && <Item icon="lock" hue={st.fik_off ? '#2f5bff' : '#94a3b8'} title="FIK à moi seul"
        sub={st.fik_off ? `${st.name} ne voit et ne fait plus rien sur FIK, aucun 50/50. Son compte reste ouvert.` : `${st.name} voit ce que tu lui partages.`}
        right={busy === 'fikoff' ? <Spin /> : <Toggle on={!!st.fik_off} onChange={() => void (async () => {
          if (!st.fik_off && !(await askOk(`FIK à toi seul ?\n\n• ${st.name} ne voit plus aucune page FIK : seulement discuter avec Dzaryx, ses rappels et ses notes\n• aucun 50/50, aucun partage, aucune notification FIK\n• son compte reste ouvert`, { ok: 'FIK à moi seul' }))) return;
          await post('fikoff', { action: 'config', fik_off: !st.fik_off });
        })()} colorOn="#2f5bff" colorOff="#94a3b8" />} />}
      {askOn && st && (
        <div style={{ padding: '10px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--dz-line)' }}>
          <div style={{ fontSize: 14 }}>Activer <b>{st.name}</b> comme associé : accès à l’app, 50/50 et messages d’équipe. À partir du :</div>
          <input type="date" value={since} onChange={e => setSince(e.target.value)} style={inputStyle} />
          <div style={{ fontSize: 12, color: T.muted }}>Il ne voit rien au départ : seulement ce qu’il ajoute et ce que tu partages avec lui.</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => setAskOn(false)} style={{ ...btnStyle('ghost'), flex: 1, minHeight: 46 }}>Annuler</button>
            <button onClick={() => void activate()} style={{ ...btnStyle('primary'), flex: 2, minHeight: 46 }}>Activer {st.name}</button>
          </div>
        </div>
      )}
      {st?.active && <AssocScope />}
      <Item icon="edit" hue="#0ea5e9" title="Nom de l’associé" sub={st ? `${st.name}${st.lien ? ` (${st.lien})` : ''} · identifiant « ${st.user} »` : '…'}
        onClick={st ? () => setEdit(e => e ? null : { name: st.name, lien: st.lien }) : undefined} right={busy === 'name' ? <Spin /> : <Chev open={!!edit} />} />
      {edit && (
        <div style={{ padding: '10px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--dz-line)' }}>
          <input aria-label="Ex. Houari bof…" value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} placeholder="Ex. Houari bof…" style={inputStyle} />
          <input aria-label="Lien avec toi (facultatif) : son frère, son beau-frère…" value={edit.lien} onChange={e => setEdit({ ...edit, lien: e.target.value })} placeholder="Lien avec toi (facultatif) : son frère, son beau-frère…" style={inputStyle} />
          <div style={{ fontSize: 12, color: T.muted }}>L’identifiant de connexion suit le nom (sans espace ni accent).</div>
          <button onClick={() => void saveName()} style={{ ...btnStyle('primary'), width: '100%', minHeight: 46 }}>Enregistrer</button>
        </div>
      )}
      <Item icon="share" hue="#3d6bff" title={st ? `Partager l’app à ${st.name}` : 'Partager l’app'} sub="Lien + identifiant + nouveau mot de passe, par WhatsApp ou SMS"
        onClick={busy ? undefined : () => void shareWithPassword()} right={busy === 'new_password' ? <Spin /> : undefined} />
      {pw && st && (
        <div style={{ padding: '10px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--dz-line)' }}>
          <div style={{ fontSize: 13, color: T.muted }}>Identifiant <b style={{ color: T.text }}>{st.user}</b> · mot de passe :</div>
          <div style={{ fontFamily: T.mono, fontSize: 20, fontWeight: 620, letterSpacing: '0.04em', userSelect: 'all' }}>{pw}</div>
          <button onClick={() => void shareOut(shareText(st, pw))} style={{ ...btnStyle('primary'), width: '100%', minHeight: 46 }}>Renvoyer le message</button>
        </div>
      )}
      <Item icon="more" hue="#64748b" title="Plus d’options" onClick={() => setOpen(o => !o)} right={<Chev open={open} />} />
      {open && <>
        <Item icon="link" hue="#8b5cf6" title="Envoyer seulement le lien" sub="Sans changer son mot de passe" onClick={() => void shareLink()} />
        <Item icon="smartphone" hue="#f59e0b" title="Déconnecter ses appareils" sub="Sans le désactiver : il devra retaper son mot de passe"
          onClick={busy || !st?.devices.length ? undefined : () => void post('logout', { action: 'logout' }).then(r => r && setMsg({ ok: true, text: `${r.loggedOut ?? 0} appareil${(r.loggedOut ?? 0) > 1 ? 's' : ''} déconnecté(s).` }))}
          right={busy === 'logout' ? <Spin /> : undefined} />
        {past.length > 0 && <div style={{ fontSize: 12, color: T.muted, padding: '10px 14px', borderTop: '1px solid var(--dz-line)' }}>Périodes passées : {past.map(p => `${p.name} du ${frDate(p.from)} au ${frDate(p.to!)}`).join(' · ')}</div>}
      </>}
      {msg && <div style={{ fontSize: 13, color: msg.ok ? T.ok : T.bad, padding: '10px 14px', borderTop: '1px solid var(--dz-line)' }}>{msg.text}</div>}
    </Group>
  );
}

function ThemePicker() {
  const [mode, setMode] = useState<ThemeMode>(getThemeMode());
  const opts: Array<{ id: ThemeMode; label: string; icon: string; bg: string; fg: string }> = [
    { id: 'light', label: 'Clair', icon: 'sun', bg: 'linear-gradient(160deg,#ffffff,#eef1f6)', fg: '#0b0d12' },
    { id: 'dark', label: 'Sombre', icon: 'moon', bg: 'linear-gradient(160deg,#1a1d26,#050608)', fg: '#ffffff' },
    { id: 'auto', label: 'Auto', icon: 'smartphone', bg: 'linear-gradient(115deg,#ffffff 0%,#eef1f6 49%,#14171f 51%,#050608 100%)', fg: '#7c8597' },
  ];
  return (
    <Group title="Apparence" foot="Auto suit le réglage de ton iPhone.">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, padding: 14 }}>
        {opts.map(o => {
          const on = mode === o.id;
          return (
            <button key={o.id} aria-pressed={on} onClick={() => { setMode(o.id); setThemeMode(o.id); }} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: T.font, color: T.text, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <div style={{ width: '100%', aspectRatio: '1 / 1.15', borderRadius: 16, background: o.bg, border: on ? `2px solid ${T.accent}` : '1px solid var(--dz-line-strong)', boxShadow: on ? `0 0 0 4px ${tone(T.accent, 0.2)}` : 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', color: o.fg, boxSizing: 'border-box' }}>
                <Icon name={o.icon} size={22} />
              </div>
              <span style={{ fontSize: 13, fontWeight: on ? 640 : 500, color: on ? T.text : T.muted, display: 'flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 16, height: 16, borderRadius: '50%', border: on ? 'none' : '1.5px solid var(--dz-line-strong)', background: on ? T.accent : 'transparent', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{on && <Icon name="check" size={11} color="#fff" stroke={3} />}</span>
                {o.label}
              </span>
            </button>
          );
        })}
      </div>
    </Group>
  );
}
