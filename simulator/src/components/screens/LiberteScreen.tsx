import { ymdBxl } from '../../services/today.ts';
import { askText, askOk } from '../ui/Dialog.tsx';
import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Card, SectionTitle, Btn, Sheet, Field, inputStyle, Kpi, KpiGrid, Badge } from '../ui/Kit.tsx';
import { Ico } from '../ui/Icon.tsx';

// LIBERTÉ : programme pour arrêter complètement un médicament pris tous les jours (Kouider, privé).
// Tout vient du serveur (/api/liberte) — rien de personnel dans ce code (dépôt public).
// Mêmes actions que l'outil « liberte » de Dzaryx : ce qu'il note ici, Dzaryx le sait au chat, en appel et par Siri.

interface Step { from: string; max: number }
interface Log { at: string; kind: string; n?: number; score?: number; trigger?: string; symptoms?: string[]; note?: string }
interface Overview {
  state: null | {
    pause?: { since: string; level: number };   // 01/01/2027 : malade = rien ne baisse, pas de date de zéro
    active: boolean; med: string; baseline: number; start: string; steps: Step[]; times: string[]; holdDays: number; doctorPlan?: boolean;
    doctor: { status: 'a_appeler' | 'rdv_pris' | 'vu'; date?: string; note?: string }; why: string[]; consequence?: string; finishedAt?: string;
    ifThen?: string[]; rewards?: Array<{ name: string; cost: number; at?: string }>; letter?: string; ally?: { name: string; phone?: string };
  };
  today: string; hhmm: string; day: number; totalDays: number;
  allowed: number; taken: number; left: number; byNow: number;
  plan: Array<{ time: string; n: number }>; next: { time: string; n: number } | null;
  tomorrow: number; nextDrop: Step | null; zero: string;
  streak: number; zeroStreak: number; avoided: number;
  cravings: { total: number; resisted: number; week: number };
  lastSymptoms: Log | null; triggers: Array<{ trigger: string; n: number }>;
  week: Array<{ date: string; taken: number; allowed: number }>;
  recent: Log[]; sos: string[];
  bank: { earned: number; spent: number; balance: number; rate: number; days: Array<{ date: string; gain: number }> } | null;
  riskHours: number[];
  comeback: Array<{ week: number; energie?: number; desir?: number; joie?: number; clarte?: number }>;
  phq2: number | null;
  mission: { text: string; done: boolean } | null;
  victories: Array<{ at: string; text: string }>;
  calm: number;
  journey?: null | { pct: number; avg7: number | null; avgPrev7: number | null; zeroIn: number };
  safety?: string[];
  prep?: Array<{ key: string; label: string; done: boolean }>;
  shield?: null | { active: boolean; yTaken: number; yAllowed: number; times: string[]; ifThen: string; bonus: number; held: number; days: number };
  insight?: null | {
    days: Array<{ date: string; taken: number; allowed: number; high: boolean; lowBefore: boolean; sleep: number | null; causes: string[] }>;
    leads: Array<{ key: string; txt: string }>; told: Array<{ cause: string; label: string; n: number }>; unknown: string[];
    heavy: Array<{ wd: string; avg: number; n: number }>; rebound: { lows: number; after: number; overAfter: number; examples: string[] };
    swing: number; avg7: number; allowed7: number; causes: Record<string, string>;
    moments?: { rows: Array<{ key: string; label: string; avg: number; plan: number; days: number }>; known: number; total: number; top: { key: string; label: string; avg: number; plan: number } | null };
  };
}
const eur = (n: number) => `${n.toFixed(1).replace('.', ',').replace(',0', '')} €`;

const DOVE = '#2f5bff';
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const demis = (n: number) => `${String(n).replace('.', ',')} demi${n > 1 ? 's' : ''}`;
const TRIGGERS = ['réveil', 'stress', 'travail', 'fatigue', 'ennui', 'tristesse', 'douleur', 'dispute', 'habitude'];
const SYMPTOMS = ['fatigue', 'anxiété', 'insomnie', 'frissons', 'sueurs', 'diarrhée', 'nez qui coule', 'jambes agitées', 'douleurs', 'irritable', 'moral bas', 'fourmillements'];

// « 2026-11-20 » ou « 2026-11-20T09:30 » → « ven. 20 nov. » / « ven. 20 nov. à 09:30 » (avant : date brute)
function fmtRdv(d?: string): string {
  if (!d) return 'pris';
  const [day, time] = d.split('T');
  const dt = new Date(day + 'T12:00:00');
  if (isNaN(dt.getTime())) return d;
  const left = Math.round((dt.getTime() - new Date(ymdBxl() + 'T12:00:00').getTime()) / 86400000);
  const txt = dt.toLocaleDateString('fr-BE', { weekday: 'short', day: 'numeric', month: 'short' }) + (time ? ` à ${time.slice(0, 5)}` : '');
  return txt + (left === 0 ? " (aujourd'hui)" : left === 1 ? ' (demain)' : left > 1 && left < 15 ? ` (dans ${left} j)` : '');
}

