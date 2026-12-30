import { errMsg } from '../../services/errors.ts';
import { useState, useEffect, useCallback } from 'react';
import { business, type Referral } from '../../services/api.ts';
import { LoadError, T, Screen, PageHeader, HeadBtn, Sheet, Field, inputStyle, Btn, Card, Badge, Empty, KpiGrid, Kpi, SectionTitle, Segmented, Chips, Avatar, tone } from '../ui/Kit.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { Ico } from '../ui/Icon.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';


export default function ParrainageScreen() {
  const [list, setList] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [reward, setReward] = useState('Priorité haute saison');
  const [busy, setBusy] = useState('');
  const [confirmDel, setConfirmDel] = useState('');
  const [toast, setToast] = useState('');
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2500); };

  const [loadErr, setLoadErr] = useState('');
  const load = useCallback(async () => {
    const quiet = isQuiet(); if (!quiet) setLoadErr('');
    if (!isQuiet()) setLoading(true);
    try { const r = await business.referralsList(); setList(r.referrals ?? []); } catch (e) { if (!quiet) { setList([]); setLoadErr(errMsg(e)); } }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

  const create = async () => {
    setBusy('add');
    try { await business.referralCreate({ referrer_name: name, referrer_phone: phone, reward }); flash('✅ Code créé'); setShow(false); setName(''); setPhone(''); await load(); }
    catch (e) { flash(errMsg(e)); } finally { setBusy(''); }
  };
  const bump = async (r: Referral, delta: number) => {
    setBusy(r.id);
    try { const u = await business.referralUpdate(r.id, { uses: Math.max(0, r.uses + delta) }); setList(xs => xs.map(x => x.id === r.id ? u.referral : x)); }
    catch { flash('Erreur'); } finally { setBusy(''); }
  };
  const del = async (r: Referral) => { setBusy(r.id); try { await business.referralDelete(r.id); setList(xs => xs.filter(x => x.id !== r.id)); } catch { flash('Erreur'); } finally { setBusy(''); } };

  const share = (r: Referral) => {
    const msg = `🚗 Vous descendez à Oran ? Je loue mes voitures chez Fik Conciergerie, à l'aéroport d'Oran. Réservez sur fikconciergerie.com et donnez mon code : *${r.code}* 🙏`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const totalUses = list.reduce((s, r) => s + (r.uses || 0), 0);
  const best = [...list].sort((a, b) => (b.uses || 0) - (a.uses || 0))[0];

  return (
    <Screen toast={toast} header={<PageHeader eyebrow="Croissance" title="Parrainage" subtitle="Un code par client" right={<HeadBtn icon="＋" label="Code" color={T.warn} onClick={() => setShow(true)} />} />}>
      <KpiGrid cols={3}>
        <Kpi value={list.length} label="Codes actifs" color={T.warn} />
        <Kpi value={totalUses} label="Clients amenés" color={T.ok} />
        <Kpi value={best && best.uses ? best.referrer_name?.split(' ')[0] || best.code : '—'} label="Meilleur parrain" color={T.violet} />
      </KpiGrid>

      <SectionTitle>Codes parrain</SectionTitle>
      {loading ? <SkeletonCards count={4} height={92} /> : loadErr ? <LoadError text={loadErr} onRetry={() => void load()} /> : list.length === 0 ? <Empty icon="🎁" title="Aucun code" text="Donne un code à tes meilleurs clients : chaque ami qui réserve avec, c'est une récompense pour eux." action={<Btn variant="primary" onClick={() => setShow(true)}>＋ Créer le premier</Btn>} /> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {list.map(r => (
            <Card key={r.id} accent={T.warn}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Avatar name={r.referrer_name || 'P'} color={T.warn} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 18, fontWeight: 660, color: T.warn, fontFamily: 'ui-monospace, monospace', letterSpacing: '0.06em' }}>{r.code}</div>
                  <div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>{r.referrer_name || 'Parrain'}{r.reward ? ` · ${r.reward}` : ''}</div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, padding: '8px 10px', borderRadius: 13, background: 'rgba(var(--dz-ink-rgb),0.022)', border: `1px solid ${T.line}` }}>
                <span style={{ fontSize: 13.5, color: T.muted }}>Clients amenés</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Btn variant="ghost" onClick={() => void bump(r, -1)} disabled={busy === r.id} style={{ minHeight: 40, padding: '0 14px' }}>−</Btn>
                  <span style={{ minWidth: 26, textAlign: 'center', fontSize: 18, fontWeight: 660, color: T.ok }}>{r.uses}</span>
                  <Btn color={T.ok} onClick={() => void bump(r, 1)} disabled={busy === r.id} style={{ minHeight: 40, padding: '0 14px' }}>＋</Btn>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <Btn onClick={() => share(r)} style={{ flex: 2, background: '#25D366', color: '#ffffff', border: 'none' }}><Ico e="💬" />Partager</Btn>
                <Btn variant="danger" onClick={() => { if (confirmDel === r.id) { void del(r); setConfirmDel(''); } else { setConfirmDel(r.id); setTimeout(() => setConfirmDel(c => c === r.id ? '' : c), 3000); } }} style={{ flex: 1, ...(confirmDel === r.id ? { background: T.bad, color: '#fff' } : {}) }}>{confirmDel === r.id ? 'Confirmer ?' : 'Supprimer'}</Btn>
              </div>
            </Card>
          ))}
        </div>
      )}
      <div style={{ fontSize: 13, color: T.muted, marginTop: 16, lineHeight: 1.5 }}><Ico e="💡" />Quand un client réserve avec un code, touche ＋ sur ce code pour le compter : dès 1 ami amené, le parrain devient prioritaire en haute saison (Dzaryx le prévient avant tout le monde et le marque ⭐ sur WhatsApp).</div>

      {show && (
        <Sheet title="Nouveau code parrain" subtitle="Le code est créé à partir du nom" accent={T.warn} onClose={() => setShow(false)}
          footer={<Btn variant="primary" disabled={busy === 'add' || !name.trim()} onClick={() => void create()} style={{ width: '100%' }}>{busy === 'add' ? 'Création…' : 'Créer le code'}</Btn>}>
          <Field label="Nom du parrain" hint="Un client existant"><input value={name} onChange={e => setName(e.target.value)} placeholder="Ex : Samir Benali" style={inputStyle} /></Field>
          <Field label="Téléphone (facultatif)"><input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" style={inputStyle} /></Field>
          <Field label="Récompense"><input value={reward} onChange={e => setReward(e.target.value)} placeholder="Ex : 10 % de réduction, 1 jour offert" style={inputStyle} /></Field>
        </Sheet>
      )}
    </Screen>
  );
}
