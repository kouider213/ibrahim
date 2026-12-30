import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import { business, type BlogPost } from '../../services/api.ts';
import { StatStrip } from '../ui/Pro.tsx';
import { T, Screen, PageHeader, Field, inputStyle, Btn, Card, LoadError, SectionTitle, tone } from '../ui/Kit.tsx';
import { Ico, Icon } from '../ui/Icon.tsx';
import { contactNow } from '../../services/contact.ts';

export default function NewsletterScreen() {
  const [active, setActive]   = useState<number | null>(null);
  const [subs, setSubs]       = useState<Array<{ email: string; lang?: string; created_at?: string }>>([]);
  const [showList, setShowList] = useState(false);
  const [title, setTitle]     = useState('');
  const [body, setBody]       = useState('');
  const [testEmail, setTestEmail] = useState(() => localStorage.getItem('dz:testmail') || contactNow().email);
  const [busy, setBusy]       = useState('');
  const [result, setResult]   = useState('');
  const [confirmAll, setConfirmAll] = useState(false);

  const [loadErr, setLoadErr] = useState(''), [posts, setPosts] = useState<BlogPost[]>([]), [view, setView] = useState(false);
  const load = useCallback(() => {
    setLoadErr('');
    Promise.all([business.newsletterStats(), business.newsletterList()]).then(([a, l]) => { setActive(a.active); setSubs(l.subscribers ?? []); }).catch(e => setLoadErr(errMsg(e)));
    business.blogList().then(r => setPosts((r.posts ?? []).filter(p => p.published).slice(0, 3))).catch(() => undefined);   // simple raccourci : sans lui la page marche
  }, []);
  useEffect(load, [load]);
  const fromPost = (p: BlogPost) => { setTitle(p.title_fr ?? ''); setBody(`Bonjour,\n\n${p.excerpt_fr || p.title_fr}\n\nLire l’article : https://fikconciergerie.com/blog/${p.slug}\n\nUne question avant de venir à Oran ? Répondez simplement à ce mail ou écrivez-nous sur WhatsApp.\n\nL’équipe FIK Conciergerie`); setResult(''); setConfirmAll(false); };
  const recent = subs.filter(x => (x.created_at ?? '') > new Date(Date.now() - 30 * 86_400_000).toISOString()).length;
  const FLAG: Record<string, string> = { fr: '🇫🇷', ar: '🇩🇿', en: '🇬🇧' };

  const send = async (test: boolean) => {
    if (!title.trim() || !body.trim()) { setResult('❌ Titre + message requis'); return; }
    setBusy(test ? 'test' : 'all'); setResult('');
    try {
      const r = await business.newsletterSend({ title: title.trim(), body: body.trim(), test, testEmail });
      if (r.error) setResult(`❌ ${r.error}`);
      else if (test) setResult(`✅ Test envoyé à ${r.dest || testEmail}`);
      else setResult(`✅ Envoyé à ${r.sent ?? 0}/${r.total ?? 0} abonnés`);
    } catch (e) { setResult(`❌ ${errMsg(e)}`); }
    finally { setBusy(''); setConfirmAll(false); }
  };

  const area = { ...inputStyle, padding: '12px 14px', resize: 'vertical' as const, lineHeight: 1.5 };
  const byLang = (l: string) => subs.filter(s => (s.lang || 'fr') === l).length;
  const ok = result.startsWith('✅');

  return (
    <Screen header={<PageHeader eyebrow="Marketing" title="Newsletter" subtitle="Un mail à tous, dans leur langue" />}>
      {loadErr ? <div style={{ marginBottom: 12 }}><LoadError text={loadErr} onRetry={load} /></div>
        : <StatStrip items={[{ label: 'Abonnés', value: active ?? '—', sub: 'actifs' }, { label: 'Nouveaux', value: active === null ? '—' : recent, sub: 'en 30 jours' }, { label: 'En français', value: active === null ? '—' : byLang('fr'), sub: `${byLang('ar') + byLang('en')} autres langues` }]} />}
      {posts.length > 0 && !title && !body && <Card style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 16, fontWeight: 620, letterSpacing: '-0.02em' }}>Partir d’un article du blog</div>
        <div style={{ fontSize: 13, color: T.muted, margin: '2px 0 4px' }}>Le mail s’écrit tout seul, tu le relis.</div>
        {posts.map((p, i) => <button key={p.id} className="dz-press" onClick={() => fromPost(p)} style={{ width: '100%', minHeight: 48, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', border: 0, borderTop: i ? `1px solid ${T.line}` : 0, background: 'none', color: T.text, fontFamily: T.font, fontSize: 14.5, fontWeight: 560, lineHeight: 1.35, textAlign: 'left', cursor: 'pointer' }}><span style={{ flex: 1 }}>{p.title_fr}</span><Icon name="chevronRight" size={17} color={T.muted} /></button>)}
      </Card>}

      <SectionTitle>Nouvelle campagne</SectionTitle>
      <Card>
        <Field label="Objet du mail"><input value={title} onChange={e => setTitle(e.target.value)} placeholder="Ex : -15 % sur les locations d'été" style={inputStyle} /></Field>
        <Field label="Message" hint="Texte simple — traduit automatiquement pour chaque abonné">
          {view ? <div style={{ background: '#fff', color: '#1a1a1a', borderRadius: 16, padding: 18, fontSize: 15, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><b style={{ display: 'block', fontSize: 18, lineHeight: 1.3, marginBottom: 12 }}>{title || 'Sans objet'}</b>{body || 'Le message est vide.'}</div> : <textarea aria-label="Message" value={body} onChange={e => setBody(e.target.value)} rows={8} style={area} />}
          <button onClick={() => setView(!view)} style={{ minHeight: 44, border: 0, background: 'none', color: T.accent, fontFamily: T.font, fontSize: 14, fontWeight: 600, padding: 0, cursor: 'pointer' }}>{view ? 'Revenir au texte' : 'Relire comme un mail'}</button>
        </Field>
        <Field label="Adresse pour le test"><input value={testEmail} onChange={e => (setTestEmail(e.target.value), localStorage.setItem('dz:testmail', e.target.value.trim()))} type="email" style={inputStyle} /></Field>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Btn variant="ghost" disabled={!!busy} onClick={() => void send(true)} style={{ width: '100%' }}>{busy === 'test' ? 'Envoi…' : 'M’envoyer un test d’abord'}</Btn>
          {!confirmAll ? (
            <Btn variant="primary" disabled={!!busy || !title.trim() || !body.trim() || !active} onClick={() => setConfirmAll(true)} style={{ width: '100%' }}><Ico e="📣" />Envoyer à tous {active != null ? `(${active})` : ''}</Btn>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn variant="ghost" disabled={!!busy} onClick={() => setConfirmAll(false)} style={{ flex: 1 }}>Annuler</Btn>
              <Btn disabled={!!busy} onClick={() => void send(false)} style={{ flex: 2, background: T.bad, color: '#fff', border: 'none' }}>{busy === 'all' ? 'Envoi en cours…' : `Oui, envoyer à ${active ?? 0}`}</Btn>
            </div>
          )}
        </div>
        {result && <div style={{ marginTop: 12, padding: '11px 14px', borderRadius: 13, fontSize: 14, background: tone(ok ? T.ok : T.bad, 0.12), border: `1px solid ${tone(ok ? T.ok : T.bad, 0.4)}`, color: ok ? T.ok : T.bad }}>{result}</div>}
      </Card>

      <div style={{ marginTop: 18 }}>
        <SectionTitle right={<button onClick={() => setShowList(v => !v)} style={{ background: 'none', border: 'none', color: T.accent, fontSize: 13, fontWeight: 620, cursor: 'pointer', minHeight: 40 }}>{showList ? 'Masquer' : `Voir (${subs.length})`}</button>}>Abonnés</SectionTitle>
        {showList && (
          <Card pad={0}>
            {subs.length === 0 ? (
              <div style={{ padding: 14, fontSize: 14, color: T.muted }}>Aucun abonné. Les inscriptions se font via le formulaire en bas du site.</div>
            ) : subs.map((s, i) => (
              <div key={s.email + i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: i < subs.length - 1 ? `1px solid ${T.line}` : 'none' }}>
                <span style={{ fontSize: 16 }}>{FLAG[s.lang || 'fr'] || '🌐'}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.email}</span>
              </div>
            ))}
          </Card>
        )}
      </div>
    </Screen>
  );
}