export default function LiberteScreen() {
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | 'sos' | 'sym' | 'doc' | 'why' | 'plan' | 'bank' | 'back' | 'take' | 'calm' | 'cause'>(null);
  const [again, setAgain] = useState(false);
  const [causeDay, setCauseDay] = useState('');

  const load = useCallback(async () => {
    try { setO(await apiFetch<Overview>('/api/liberte')); setErr(''); } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3800); };

  const act = async (body: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    try {
      const r = await apiFetch<{ message: string; overview: Overview }>('/api/liberte/action', { method: 'POST', body: JSON.stringify(body) });
      if (r.overview) setO(r.overview);
      say(r.message.startsWith('❌') || r.message.startsWith('⚠️') || r.message.startsWith('🚨') ? r.message.split('\n')[0]!.slice(0, 160) : ok ?? '✅ Noté');
      return r;
    } catch (e) { say(`❌ ${errMsg(e)}`); return null; }
    finally { setBusy(false); }
  };

  const s = o?.state;
  const header = <PageHeader eyebrow="Dzaryx · privé" title="🕊️ Liberté" subtitle={!s ? 'Arrêter pour de bon, avec Dzaryx à côté' : s.finishedAt ? 'Terminé. Tu l\'as fait.' : s.pause ? 'En pause : soigne-toi d\'abord' : `Jour ${o!.day} sur ${o!.totalDays} · zéro le ${fmt(o!.zero)}`} />;

  if (!o) return <Screen header={header}><Card>{err ? `❌ ${err}` : 'Chargement…'}</Card></Screen>;
  // 30/12 : une page calme, plus rien à noter ; recommencer reste possible
  if (s?.finishedAt && !again) return <Screen header={header} toast={toast}>
    <Card><div style={{ fontSize: 40, fontWeight: 680, letterSpacing: '-0.05em', lineHeight: 1 }}>{Math.max(0, Math.floor((Date.now() - Date.parse(s.finishedAt)) / 86_400_000))} <span style={{ fontSize: 18, fontWeight: 560, letterSpacing: '-0.02em' }}>jours libre</span></div>
      <div style={{ fontSize: 15, lineHeight: 1.5, marginTop: 12 }}>Le programme est arrêté : plus de rappels, plus d'appels, plus rien dans ton agenda ni dans tes objectifs.</div>
      <div style={{ fontSize: 14, lineHeight: 1.5, color: T.muted, marginTop: 10 }}>Ton corps n'est plus habitué. Si un jour tu en reprenais, ton ancienne quantité serait dangereuse : appelle ton médecin avant.</div></Card>
    <SosCard sos={o.sos} />
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}><Btn onClick={() => setSheet('sos')}>J'ai une envie</Btn><Btn variant="ghost" onClick={() => setAgain(true)}>Refaire un plan</Btn></div>
    {sheet === 'sos' && <SosSheet why={s.why} busy={busy} onClose={() => setSheet(null)} onAct={async b => { await act(b, b['action'] === 'resiste' ? '💪 Tenue.' : '✅ Noté'); }} />}
  </Screen>;
  if (!s || !s.active) return <Screen header={header} toast={toast}><Setup onStart={async b => { await act({ action: 'start', restart: true, ...b }, '🕊️ C\'est parti. Dzaryx est avec toi.'); }} busy={busy} /><SosCard sos={o.sos} /></Screen>;

  const pct = Math.min(100, Math.round(((o.day - 1) / Math.max(1, o.totalDays - 1)) * 100));
  const over = o.taken > o.allowed;

  return (
    <Screen header={header} toast={toast}>
      {s.pause && (
        <Card accent={T.ok} style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 620 }}><Ico e="🤒" />En pause depuis le {fmt(s.pause.since)}</div>
          <div style={{ fontSize: 14, lineHeight: 1.5, color: T.muted, margin: '6px 0 12px' }}>Tu es malade, alors tu restes à {demis(s.pause.level)} par jour. Rien ne baisse. Quand tu es guéri, tu gardes encore 7 jours stables, puis la suite reprend.</div>
          <Btn variant="ghost" disabled={busy} onClick={async () => { if (await askOk('Tu es guéri ? Tu gardes 7 jours stables, puis la suite reprend.')) void act({ action: 'reprise' }, '🕊️ On reprend en douceur'); }}><Ico e="💪" />Je suis guéri</Btn>
        </Card>
      )}
      {/* Aujourd'hui */}
      <Card accent={over ? T.bad : DOVE} style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Ring taken={o.taken} allowed={o.allowed} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, color: T.muted }}>Aujourd'hui</div>
            <div style={{ fontSize: 22, fontWeight: 660, color: over ? T.bad : T.text }}>{o.allowed ? `${o.taken} / ${demis(o.allowed)}` : s.finishedAt ? 'Libre 🕊️' : 'Zéro 💪'}</div>
            <div style={{ fontSize: 13, color: T.muted, marginTop: 4, lineHeight: 1.4 }}>
              {over ? 'Dépassé. Pas de honte : on note, on tient jusqu\'à demain.' : o.next ? `Prochaine prise autorisée : ${o.next.time} (${demis(o.next.n)})` : o.left ? 'C\'est l\'heure de ta prise.' : 'Plus rien aujourd\'hui. Tu tiens.'}
            </div>
          </div>
        </div>
        {o.allowed > 0 && (
          <div style={{ display: 'flex', gap: 6, marginTop: 14, flexWrap: 'wrap' }}>
            {(() => { let cum = 0; return o.plan.map(p => { cum += p.n; const done = p.n > 0 && o.taken >= cum; return (
              <div key={p.time} style={{ flex: '1 1 60px', textAlign: 'center', padding: '8px 4px', borderRadius: 12, background: p.n ? tone(done ? T.ok : DOVE, 0.12) : 'rgba(var(--dz-ink-rgb),0.022)', border: `1px solid ${p.n ? tone(done ? T.ok : DOVE, 0.35) : T.line}`, opacity: p.n ? 1 : 0.45 }}>
                <div style={{ fontSize: 12, color: T.muted }}>{p.time}</div>
                <div style={{ fontSize: 15, fontWeight: 620 }}>{p.n ? `${done ? '✓ ' : ''}${p.n} × ½` : '—'}</div>
              </div>); }); })()}
          </div>
        )}
        <div className="lib-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 }}>
          <style>{'.lib-grid button{white-space:normal;padding:0 8px;line-height:1.2;width:100%;min-width:0}'}</style>
          <Btn variant="primary" color={DOVE} disabled={busy} onClick={() => setSheet('take')}><Ico e="💊" />J'ai pris…</Btn>
          <Btn variant="danger" onClick={() => setSheet('sos')}><Ico e="🔥" />J'ai une envie</Btn>
          <Btn variant="ghost" onClick={() => setSheet('sym')}><Ico e="🤒" />Mon état</Btn>
          <Btn variant="ghost" onClick={() => setSheet('why')}><Ico e="❤️" />Mes raisons</Btn>
          <Btn variant="ghost" onClick={() => setSheet('calm')}><Ico e="🌬️" />Calme 5 min</Btn>
          <Btn variant="ghost" onClick={async () => { const v = (await askText('Ta victoire du jour (même petite) ?')); if (v?.trim()) void act({ action: 'victoire', text: v.trim() }, '🏆 Victoire gardée'); }}><Ico e="🏆" />Une victoire</Btn>
        </div>
      </Card>

      {o.mission && (
        <Card accent={o.mission.done ? T.ok : T.violet} style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, color: T.muted }}><Ico e="🎯" />Mission anti-zombie du jour · +1 €</div>
              <div style={{ fontSize: 14.5, fontWeight: 620, marginTop: 3, lineHeight: 1.35 }}>{o.mission.text}</div>
            </div>
            {o.mission.done ? <Badge color={T.ok}>✓ faite</Badge> : <Btn color={T.ok} disabled={busy} onClick={() => act({ action: 'mission' }, '🎯 Mission faite : +1 €')}>Fait</Btn>}
          </div>
        </Card>
      )}

      {/* Médecin */}
      {s.doctor.status !== 'vu' && (
        <Card accent={T.warn} style={{ marginBottom: 12 }} onClick={() => setSheet('doc')}>
          <div style={{ fontWeight: 620 }}><Ico e="🩺" />{s.doctor.status === 'a_appeler' ? 'Étape 1 : appelle ton médecin' : `RDV médecin : ${fmtRdv(s.doctor.date)}`}</div>
          <div style={{ fontSize: 13, color: T.muted, marginTop: 4, lineHeight: 1.45 }}>
            {s.doctor.status === 'a_appeler' ? 'Il valide le plan, peut soulager le manque, et s\'occupe de la fatigue et du moral (prise de sang). Touche ici quand c\'est fait.' : 'Touche ici après la consultation pour noter ce qu\'il a dit.'}
          </div>
        </Card>
      )}

      {/* Chiffres */}
      <KpiGrid cols={3}>
        <Kpi value={o.streak} label="jours dans le plan" color={T.ok} />
        <Kpi value={o.avoided} label="demis évités" color={DOVE} />
        <Kpi value={`${o.cravings.resisted}/${o.cravings.total}`} label="envies tenues" color={T.violet} />
      </KpiGrid>

      {/* 01/12 Route vers le zéro : % du chemin, moyenne 7 j, compte à rebours */}
      {o.journey && !s.finishedAt && !s.pause && (
        <Card accent={DOVE} style={{ marginTop: 12, marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <div style={{ fontWeight: 620 }}><Ico e="🏁" />Route vers le zéro</div>
            <div style={{ fontSize: 13, color: T.muted }}>{o.journey.zeroIn > 0 ? `J-${o.journey.zeroIn} · ${fmt(o.zero)}` : `${o.zeroStreak} jour${o.zeroStreak > 1 ? 's' : ''} sans rien`}</div>
          </div>
          <div style={{ height: 10, borderRadius: 6, background: T.line, marginTop: 10, overflow: 'hidden' }}>
            <div style={{ width: `${o.journey.pct}%`, height: '100%', background: DOVE, borderRadius: 6 }} />
          </div>
          <div style={{ fontSize: 13, color: T.muted, marginTop: 8, lineHeight: 1.45 }}>
            {o.journey.pct} % du chemin fait (départ : {demis(s.baseline)}/jour).
            {o.journey.avg7 != null && <> Moyenne 7 jours : <b style={{ color: T.text }}>{String(o.journey.avg7).replace('.', ',')}</b>{o.journey.avgPrev7 != null && <> (avant : {String(o.journey.avgPrev7).replace('.', ',')} {o.journey.avg7 < o.journey.avgPrev7 ? '↘️' : o.journey.avg7 > o.journey.avgPrev7 ? '↗️' : '➡️'})</>}.</>}
          </div>
          {!o.allowed && o.taken === 0 && (
            <div style={{ marginTop: 12 }}><Btn variant="primary" color={T.ok} disabled={busy} onClick={() => act({ action: 'zero_ok' }, '🕊️ Jour zéro validé')}><Ico e="✅" />Zéro aujourd'hui</Btn></div>
          )}
        </Card>
      )}

      {/* 01/12 Préparer le jour zéro (visible les 14 derniers jours) */}
      {o.prep && !s.pause && o.journey && o.journey.zeroIn > 0 && o.journey.zeroIn <= 14 && (
        <Card accent={T.violet} style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 620, marginBottom: 8 }}><Ico e="🎒" />Préparer le jour zéro · {o.prep.filter(p => p.done).length}/{o.prep.length}</div>
          {o.prep.map(p => (
            <div role="button" tabIndex={0} key={p.key} onClick={() => { if (!busy) void act({ action: 'prep', key: p.key, undo: p.done }, p.done ? 'Décoché' : '✅ Coché'); }} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '7px 0', cursor: 'pointer', borderTop: `1px solid ${T.line}` }}>
              <span style={{ fontSize: 16 }}>{p.done ? '✅' : '⬜'}</span>
              <span style={{ fontSize: 13.5, lineHeight: 1.4, color: p.done ? T.muted : T.text, textDecoration: p.done ? 'line-through' : 'none' }}>{p.label}</span>
            </div>
          ))}
        </Card>
      )}

      {/* 29/11 Bouclier anti-rebond : le lendemain d'un jour très bas */}
      {o.shield && (o.shield.active || o.shield.days > 0) && (
        <Card accent={o.shield.active ? T.violet : T.ok} style={{ margin: '12px 0' }}>
          <div style={{ fontSize: 15, fontWeight: 620 }}>🛡️ {o.shield.active ? 'Jour bouclier anti-rebond' : 'Bouclier anti-rebond'}</div>
          {o.shield.active ? (
            <div style={{ fontSize: 13, color: T.muted, marginTop: 6, lineHeight: 1.45 }}>
              Hier {demis(o.shield.yTaken)} pour {demis(o.shield.yAllowed)} autorisés : bravo. Chez toi, c'est aujourd'hui que ça remonte.<br />
              <b style={{ color: T.text }}>Le but : être stable</b>, tes prises prévues à l'heure, rien en rattrapage.<br />
              Je passe te voir à {o.shield.times.join(' et ')} · tenu ce soir = +{o.shield.bonus} € dans ta cagnotte.<br />
              <i>« {o.shield.ifThen} »</i>
            </div>
          ) : (
            <div style={{ fontSize: 13, color: T.muted, marginTop: 6, lineHeight: 1.45 }}>
              Après un jour très bas, le lendemain devient un jour bouclier (passage de Dzaryx avant ton moment dur, +{o.shield.bonus} € s'il est tenu). Tenus : <b style={{ color: T.text }}>{o.shield.held}/{o.shield.days}</b>.
            </div>
          )}
        </Card>
      )}

      {/* Cagnotte (gestion des contingences) */}
      {o.bank && (
        <Card accent={T.warn} style={{ margin: '12px 0' }} onClick={() => setSheet('bank')}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ fontSize: 30 }}>💰</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, color: T.muted }}>Ta cagnotte Liberté</div>
              <div style={{ fontSize: 22, fontWeight: 660 }}>{eur(o.bank.balance)}</div>
              <div style={{ fontSize: 12.5, color: T.muted }}>Demain, jour validé = +{eur(o.bank.rate)} · ça monte chaque jour</div>
            </div>
            <div style={{ fontSize: 12, color: T.accent }}>Récompenses ›</div>
          </div>
          {(() => { const next = s.rewards?.find(r => !r.at); return next ? (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 12.5, color: T.muted, marginBottom: 4 }}>🎁 {next.name} — {eur(Math.min(o.bank.balance, next.cost))} / {next.cost} €</div>
              <div style={{ height: 6, borderRadius: 3, background: 'rgba(var(--dz-ink-rgb),0.045)' }}><div style={{ width: `${Math.min(100, (o.bank.balance / next.cost) * 100)}%`, height: '100%', borderRadius: 3, background: T.warn }} /></div>
            </div>) : null; })()}
        </Card>
      )}

      {/* Ce qui revient */}
      <Card style={{ marginBottom: 12 }} onClick={() => setSheet('back')}>
        <div style={{ fontWeight: 620, marginBottom: 8 }}><Ico e="✨" />Ce qui revient</div>
        {o.comeback.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {(['energie', 'joie', 'clarte'] as const).map(k => { const a = o.comeback[0]![k], b = o.comeback[o.comeback.length - 1]![k]; return (
              <div key={k} style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 18, fontWeight: 660, color: b != null && a != null && b > a ? T.ok : T.text }}>{b ?? '—'}</div>
                <div style={{ fontSize: 11, color: T.muted }}>{{ energie: 'énergie', joie: 'joie', clarte: 'clarté' }[k]}</div>
                {a != null && b != null && o.comeback.length > 1 && <div style={{ fontSize: 11, color: b >= a ? T.ok : T.bad }}>{b >= a ? '+' : ''}{Math.round((b - a) * 10) / 10}</div>}
              </div>); })}
          </div>
        ) : <div style={{ fontSize: 13, color: T.muted }}>Note chaque semaine ton énergie, ta joie, ton esprit clair : tu verras ce que tu récupères. Touche ici.</div>}
      </Card>

      {/* Le chemin */}
      <SectionTitle right={<button onClick={() => setSheet('plan')} style={{ background: 'none', border: 'none', color: T.accent, fontSize: 13, minHeight: 36, cursor: 'pointer' }}>Détails</button>}>Le chemin</SectionTitle>
      <Card style={{ marginBottom: 12 }}>
        <div style={{ height: 8, borderRadius: 4, background: 'rgba(var(--dz-ink-rgb),0.045)', overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: `linear-gradient(90deg, ${DOVE}, ${T.ok})` }} />
        </div>
        <Stairs steps={s.steps} today={o.today} />
        <div style={{ fontSize: 13, color: T.muted, marginTop: 8 }}>
          {s.pause ? 'En pause : aucune marche prévue tant que tu n\'es pas guéri.' : o.nextDrop ? `Prochaine marche : ${fmt(o.nextDrop.from)} → ${o.nextDrop.max ? demis(o.nextDrop.max) : 'ZÉRO'} par jour` : `Au palier zéro depuis le ${fmt(o.zero)} · ${o.zeroStreak} jour${o.zeroStreak > 1 ? 's' : ''} sans rien`}
          {s.holdDays ? ` · paliers allongés de ${s.holdDays} j` : ''}
        </div>
      </Card>

      {/* Semaine */}
      {o.week.length > 0 && <>
        <SectionTitle>Ta semaine</SectionTitle>
        <Card style={{ marginBottom: 12, display: 'flex', alignItems: 'flex-end', gap: 6, height: 120 }}>
          {o.week.map(d => {
            const max = Math.max(1, ...o.week.map(x => Math.max(x.taken, x.allowed)));
            return (
              <div key={d.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
                <div style={{ fontSize: 11, color: T.muted }}>{d.taken}</div>
                <div style={{ width: '70%', height: `${(d.taken / max) * 70}%`, minHeight: 3, borderRadius: 4, background: d.taken > d.allowed ? T.bad : T.ok }} />
                <div style={{ fontSize: 11, color: T.faint }}>{fmt(d.date).split(' ')[0]}</div>
              </div>
            );
          })}
        </Card>
      </>}

      {o.insight && o.insight.days.length >= 5 && <WhyCard ins={o.insight} today={o.today} onTell={d => { setCauseDay(d); setSheet('cause'); }} />}

      {o.riskHours.length > 0 && (
        <Card accent={T.warn} style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 620 }}><Ico e="⏰" />Tes heures à risque : {o.riskHours.map(h => `${h}h`).join(', ')}</div>
          <div style={{ fontSize: 12.5, color: T.muted, marginTop: 4 }}>Dzaryx te prévient 15 min avant, avec tes plans « si… alors… ».</div>
        </Card>
      )}
      {o.victories.length > 0 && (
        <Card style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 620, marginBottom: 6 }}><Ico e="🏆" />Tes victoires</div>
          {o.victories.slice(0, 5).map(v => <div key={v.at} style={{ fontSize: 13.5, padding: '4px 0', color: T.text }}>• {v.text} <span style={{ color: T.faint, fontSize: 12 }}>{fmt(v.at.slice(0, 10))}</span></div>)}
        </Card>
      )}
      {o.triggers.length > 0 && (
        <Card style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 620, marginBottom: 8 }}><Ico e="🎯" />Ce qui déclenche tes envies</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{o.triggers.map(t => <Badge key={t.trigger} color={T.warn}>{t.trigger} · {t.n}</Badge>)}</div>
          <div style={{ fontSize: 12.5, color: T.muted, marginTop: 8 }}>Dzaryx prépare ces moments-là à l'avance.</div>
        </Card>
      )}

      <Card style={{ marginBottom: 12 }}>
        <div style={{ fontWeight: 620, marginBottom: 6 }}><Ico e="💡" />Ce qui revient quand tu arrêtes</div>
        <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.55 }}>
          Les premiers jours après chaque marche peuvent être durs (fatigue, nervosité, sommeil). Puis, semaine après semaine : l'énergie, l'esprit clair, l'envie, le rire. Le corps se répare — laisse-lui quelques semaines.
        </div>
      </Card>

      {o.safety && o.safety.length > 0 && (
        <Card accent={T.warn} style={{ marginTop: 12 }}>
          <div style={{ fontWeight: 620, marginBottom: 6 }}><Ico e="⚠️" />Sécurité</div>
          {o.safety.map((r, i) => <div key={i} style={{ fontSize: 13, color: T.muted, lineHeight: 1.45, marginTop: 4 }}>• {r}</div>)}
        </Card>
      )}

      <SosCard sos={o.sos} />

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        {!s.finishedAt && o.allowed === 0 && <Btn color={T.ok} onClick={async () => { if ((await askOk('Tu confirmes : c\'est bon, tu as arrêté complètement ?'))) void act({ action: 'finish', confirm: true }, '🕊️ Bravo. Tout est arrêté.'); }}><Ico e="🏁" />C'est bon, j'ai arrêté</Btn>}
        <Btn onClick={() => setSheet('plan')}><Ico e="⚙️" />Heures de prise</Btn>
        <Btn onClick={() => setSheet('doc')}><Ico e="🩺" />Médecin</Btn>
      </div>

      {sheet === 'sos' && <SosSheet why={s.why} busy={busy} onClose={() => setSheet(null)} onAct={async b => { await act(b, b['action'] === 'resiste' ? '💪 Tenue ! Chaque envie tenue rend la suivante plus faible.' : '✅ Noté'); }} />}
      {sheet === 'sym' && <SymSheet onClose={() => setSheet(null)} onSave={async b => { await act(b); setSheet(null); }} />}
      {sheet === 'doc' && <DocSheet status={s.doctor.status} onReport={() => void act({ action: 'rapport_medecin' }, '📋 Rapport envoyé sur Telegram')} onClose={() => setSheet(null)} onSave={async b => { await act({ action: 'medecin', ...b }); setSheet(null); }} />}
      {sheet === 'why' && <WhySheet ally={s.ally} onAlly={async (n, ph) => { await act({ action: 'allie', text: n, phone: ph }, '🤝 Allié enregistré'); }} why={s.why} consequence={s.consequence} ifThen={s.ifThen ?? []} letter={s.letter ?? ''} onIfThen={async t => { await act({ action: 'si_alors', text: t }, '✅ Plan gardé'); }} onLetter={async t => { await act({ action: 'lettre', text: t }, '✉️ Lettre gardée'); }} onClose={() => setSheet(null)} onAdd={async w => { await act({ action: 'pourquoi', why: w }, '❤️ Gardé. Dzaryx te le rappellera.'); }} onConsequence={async t => { await act({ action: 'consequence', text: t }); }} />}
      {sheet === 'bank' && <BankSheet o={o} onClose={() => setSheet(null)} onAct={async b => { await act({ action: 'recompense', ...b }); }} />}
      {sheet === 'back' && <BackSheet onClose={() => setSheet(null)} onSave={async b => { await act({ action: 'retour', ...b }, '✨ Noté. On compare chaque semaine.'); setSheet(null); }} />}
      {sheet === 'take' && <TakeSheet o={o} busy={busy} onClose={() => setSheet(null)} onAct={async (b, ok) => { await act(b, ok); setSheet(null); }} />}
      {sheet === 'calm' && <CalmSheet onClose={() => setSheet(null)} onDone={() => void act({ action: 'calme', n: 5 }, '🌬️ 5 minutes de calme. Bien joué.')} />}
      {sheet === 'cause' && o.insight && <CauseSheet day={causeDay} causes={o.insight.causes} busy={busy} onClose={() => setSheet(null)} onSave={async b => { await act({ action: 'cause', ...b }, '🔎 Noté. Dzaryx s\'en sert pour la prochaine fois.'); setSheet(null); }} />}
      {sheet === 'plan' && <PlanSheet o={o} onClose={() => setSheet(null)} onTimes={async t => { await act({ action: 'times', times: t }, '✅ Heures enregistrées'); }} />}
    </Screen>
  );
}

function Ring({ taken, allowed }: { taken: number; allowed: number }) {
  const r = 34, c = 2 * Math.PI * r, p = allowed ? Math.min(1, taken / allowed) : taken ? 1 : 0;
  const col = taken > allowed ? T.bad : DOVE;
  return (
    <svg width="84" height="84" viewBox="0 0 84 84" style={{ flexShrink: 0 }}>
      <circle cx="42" cy="42" r={r} fill="none" stroke="rgba(var(--dz-ink-rgb),0.34)" strokeWidth="8" />
      <circle cx="42" cy="42" r={r} fill="none" stroke={col} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 42 42)" />
      <text x="42" y="48" textAnchor="middle" fontSize="20" fontWeight="800" fill={T.text}>{allowed ? Math.max(0, allowed - taken) : '🕊'}</text>
    </svg>
  );
}

function Stairs({ steps, today }: { steps: Step[]; today: string }) {
  const top = Math.max(1, ...steps.map(s => s.max));
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 70, marginTop: 12 }}>
      {steps.map((st, i) => {
        const cur = st.from <= today && (steps[i + 1]?.from ?? '9999') > today;
        const past = (steps[i + 1]?.from ?? '9999') <= today;
        return (
          <div key={st.from} title={`${fmt(st.from)} : ${st.max}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
            <div style={{ fontSize: 11, color: cur ? DOVE : T.faint, marginBottom: 2 }}>{st.max || '🕊'}</div>
            <div style={{ width: '100%', height: `${Math.max(6, (st.max / top) * 52)}px`, borderRadius: 4, background: cur ? DOVE : past ? tone(T.ok, 0.5) : 'rgba(var(--dz-ink-rgb),0.06)', boxShadow: cur ? `0 0 12px ${tone(DOVE, 0.6)}` : undefined }} />
          </div>
        );
      })}
    </div>
  );
}

function SosCard({ sos }: { sos: string[] }) {
  return (
    <Card accent={T.bad} style={{ marginTop: 4 }}>
      <div style={{ fontWeight: 620, marginBottom: 6 }}><Ico e="🆘" />Si ça va vraiment mal</div>
      {sos.map(l => { const num = l.match(/\d[\d ]{2,}\d/)?.[0]?.replace(/\s/g, ''); return (
        <a key={l} href={num ? `tel:${num}` : undefined} style={{ display: 'block', fontSize: 13, color: T.text, textDecoration: 'none', padding: '5px 0', lineHeight: 1.4 }}>{l}</a>); })}
      <div style={{ fontSize: 12, color: T.faint, marginTop: 6 }}>Convulsion, malaise, idées noires, douleur dans la poitrine, hallucinations → 112 tout de suite.</div>
    </Card>
  );
}

function Setup({ onStart, busy }: { onStart: (b: Record<string, unknown>) => Promise<void>; busy: boolean }) {
  const [base, setBase] = useState(7);
  const [med, setMed] = useState('');
  const [times, setTimes] = useState(['07:30', '11:30', '15:30', '19:30']);
  const [why, setWhy] = useState('');
  return (
    <Card accent={DOVE} style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 15, fontWeight: 620, marginBottom: 6 }}>On commence ensemble</div>
      <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, marginBottom: 14 }}>
        On ne s'arrête jamais d'un coup (dangereux). On descend d'un demi-comprimé toutes les quelques jours jusqu'à zéro, en environ un mois. Ton médecin valide le plan. Si le manque est trop fort, la marche dure plus longtemps — on ne remonte jamais.
      </div>
      <Field label="Combien de DEMI-comprimés par jour en ce moment ?" hint="Compte large : 1 comprimé entier = 2 demis. Mieux vaut partir de la vraie dose.">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Btn onClick={() => setBase(b => Math.max(1, b - 1))}>−</Btn>
          <div style={{ fontSize: 26, fontWeight: 660, minWidth: 40, textAlign: 'center' }}>{base}</div>
          <Btn onClick={() => setBase(b => Math.min(30, b + 1))}>+</Btn>
          <div style={{ color: T.muted, fontSize: 13 }}>= {String(base / 2).replace('.', ',')} comprimé{base > 2 ? 's' : ''}</div>
        </div>
      </Field>
      <Field label="Le médicament (reste privé)"><input style={inputStyle} value={med} onChange={e => setMed(e.target.value)} placeholder="Nom" /></Field>
      <Field label="Tes heures de prise" hint="Pas au réveil : la première après l'eau, la douche, le sport.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
          {times.map((t, i) => <input key={i} aria-label={`Heure ${i + 1}`} type="time" style={{ ...inputStyle, padding: '0 6px' }} value={t} onChange={e => setTimes(ts => ts.map((x, j) => j === i ? e.target.value : x))} />)}
        </div>
      </Field>
      <Field label="Pourquoi tu arrêtes ?" hint="Dzaryx te le rappellera à chaque envie."><textarea style={{ ...inputStyle, minHeight: 80, padding: 12 }} value={why} onChange={e => setWhy(e.target.value)} placeholder="Ce que tu veux retrouver…" /></Field>
      <Btn variant="primary" color={DOVE} disabled={busy} style={{ width: '100%' }} onClick={() => onStart({ baseline: base, med: med || undefined, times: times.filter(Boolean), why: why || undefined })}><Ico e="🕊️" />Commencer mon plan</Btn>
    </Card>
  );
}

function SosSheet({ why, onClose, onAct, busy }: { why: string[]; onClose: () => void; onAct: (b: Record<string, unknown>) => Promise<void>; busy: boolean }) {
  const [trigger, setTrigger] = useState('');
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [phase, setPhase] = useState(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (tick.current) clearInterval(tick.current); }, []);
  const start = async () => {
    await onAct({ action: 'envie', trigger: trigger || undefined });
    setStarted(Date.now());
    tick.current = setInterval(() => { setNow(Date.now()); setPhase(p => p + 1); }, 1000);
  };
  const left = started ? Math.max(0, 600 - Math.floor((now - started) / 1000)) : 600;
  const cycle = phase % 14, label = cycle < 4 ? 'Inspire…' : cycle < 8 ? 'Bloque…' : 'Souffle doucement…';
  const scale = cycle < 4 ? 0.6 + cycle * 0.1 : cycle < 8 ? 1 : 1 - (cycle - 8) * 0.066;
  return (
    <Sheet title="🔥 L'envie va passer" subtitle="Elle monte, atteint un pic, et redescend en 10 à 20 minutes." onClose={onClose} accent={T.bad} fixed z={90}
      footer={started ? <>
        <Btn variant="primary" color={T.ok} style={{ flex: 1 }} disabled={busy} onClick={async () => { await onAct({ action: 'resiste' }); onClose(); }}><Ico e="💪" />Passée, j'ai tenu</Btn>
        <Btn color={T.bad} disabled={busy} onClick={async () => { await onAct({ action: 'prise', n: 1, note: 'après une envie' }); onClose(); }}>J'ai craqué</Btn>
      </> : undefined}>
      {!started ? <>
        <div style={{ fontSize: 13.5, color: T.muted, marginBottom: 10 }}>Qu'est-ce qui la déclenche ?</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
          {TRIGGERS.map(t => <Btn key={t} variant={trigger === t ? 'primary' : 'soft'} color={T.warn} onClick={() => setTrigger(t)}>{t}</Btn>)}
        </div>
        <Btn variant="danger" style={{ width: '100%' }} disabled={busy} onClick={start}>Démarrer les 10 minutes</Btn>
      </> : <>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 0 16px' }}>
          <div style={{ width: 150, height: 150, borderRadius: '50%', background: `radial-gradient(circle, ${tone(DOVE, 0.55)}, ${tone(DOVE, 0.08)})`, transform: `scale(${scale})`, transition: 'transform 1s linear', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontSize: 26, fontWeight: 660 }}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div>
          </div>
          <div style={{ fontSize: 17, fontWeight: 620, marginTop: 14 }}>{label}</div>
        </div>
        <Btn style={{ width: '100%', marginBottom: 8 }} disabled={busy} onClick={() => onAct({ action: 'ma_voix' })}><Ico e="🎙️" />Écouter ma propre voix (Telegram)</Btn>
        {['💧 Un grand verre d\'eau froide, lentement', '🚶 Marche 10 minutes, dehors si tu peux', '🔁 Change de pièce, mets ta musique', '📞 Dis à Dzaryx « appelle-moi »'].map(x => <div key={x} style={{ fontSize: 14, padding: '6px 0' }}>{x}</div>)}
        {why.length > 0 && <Card accent={DOVE} style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12, color: T.muted, marginBottom: 4 }}>Pourquoi tu fais ça</div>
          {why.map(w => <div key={w} style={{ fontSize: 14, fontWeight: 600, padding: '3px 0' }}>❤️ {w}</div>)}
        </Card>}
      </>}
    </Sheet>
  );
}

function SymSheet({ onClose, onSave }: { onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<void> }) {
  const [score, setScore] = useState(3);
  const [mood, setMood] = useState(5);
  const [sel, setSel] = useState<string[]>([]);
  return (
    <Sheet title="🤒 Comment je me sens" onClose={onClose} fixed z={90} footer={<Btn variant="primary" color={DOVE} style={{ flex: 1 }} onClick={async () => { await onSave({ action: 'humeur', score: mood }); await onSave({ action: 'symptomes', score, symptoms: sel }); }}>Enregistrer</Btn>}>
      <Field label={`Manque : ${score}/10`}><input type="range" min={0} max={10} value={score} onChange={e => setScore(Number(e.target.value))} style={{ width: '100%' }} /></Field>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
        {SYMPTOMS.map(x => <Btn key={x} variant={sel.includes(x) ? 'primary' : 'soft'} color={T.warn} onClick={() => setSel(l => l.includes(x) ? l.filter(y => y !== x) : [...l, x])}>{x}</Btn>)}
      </div>
      <Field label={`Moral : ${mood}/10`}><input type="range" min={1} max={10} value={mood} onChange={e => setMood(Number(e.target.value))} style={{ width: '100%' }} /></Field>
      <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>Manque fort 2 jours de suite → Dzaryx allonge la marche. On ne remonte jamais.</div>
    </Sheet>
  );
}

function DocSheet({ status, onClose, onSave, onReport }: { status: string; onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<void>; onReport: () => void }) {
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  return (
    <Sheet title="🩺 Mon médecin" onClose={onClose} fixed z={90}>
      <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5, marginBottom: 12 }}>
        À lui dire : « Je veux arrêter. J'en prends environ X demis par jour depuis des années. Je suis tout le temps fatigué, sans moral, sans envie. » À lui demander : valider le plan, de l'aide pour le manque, un soutien pour le moral (psychologue de 1re ligne : 11 €, 1re séance gratuite), une prise de sang (fatigue).
      </div>
      {status === 'a_appeler' && <>
        <Field label="RDV pris pour le…"><input type="datetime-local" style={inputStyle} value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Btn variant="primary" color={DOVE} style={{ width: '100%', marginBottom: 14 }} disabled={!date} onClick={() => onSave({ status: 'rdv_pris', date })}><Ico e="📅" />J'ai pris RDV</Btn>
      </>}
      <Field label="Ce qu'il a dit (après la consultation)"><textarea style={{ ...inputStyle, minHeight: 70, padding: 12 }} value={note} onChange={e => setNote(e.target.value)} /></Field>
      <Btn color={T.ok} style={{ width: '100%', marginBottom: 8 }} onClick={() => onSave({ status: 'vu', note })}><Ico e="✅" />Je l'ai vu</Btn>
      <Btn style={{ width: '100%' }} onClick={() => onReport()}><Ico e="📋" />Mon rapport pour le médecin (Telegram)</Btn>
    </Sheet>
  );
}

function WhySheet({ ally, onAlly, why, consequence, ifThen, letter, onClose, onAdd, onConsequence, onIfThen, onLetter }: { ally?: { name: string; phone?: string }; onAlly: (n: string, ph: string) => Promise<void>; why: string[]; consequence?: string; ifThen: string[]; letter: string; onClose: () => void; onAdd: (w: string) => Promise<void>; onConsequence: (t: string) => Promise<void>; onIfThen: (t: string) => Promise<void>; onLetter: (t: string) => Promise<void> }) {
  const [w, setW] = useState('');
  const [c, setC] = useState(consequence ?? '');
  const [si, setSi] = useState('');
  const [l, setL] = useState(letter);
  const [an, setAn] = useState(ally?.name ?? '');
  const [ap, setAp] = useState(ally?.phone ?? '');
  return (
    <Sheet title="❤️ Mes raisons" subtitle="Ce que tu veux retrouver" onClose={onClose} fixed z={90}>
      {why.map(x => <Card key={x} accent={DOVE} pad={10} style={{ marginBottom: 6 }}>{x}</Card>)}
      <Field label="Ajouter une raison"><input style={inputStyle} value={w} onChange={e => setW(e.target.value)} placeholder="Jouer avec mon fils sans être crevé…" /></Field>
      <Btn variant="primary" color={DOVE} disabled={!w.trim()} style={{ width: '100%', marginBottom: 18 }} onClick={async () => { await onAdd(w.trim()); setW(''); }}>Ajouter</Btn>
      <Field label="Mon engagement si je dépasse" hint="Choisi par toi, Dzaryx te le rappellera (ex. 20 € à une association, pas de téléphone ce soir…)"><input style={inputStyle} value={c} onChange={e => setC(e.target.value)} /></Field>
      <Btn onClick={() => onConsequence(c.trim())} style={{ width: '100%', marginBottom: 18 }}>Enregistrer l'engagement</Btn>
      <SectionTitle>Mes plans « si… alors… »</SectionTitle>
      {ifThen.map(x => <Card key={x} pad={10} style={{ marginBottom: 6, fontSize: 13.5 }}>{x}</Card>)}
      <Field label="Nouveau plan" hint="Prouvé : décider à l'avance quoi faire double les chances de tenir."><input style={inputStyle} value={si} onChange={e => setSi(e.target.value)} placeholder="Si je me réveille avec l'envie, alors je bois 2 verres d'eau et je fais 20 pompes" /></Field>
      <Btn disabled={!si.trim()} style={{ width: '100%', marginBottom: 18 }} onClick={async () => { await onIfThen(si.trim()); setSi(''); }}>Ajouter le plan</Btn>
      <SectionTitle>Ma lettre à moi-même</SectionTitle>
      <Field label="Pour les moments durs" hint="Dzaryx te la relira au jour zéro et si tu craques."><textarea style={{ ...inputStyle, minHeight: 110, padding: 12 }} value={l} onChange={e => setL(e.target.value)} placeholder="Kouider, si tu lis ça…" /></Field>
      <Btn disabled={!l.trim()} style={{ width: '100%', marginBottom: 18 }} onClick={() => onLetter(l.trim())}>Garder ma lettre</Btn>
      <SectionTitle>Mon allié (facultatif)</SectionTitle>
      <div style={{ fontSize: 12.5, color: T.muted, marginBottom: 8, lineHeight: 1.45 }}>Une personne de confiance que TU pourrais appeler dans un moment dur. Dzaryx te proposera de l'appeler — il ne la contactera jamais lui-même.</div>
      <Field label="Prénom"><input style={inputStyle} value={an} onChange={e => setAn(e.target.value)} /></Field>
      <Field label="Numéro"><input style={inputStyle} inputMode="tel" value={ap} onChange={e => setAp(e.target.value)} /></Field>
      <Btn disabled={!an.trim()} style={{ width: '100%' }} onClick={() => onAlly(an.trim(), ap.trim())}>Enregistrer mon allié</Btn>
    </Sheet>
  );
}

function PlanSheet({ o, onClose, onTimes }: { o: Overview; onClose: () => void; onTimes: (t: string[]) => Promise<void> }) {
  const s = o.state!;
  const [times, setTimes] = useState(s.times);
  return (
    <Sheet title="Le plan" subtitle={s.doctorPlan ? 'Plan donné par ton médecin' : 'À faire valider par ton médecin'} onClose={onClose} fixed z={90}>
      {s.steps.map((st, i) => {
        const cur = st.from <= o.today && (s.steps[i + 1]?.from ?? '9999') > o.today;
        return <div key={st.from} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', borderBottom: `1px solid ${T.line}`, color: cur ? DOVE : T.text, fontWeight: cur ? 640 : 400 }}>
          <span>{st.max ? `Étape ${i + 1}` : '🏁 Jour zéro'} · {fmt(st.from)}</span><span>{st.max ? `${demis(st.max)} / jour` : 'plus rien'}</span>
        </div>;
      })}
      <SectionTitle>Heures de prise</SectionTitle>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, marginBottom: 10 }}>
        {times.map((t, i) => <input key={i} aria-label={`Heure ${i + 1}`} type="time" style={{ ...inputStyle, padding: '0 6px' }} value={t} onChange={e => setTimes(ts => ts.map((x, j) => j === i ? e.target.value : x))} />)}
      </div>
      <Btn variant="primary" color={DOVE} style={{ width: '100%' }} onClick={() => onTimes(times.filter(Boolean))}>Enregistrer les heures</Btn>
      <div style={{ fontSize: 12.5, color: T.muted, marginTop: 12, lineHeight: 1.45 }}>Le médecin te donne un autre rythme ? Dis-le à Dzaryx (« mon médecin dit… ») : il remplace le plan.</div>
    </Sheet>
  );
}

function BankSheet({ o, onClose, onAct }: { o: Overview; onClose: () => void; onAct: (b: Record<string, unknown>) => Promise<void> }) {
  const [name, setName] = useState('');
  const [cost, setCost] = useState('');
  const b = o.bank!, rewards = o.state?.rewards ?? [];
  return (
    <Sheet title="💰 Ta cagnotte" subtitle={`${eur(b.balance)} · ${eur(b.earned)} gagnés`} onClose={onClose} fixed z={90} accent={T.warn}>
      <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, marginBottom: 12 }}>
        Chaque jour où tu notes ta vérité ET restes dans le plan rapporte plus que la veille (2 € → 10 €). Un écart remet le gain à 2 € ; 3 jours validés et tu retrouves ton niveau. C'est la méthode la plus prouvée pour arrêter. Mets ces euros de côté pour de vrai (c'est l'argent que tu ne mets plus dans les boîtes) et dépense-les pour toi et ta famille.
      </div>
      <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 50, marginBottom: 14 }}>
        {b.days.map(d => <div key={d.date} title={`${d.date} +${d.gain}`} style={{ flex: 1, height: `${Math.max(4, d.gain * 4.5)}px`, borderRadius: 3, background: d.gain ? T.warn : T.bad }} />)}
      </div>
      {rewards.map(r => (
        <Card key={r.name} pad={10} style={{ marginBottom: 6, display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, fontSize: 14 }}>{r.at ? '✅' : '🎁'} {r.name} <span style={{ color: T.muted }}>· {r.cost} €</span></div>
          {!r.at && <Btn color={T.ok} disabled={b.balance < r.cost} onClick={() => onAct({ claim: true, text: r.name })}>{b.balance >= r.cost ? 'Je la prends' : `${Math.ceil(r.cost - b.balance)} € encore`}</Btn>}
        </Card>
      ))}
      <Field label="Nouvelle récompense"><input style={inputStyle} value={name} onChange={e => setName(e.target.value)} placeholder="Resto avec ma femme" /></Field>
      <Field label="Prix (€)"><input style={inputStyle} inputMode="numeric" value={cost} onChange={e => setCost(e.target.value.replace(/[^\d]/g, ''))} /></Field>
      <Btn variant="primary" disabled={!name.trim() || !Number(cost)} style={{ width: '100%' }} onClick={async () => { await onAct({ text: name.trim(), cost: Number(cost) }); setName(''); setCost(''); }}>Ajouter</Btn>
    </Sheet>
  );
}

function BackSheet({ onClose, onSave }: { onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<void> }) {
  const [v, setV] = useState({ energie: 5, joie: 5, clarte: 5 });
  const labels = { energie: '⚡ Énergie', joie: '😄 Joie', clarte: '🧠 Esprit clair' } as const;
  return (
    <Sheet title="✨ Ce qui revient" subtitle="Cette semaine, de 1 à 10" onClose={onClose} fixed z={90} footer={<Btn variant="primary" style={{ flex: 1 }} onClick={() => onSave(v)}>Enregistrer</Btn>}>
      {(Object.keys(labels) as Array<keyof typeof labels>).map(k => (
        <Field key={k} label={`${labels[k]} : ${v[k]}/10`}><input type="range" min={1} max={10} value={v[k]} onChange={e => setV(x => ({ ...x, [k]: Number(e.target.value) }))} style={{ width: '100%' }} /></Field>
      ))}
      <div style={{ fontSize: 12.5, color: T.muted }}>Ce que ce produit éteint revient en général sur plusieurs semaines. Ces notes te montreront la preuve.</div>
    </Sheet>
  );
}

function TakeSheet({ o, busy, onClose, onAct }: { o: Overview; busy: boolean; onClose: () => void; onAct: (b: Record<string, unknown>, ok: string) => Promise<void> }) {
  const [halves, setHalves] = useState(1);
  const [mode, setMode] = useState<'now' | 'today' | 'hier'>('now');
  const [byMoment, setByMoment] = useState(true);
  const [parts, setParts] = useState<Record<string, number>>({});
  const partsSum = Object.values(parts).reduce((a, b) => a + b, 0);
  const cp = (h: number) => `${String(h / 2).replace('.', ',')} comprimé${h > 2 ? 's' : ''}`;
  const after = mode === 'now' ? o.taken + halves : halves;
  return (
    <Sheet title="💊 Combien exactement ?" subtitle="La vérité, même si c'est plus. Pas de jugement." onClose={onClose} fixed z={90}
      footer={mode !== 'now' && byMoment
        ? <Btn variant="primary" style={{ flex: 1 }} disabled={busy} onClick={() => onAct({ action: 'journee', date: mode === 'hier' ? 'hier' : undefined, ...parts }, '✅ Journée notée par moment. Merci.')}>{`${mode === 'hier' ? 'Hier' : "Aujourd'hui"} = ${demis(partsSum)}, par moment`}</Btn>
        : <Btn variant="primary" style={{ flex: 1 }} disabled={busy} onClick={() => onAct(mode === 'now' ? { action: 'prise', n: halves } : { action: 'total', n: halves, date: mode === 'hier' ? 'hier' : undefined }, '✅ Noté. Merci de dire la vérité.')}>
        {mode === 'now' ? `Noter ${demis(halves)} (${cp(halves)})` : `Total ${mode === 'hier' ? "d'hier" : "d'aujourd'hui"} = ${demis(halves)}`}</Btn>}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
        {([['now', 'Je viens de prendre'], ['today', "Total d'aujourd'hui"], ['hier', "Total d'hier"]] as const).map(([k, l]) =>
          <Btn key={k} variant={mode === k ? 'primary' : 'soft'} style={{ flex: 1, padding: '0 6px', whiteSpace: 'normal', fontSize: 12.5 }} onClick={() => { setMode(k); setHalves(k === 'now' ? 1 : o.taken || 1); }}>{l}</Btn>)}
      </div>
      {mode !== 'now' && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          <Btn variant={byMoment ? 'primary' : 'soft'} style={{ flex: 1, fontSize: 12.5 }} onClick={() => setByMoment(true)}>⏰ Par moment (mieux)</Btn>
          <Btn variant={!byMoment ? 'primary' : 'soft'} style={{ flex: 1, fontSize: 12.5 }} onClick={() => setByMoment(false)}>Juste le total</Btn>
        </div>
      )}
      {mode !== 'now' && byMoment ? (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 12.5, color: T.muted, marginBottom: 8 }}>Combien de demis à chaque moment ? C'est ce qui permet de voir OÙ ça se joue.</div>
          {MOMENT_ROWS.map(([k, l]) => (
            <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' }}>
              <div style={{ flex: 1, fontSize: 14 }}>{l}</div>
              <Btn onClick={() => setParts(p => ({ ...p, [k]: Math.max(0, (p[k] ?? 0) - 1) }))}>−</Btn>
              <div style={{ width: 36, textAlign: 'center', fontWeight: 660, fontSize: 17 }}>{String(parts[k] ?? 0)}</div>
              <Btn onClick={() => setParts(p => ({ ...p, [k]: Math.min(20, (p[k] ?? 0) + 1) }))}>+</Btn>
            </div>
          ))}
          {mode === 'today' && <div style={{ textAlign: 'center', fontSize: 13, marginTop: 6, color: partsSum > o.allowed ? T.bad : T.muted }}>Total : {demis(partsSum)} sur {demis(o.allowed)} autorisés</div>}
        </div>
      ) : <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
        {[0.5, 1, 2, 3, 4, 5, 6].map(h => <Btn key={h} variant={halves === h ? 'primary' : 'soft'} onClick={() => setHalves(h)}>{h === 0.5 ? '¼' : h % 2 ? `${(h - 1) / 2 || ''}½` : `${h / 2}`}</Btn>)}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, marginBottom: 10 }}>
        <Btn onClick={() => setHalves(h => Math.max(mode === 'now' ? 0.5 : 0, h - 0.5))}>−</Btn>
        <div style={{ textAlign: 'center', minWidth: 120 }}>
          <div style={{ fontSize: 30, fontWeight: 660 }}>{String(halves / 2).replace('.', ',')}</div>
          <div style={{ fontSize: 12.5, color: T.muted }}>comprimé{halves > 2 ? 's' : ''} = {demis(halves)}</div>
        </div>
        <Btn onClick={() => setHalves(h => Math.min(30, h + 0.5))}>+</Btn>
      </div>
      {mode !== 'hier' && <div style={{ textAlign: 'center', fontSize: 13, color: after > o.allowed ? T.bad : T.muted }}>Aujourd'hui ça fera {demis(after)} sur {demis(o.allowed)} autorisés{after > o.allowed ? ' — au-dessus du plan, mais note-le quand même.' : '.'}</div>}
      </>}
      {o.taken > 0 && <Btn variant="ghost" style={{ width: '100%', marginTop: 14 }} onClick={() => onAct({ action: 'annuler' }, '↩️ Dernière prise annulée')}><Ico e="↩️" />Annuler la dernière prise notée (erreur)</Btn>}
    </Sheet>
  );
}

function CalmSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  // Cohérence cardiaque : 6 respirations par minute (5 s inspire, 5 s expire) pendant 5 minutes — calme le stress et l'envie
  const [t, setT] = useState(0);
  const sent = useRef(false);
  useEffect(() => { const id = setInterval(() => setT(x => x + 1), 1000); return () => clearInterval(id); }, []);
  useEffect(() => { if (t >= 300 && !sent.current) { sent.current = true; onDone(); } }, [t, onDone]);
  const inhale = t % 10 < 5, left = Math.max(0, 300 - t);
  return (
    <Sheet title="🌬️ Calme — 5 minutes" subtitle="Suis le cercle : il grandit, tu inspires ; il rétrécit, tu souffles." onClose={onClose} fixed z={90} accent={T.violet}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '10px 0 20px' }}>
        <div style={{ width: 180, height: 180, borderRadius: '50%', background: `radial-gradient(circle, ${tone(T.violet, 0.55)}, ${tone(T.violet, 0.06)})`, transform: `scale(${inhale ? 1 : 0.55})`, transition: 'transform 5s ease-in-out', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ fontSize: 24, fontWeight: 660 }}>{left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '✓'}</div>
        </div>
        <div style={{ fontSize: 19, fontWeight: 620, marginTop: 18 }}>{left ? (inhale ? 'Inspire par le nez…' : 'Souffle doucement…') : 'Bravo. Ton corps est plus calme.'}</div>
        <div style={{ fontSize: 12.5, color: T.muted, marginTop: 10, textAlign: 'center', lineHeight: 1.45 }}>La cohérence cardiaque (6 respirations par minute) fait baisser le stress en quelques minutes. Trois fois par jour, c'est encore mieux.</div>
      </div>
    </Sheet>
  );
}

// 25/11 : « il cherche la cause, le pourquoi du comment » — jours où il prend plus, pistes croisées, ce qu'il a dit.
const CAUSE_EMOJI: Record<string, string> = { rebond: '🔁', manque: '😣', stress: '😤', travail: '💼', fatigue: '😴', famille: '🏠', ennui: '🫥', douleur: '🤕', habitude: '✋', tristesse: '🌧️', angoisse: '😰', autre: '💬' };
function WhyCard({ ins, today, onTell }: { ins: NonNullable<Overview['insight']>; today: string; onTell: (d: string) => void }) {
  const days = ins.days.slice(-14);
  const max = Math.max(1, ...days.map(d => Math.max(d.taken, d.allowed)));
  return (
    <Card accent={DOVE} style={{ marginBottom: 12 }}>
      <div style={{ fontWeight: 620, marginBottom: 4 }}><Ico e="🔎" />Pourquoi tu prends plus certains jours</div>
      <div style={{ fontSize: 12, color: T.muted, marginBottom: 10 }}>14 derniers jours notés · rouge = au-dessus ou forte hausse · orange = jour très bas (risque de rebond le lendemain)</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 90 }}>
        {days.map(d => {
          const low = d.taken <= d.allowed - 2;
          return (
            <div key={d.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, height: '100%', justifyContent: 'flex-end' }}>
              <div style={{ fontSize: 11, color: T.muted }}>{d.causes[0] ? CAUSE_EMOJI[d.causes[0]] ?? '•' : String(d.taken).replace('.', ',')}</div>
              <div title={`${d.taken} / ${d.allowed}`} style={{ width: '75%', height: `${(d.taken / max) * 70}%`, minHeight: 3, borderRadius: 3, background: d.high ? T.bad : low ? T.warn : T.ok }} />
              <div style={{ fontSize: 11, color: T.faint }}>{d.date.slice(8)}</div>
            </div>
          );
        })}
      </div>
      <Moments m={ins.moments} />
      {ins.rebound.overAfter > 0 && (
        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 10, background: 'rgba(var(--dz-ink-rgb),0.04)', fontSize: 13, lineHeight: 1.5 }}>
          <b>🔁 Effet rebond</b> : après un jour très bas, tu prends en moyenne {demis(ins.rebound.after)} le lendemain. {ins.rebound.examples.slice(-2).join(' · ')}.
          <div style={{ color: T.muted, marginTop: 4 }}>Le corps aime la régularité : ton autorisé à l'heure chaque jour vaut mieux qu'un jour à zéro suivi d'un jour à 8.</div>
        </div>
      )}
      {ins.leads.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 620, marginBottom: 4 }}>Ce qui revient ces jours-là</div>
          {ins.leads.slice(0, 4).map(l => <div key={l.key} style={{ fontSize: 13, color: T.text, padding: '3px 0', lineHeight: 1.45 }}>{CAUSE_EMOJI[l.key] ?? '•'} {l.txt}</div>)}
        </div>
      )}
      {ins.told.length > 0 && (
        <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {ins.told.map(c => <Badge key={c.cause} color={DOVE}>{CAUSE_EMOJI[c.cause] ?? '•'} {c.label} · {c.n}</Badge>)}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        {ins.unknown.slice(-3).map(d => <Btn key={d} onClick={() => onTell(d)}>❓ {fmt(d)} : pourquoi ?</Btn>)}
        <Btn onClick={() => onTell(today)}>✍️ Dire pourquoi aujourd'hui</Btn>
      </div>
      <div style={{ fontSize: 11.5, color: T.faint, marginTop: 8 }}>Ce sont des pistes, pas un jugement. Dzaryx te propose un plan « si… alors… » pour chaque cause.</div>
    </Card>
  );
}
function CauseSheet({ day, causes, busy, onClose, onSave }: { day: string; causes: Record<string, string>; busy: boolean; onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<void> }) {
  const [c, setC] = useState('');
  const [text, setText] = useState('');
  return (
    <Sheet title={`Pourquoi, le ${fmt(day)} ?`} onClose={onClose}>
      <div style={{ fontSize: 13, color: T.muted, marginBottom: 10 }}>Sans te juger. Choisis ce qui colle le mieux, et raconte en une phrase si tu veux : à quel moment, ce qui s'est passé juste avant, ce que tu t'es dit.</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {Object.entries(causes).map(([k, label]) => (
          <button key={k} onClick={() => setC(k)} style={{ padding: '7px 11px', borderRadius: 999, border: `1px solid ${c === k ? DOVE : T.line}`, background: c === k ? DOVE : 'transparent', color: c === k ? '#fff' : T.text, fontSize: 13, cursor: 'pointer' }}>{CAUSE_EMOJI[k] ?? '•'} {label}</button>
        ))}
      </div>
      <Field label="Ce qui s'est passé (facultatif)"><textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder="ex. réveil à 4h, journée chargée, je me suis dit « juste un demi »…" style={{ ...inputStyle, resize: 'vertical' }} /></Field>
      <Btn color={DOVE} disabled={!c || busy} onClick={() => void onSave({ trigger: c, date: day, ...(text.trim() ? { text: text.trim() } : {}), bouton: true })}>Enregistrer</Btn>
    </Sheet>
  );
}

const MOMENT_ROWS: Array<[string, string]> = [['reveil', '🌅 Réveil'], ['matin', '☕ Matin'], ['midi', '🍽️ Midi'], ['aprem', '🌤️ Après-midi'], ['soir', '🌆 Soir'], ['nuit', '🌙 Nuit']];
function Moments({ m }: { m?: NonNullable<Overview['insight']>['moments'] }) {
  if (!m) return null;
  const days = m.rows[0]?.days ?? 0;
  if (days < 4) return (
    <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 10, background: 'rgba(var(--dz-ink-rgb),0.04)', fontSize: 13, lineHeight: 1.5 }}>
      <b>⏰ À quel moment tu prends le plus ?</b> Pas encore visible : {days} journée{days > 1 ? 's' : ''} où je connais l'heure de chaque prise (il en faut 4). Note ta journée <b>par moment</b> (💊 → Total → ⏰ Par moment), ou dis à Dzaryx « réveil 3, midi 2, soir 3 ».
    </div>
  );
  const max = Math.max(1, ...m.rows.map(r => Math.max(r.avg, r.plan)));
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 620, marginBottom: 6 }}>⏰ Tes moments ({days} jours sûrs) — barre = toi, trait = plan</div>
      {m.rows.filter(r => r.avg > 0 || r.plan > 0).map(r => (
        <div key={r.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0' }}>
          <div style={{ width: 92, fontSize: 12.5 }}>{MOMENT_ROWS.find(x => x[0] === r.key)?.[1] ?? r.label}</div>
          <div style={{ flex: 1, position: 'relative', height: 12, borderRadius: 6, background: 'rgba(var(--dz-ink-rgb),0.05)' }}>
            <div style={{ width: `${(r.avg / max) * 100}%`, height: '100%', borderRadius: 6, background: r.avg > r.plan + 0.4 ? T.bad : T.ok }} />
            {r.plan > 0 && <div style={{ position: 'absolute', top: -3, bottom: -3, left: `${(r.plan / max) * 100}%`, width: 2, background: 'var(--dz-text)' }} />}
          </div>
          <div style={{ width: 54, fontSize: 12, textAlign: 'right', color: T.muted }}>{String(r.avg).replace('.', ',')}/{String(r.plan).replace('.', ',')}</div>
        </div>
      ))}
      {m.top && m.top.avg > m.top.plan && <div style={{ fontSize: 13, marginTop: 4 }}>👉 C'est <b>{m.top.label}</b> que tu dépasses le plus.</div>}
    </div>
  );
}
