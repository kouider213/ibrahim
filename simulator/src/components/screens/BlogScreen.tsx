// BLOG (refait 30/12) — « rends la page blog beaucoup plus pro ».
// La page dit quoi écrire et quoi améliorer ; chaque article s'ouvre comme sur le site, avec ses lectures et ce qui lui manque.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { business, type BlogArticle, type BlogOverview, type BlogQuality } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { T, Screen, PageHeader, HeadBtn, Sheet, Field, inputStyle, Btn, Empty, glass } from '../ui/Kit.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { More, Ring, StatStrip } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { askOk } from '../ui/Dialog.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

const SITE = 'https://fikconciergerie.com';
const box: CSSProperties = { ...glass(), borderRadius: 20, padding: 16, marginBottom: 12 };
const h2: CSSProperties = { fontSize: 16, fontWeight: 620, letterSpacing: '-0.02em', color: T.text };
const mut: CSSProperties = { fontSize: 13, color: T.muted, lineHeight: 1.45 };
const day = (d?: string) => d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const s = (n: number) => n > 1 ? 's' : '';
const scoreColor = (n: number) => n >= 85 ? T.ok : n >= 60 ? T.warn : T.bad;
const CSS = `.dz-article{font-size:16px;line-height:1.7;color:var(--dz-text);overflow-wrap:anywhere;outline:none}
.dz-article h2{font-size:20px;line-height:1.3;font-weight:650;letter-spacing:-.025em;margin:26px 0 8px}.dz-article h3{font-size:17px;font-weight:640;margin:20px 0 6px}
.dz-article>:first-child{margin-top:0}.dz-article p{margin:0 0 14px}.dz-article ul,.dz-article ol{margin:0 0 14px;padding-left:22px;list-style:disc}.dz-article ol{list-style:decimal}.dz-article li{margin:5px 0}.dz-article a{color:#3d6bff}
.dz-article figure{margin:18px 0}.dz-article img{display:block;width:100%;height:auto;border-radius:14px}.dz-article figcaption{font-size:12.5px;line-height:1.4;color:var(--dz-muted,#8a8f9c);margin-top:7px}
.dz-article blockquote{margin:0 0 16px;padding:14px 16px 2px;border-radius:14px;background:rgba(61,107,255,.09)}.dz-article table{display:block;overflow-x:auto;border-collapse:collapse;margin:0 0 16px;font-size:14px}.dz-article th,.dz-article td{padding:8px 10px;text-align:left;border-bottom:1px solid rgba(128,128,128,.25)}`;

const OK_TAGS = new Set(['H2', 'H3', 'P', 'UL', 'OL', 'LI', 'STRONG', 'B', 'EM', 'I', 'BR', 'A', 'FIGURE', 'FIGCAPTION', 'IMG', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD']);
/** Texte d'article → HTML propre : anciennes lignes entre ** ** converties, et rien d'autre que les balises d'un article. */
export function cleanHtml(raw: string): string {
  const src = /<\/?(h2|h3|p|ul|ol|li|strong|em|br)\b/i.test(raw) ? raw : raw.split(/\n{2,}/).filter(x => x.trim()).map(p => {
    const e = p.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;'), t = /^\*\*([^*\n]+)\*\*$/.exec(e);
    return t ? `<h2>${t[1]}</h2>` : `<p>${e.replace(/\n/g, '<br>')}</p>`;
  }).join('');
  const doc = new DOMParser().parseFromString(src.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>'), 'text/html');
  const walk = (n: Element) => { for (const c of [...n.children]) {
    walk(c);
    if (/^(SCRIPT|STYLE|IFRAME|OBJECT|SVG|TEMPLATE)$/i.test(c.tagName)) { c.remove(); continue; }
    if (c.tagName === 'DIV') { const p = doc.createElement('p'); p.append(...c.childNodes); c.replaceWith(p); continue; }   // Entrée sur iPhone crée des <div>
    if (!OK_TAGS.has(c.tagName)) { c.replaceWith(...c.childNodes); continue; }
    const href = c.tagName === 'A' ? c.getAttribute('href') ?? '' : '', src = c.tagName === 'IMG' ? c.getAttribute('src') ?? '' : '', alt = c.getAttribute('alt') ?? ''; for (const a of [...c.attributes]) c.removeAttribute(a.name);
    if (/^(https?:\/\/|\/|mailto:|tel:)/i.test(href)) c.setAttribute('href', href);
    if (c.tagName === 'IMG') { if (/^(https:\/\/|\/[^/])/i.test(src)) { c.setAttribute('src', src); c.setAttribute('alt', alt); } else c.remove(); }   // photo collée sans adresse : rien à garder
  } };
  walk(doc.body); return doc.body.innerHTML.replace(/<p>(\s|<br>)*<\/p>/g, '');
}

interface Draft { id?: string; title: string; excerpt: string; body: string; cover: string; published?: boolean; idea?: string }

export default function BlogScreen() {
  const [d, setD] = useState<BlogOverview | null>(null), [err, setErr] = useState(''), [toast, setToast] = useState('');
  const [open, setOpen] = useState<BlogArticle | null>(null), [edit, setEdit] = useState<Draft | null>(null), [allIdeas, setAllIdeas] = useState(false);
  const flash = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(''), 3000); }, []);
  const load = useCallback(async () => {
    if (!isQuiet()) setErr('');
    try { setD(await business.blogOverview()); setErr(''); } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

  const posts = d?.posts ?? [], live = posts.filter(p => p.published), views = live.some(p => p.views !== null) ? live.reduce((n, p) => n + (p.views ?? 0), 0) : null;
  const avg = live.length ? Math.round(live.reduce((n, p) => n + p.score, 0) / live.length) : null, weak = [...live].filter(p => p.score < 85).sort((a, b) => a.score - b.score)[0];
  const months = d?.last ? Math.floor((Date.now() - Date.parse(d.last)) / (30 * 86_400_000)) : 0, idea = d?.ideas[0];
  const seen = live.reduce((n, p) => n + (p.google?.seen ?? 0), 0);

  return (
    <Screen toast={toast} header={<PageHeader title="Blog" subtitle="Les articles qui amènent des clients depuis Google" right={<HeadBtn icon="✍️" label="Écrire" onClick={() => setEdit({ title: '', excerpt: '', body: '', cover: '' })} />} />}>
      <style>{CSS}</style>
      {!d && !err && <SkeletonCards count={4} height={100} />}
      {!d && err && <Empty icon="📡" title="Impossible de charger" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} />}
      {d && <>
        <StatStrip items={[
          { label: 'En ligne', value: live.length, sub: posts.length > live.length ? `${posts.length - live.length} brouillon${s(posts.length - live.length)}` : `article${s(live.length)}` },
          { label: 'Lecteurs', value: views ?? '—', sub: 'en 28 jours' },
          { label: 'Qualité', value: avg === null ? '—' : `${avg} %`, sub: 'en moyenne', color: avg === null ? undefined : scoreColor(avg) },
        ]} />

        {idea && <div style={{ ...box, borderColor: T.accent }}>
          <div style={mut}>{months >= 1 ? `Dernier article il y a ${months} mois. ` : ''}{idea.google ? 'Tes futurs clients tapent ça sur Google' : 'Le prochain article à écrire'}</div>
          <div style={{ fontSize: 18, fontWeight: 640, letterSpacing: '-0.025em', lineHeight: 1.3, color: T.text, margin: '6px 0 4px' }}>{idea.topic}</div>
          <div style={{ ...mut, marginBottom: 14 }}>{idea.why}</div>
          <Btn variant="primary" onClick={() => setEdit({ title: '', excerpt: '', body: '', cover: '', idea: idea.topic })} style={{ width: '100%' }}>Dzaryx l’écrit, je relis</Btn>
          {d.ideas.length > 1 && <button aria-expanded={allIdeas} onClick={() => setAllIdeas(!allIdeas)} style={{ width: '100%', minHeight: 44, marginTop: 4, border: 0, background: 'none', color: T.muted, fontFamily: T.font, fontSize: 14, fontWeight: 560, cursor: 'pointer' }}>{allIdeas ? 'Cacher les autres idées' : `Voir ${d.ideas.length - 1} autre${s(d.ideas.length - 1)} idée${s(d.ideas.length - 1)}`}</button>}
          {allIdeas && d.ideas.slice(1).map(i => <button key={i.topic} className="dz-press" onClick={() => setEdit({ title: '', excerpt: '', body: '', cover: '', idea: i.topic })} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', border: 0, borderTop: `1px solid ${T.line}`, background: 'none', color: T.text, fontFamily: T.font, textAlign: 'left', cursor: 'pointer' }}>
            <span style={{ flex: 1 }}><span style={{ display: 'block', fontSize: 14.5, fontWeight: 580, lineHeight: 1.35 }}>{i.topic}</span><span style={mut}>{i.why}</span></span><Icon name="pen" size={17} color={T.muted} />
          </button>)}
        </div>}

        {posts.length === 0 ? <Empty icon="📝" title="Aucun article" text="Un article répond aux questions que les clients tapent sur Google avant de venir." />
          : <div style={{ ...box, padding: '14px 16px 4px' }}>
            <div style={h2}>Tes articles</div>
            <div style={{ ...mut, marginTop: 2 }}>{weak ? 'Le pourcentage dit si l’article est complet. Ouvre-le pour voir quoi améliorer.' : 'Tous tes articles sont complets.'}</div>
            {posts.map((p, i) => <button key={p.id} className="dz-press" onClick={() => setOpen(p)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '13px 0', border: 0, borderTop: i ? `1px solid ${T.line}` : 0, background: 'none', color: T.text, fontFamily: T.font, textAlign: 'left', cursor: 'pointer' }}>
              <span style={{ width: 74, height: 74, borderRadius: 14, flexShrink: 0, background: p.cover_url ? `url("${p.cover_url}") center/cover` : 'rgba(var(--dz-ink-rgb),0.06)', display: 'grid', placeItems: 'center' }}>{!p.cover_url && <Icon name="image" size={20} color={T.muted} />}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.3, letterSpacing: '-0.01em', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{p.title_fr || 'Sans titre'}</span>
                <span style={{ ...mut, display: 'block', marginTop: 3 }}>{p.published ? '' : <b style={{ color: T.warn, fontWeight: 600 }}>Brouillon · </b>}{[day(p.created_at), p.published && p.views !== null ? `${p.views} lecteur${s(p.views)}` : ''].filter(Boolean).join(' · ')}</span>
              </span>
              <Ring pct={p.score} size={44} stroke={4} color={scoreColor(p.score)}><span className="dz-num" style={{ fontSize: 12.5, fontWeight: 620 }}>{p.score}</span></Ring>
            </button>)}
          </div>}
        <div style={{ ...mut, padding: '2px 4px 12px' }}>{d.googleProblem ? 'Google n’envoie pas ses chiffres en ce moment : les places sur Google ne sont pas affichées.' : `Sur Google, tes articles ont été affichés ${seen} fois en 28 jours.`}</div>
      </>}
      {open && <Reader p={open} onClose={() => setOpen(null)} flash={flash} reload={load} onEdit={x => { setOpen(null); setEdit(x); }} />}
      {edit && <Editor start={edit} onClose={() => setEdit(null)} flash={flash} onSaved={m => { setEdit(null); flash(m); void load(); }} />}
    </Screen>
  );
}

function Missing({ q }: { q: BlogQuality }) {
  const bad = q.list.filter(c => !c.ok);
  return <div style={box}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <Ring pct={q.score} size={58} stroke={5} color={scoreColor(q.score)}><span className="dz-num" style={{ fontSize: 16, fontWeight: 640, color: T.text }}>{q.score}</span></Ring>
      <div><div style={h2}>{bad.length ? `${bad.length} point${s(bad.length)} à améliorer` : 'Article complet'}</div><div style={mut}>{q.words} mots, {q.minutes} min de lecture</div></div>
    </div>
    {bad.map(c => <div key={c.label} style={{ display: 'flex', gap: 11, marginTop: 13 }}><Icon name="alert" size={17} color={T.warn} style={{ marginTop: 2, flexShrink: 0 }} /><div><div style={{ fontSize: 14.5, fontWeight: 580, color: T.text }}>{c.label}</div><div style={mut}>{c.fix}</div></div></div>)}
  </div>;
}

function Reader({ p, onClose, flash, reload, onEdit }: { p: BlogArticle; onClose: () => void; flash: (m: string) => void; reload: () => Promise<void>; onEdit: (d: Draft) => void }) {
  const [body, setBody] = useState<string | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [n, setN] = useState(0);
  useEffect(() => { let off = false; setErr(''); business.blogGet(p.id).then(r => { if (!off) setBody(cleanHtml(r.post.body_fr ?? '')); }).catch(e => { if (!off) setErr(errMsg(e)); }); return () => { off = true; }; }, [p.id, n]);
  const url = `${SITE}/blog/${p.slug}`, draft = (): Draft => ({ id: p.id, title: p.title_fr ?? '', excerpt: p.excerpt_fr ?? '', body: body ?? '', cover: p.cover_url ?? '', published: p.published });
  const run = async (k: string, f: () => Promise<string>) => { setBusy(k); try { flash(await f()); await reload(); onClose(); } catch (e) { flash(errMsg(e)); setBusy(''); } };
  const improve = async () => {
    setBusy('ia'); setErr('');
    const ask = `Corrige ces points : ${p.list.filter(c => !c.ok && !/photo/i.test(c.label)).map(c => `${c.label} (${c.fix})`).join(' ; ')}. Développe avec des explications utiles, sans inventer de chiffre, de prix ni de loi.`;
    try { const r = await business.blogRework({ title: p.title_fr ?? '', excerpt: p.excerpt_fr ?? '', body: body ?? '' }, ask); onEdit({ ...draft(), title: r.article.title, excerpt: r.article.excerpt, body: r.article.body }); flash('Nouvelle version prête : relis-la, rien n’est encore changé sur le site'); }
    catch (e) { setErr(errMsg(e)); setBusy(''); }
  };
  const fixable = p.list.some(c => !c.ok && !/photo/i.test(c.label));
  const g = p.google;
  return <Sheet title={p.published ? 'En ligne' : 'Brouillon'} subtitle={day(p.created_at)} onClose={onClose} footer={<>
    <Btn variant="primary" disabled={body === null || !!busy} onClick={() => onEdit(draft())} style={{ flex: 1 }}>Modifier</Btn>
    <More title={p.title_fr || 'Article'} disabled={!!busy} items={[
      !!p.published && { icon: 'globe', label: 'Voir sur le site', onClick: () => window.open(`${url}?moi=1`, '_blank', 'noopener') },
      !!p.published && { icon: 'share', label: 'Partager le lien', sub: 'WhatsApp, Facebook, client…', onClick: () => { if (navigator.share) void navigator.share({ title: p.title_fr, url }).catch(() => undefined); else void navigator.clipboard.writeText(url).then(() => flash('Lien copié')); } },
      { icon: p.published ? 'lock' : 'upload', label: p.published ? 'Retirer du site' : 'Publier sur le site', sub: p.published ? 'L’article reste en brouillon' : undefined, onClick: () => void run('pub', async () => { await business.blogToggle(p.id, !p.published); return p.published ? 'Retiré du site' : 'Publié sur le site'; }) },
      { icon: 'trash', label: 'Supprimer', danger: true, onClick: () => void askOk(`Supprimer « ${p.title_fr} » pour toujours ?`).then(ok => { if (ok) void run('del', async () => { await business.blogDelete(p.id); return 'Article supprimé'; }); }) },
    ]} />
  </>}>
    {p.cover_url && <img src={p.cover_url} alt="" style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 18, display: 'block', marginBottom: 16 }} />}
    <div style={{ fontSize: 23, fontWeight: 660, letterSpacing: '-0.035em', lineHeight: 1.22, color: T.text }}>{p.title_fr}</div>
    {p.excerpt_fr && <div style={{ fontSize: 15.5, color: T.muted, lineHeight: 1.5, margin: '8px 0 16px' }}>{p.excerpt_fr}</div>}
    {p.published && <StatStrip items={[{ label: 'Lecteurs', value: p.views ?? '—', sub: 'en 28 jours' }, { label: 'Vu sur Google', value: g ? g.seen : '—', sub: g ? 'fois' : 'pas de chiffre' }, { label: 'Place', value: g?.pos ? `${g.pos}e` : '—', sub: 'sur Google' }]} />}
    <Missing q={p} />
    {fixable && <Btn disabled={body === null || !!busy} onClick={() => void improve()} style={{ width: '100%', marginBottom: 18 }}>{busy === 'ia' ? 'Dzaryx réécrit… (30 s environ)' : 'Dzaryx améliore cet article'}</Btn>}
    {err && <div role="alert" style={{ ...box, fontSize: 14.5, color: T.text }}>{err}{body === null && <Btn variant="ghost" onClick={() => setN(n + 1)} style={{ width: '100%', marginTop: 10 }}>Réessayer</Btn>}</div>}
    {body === null ? !err && <SkeletonCards count={2} height={90} /> : <div className="dz-article" dangerouslySetInnerHTML={{ __html: body }} />}
  </Sheet>;
}

const tool: CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 12, border: `1px solid ${T.line}`, background: 'transparent', color: T.text, fontFamily: T.font, fontSize: 14, fontWeight: 580, cursor: 'pointer', whiteSpace: 'nowrap' };
function Editor({ start, onClose, flash, onSaved }: { start: Draft; onClose: () => void; flash: (m: string) => void; onSaved: (m: string) => void }) {
  const [topic, setTopic] = useState(start.idea ?? ''), [title, setTitle] = useState(start.title), [excerpt, setExcerpt] = useState(start.excerpt), [cover, setCover] = useState(start.cover), [html, setHtml] = useState(() => cleanHtml(start.body));
  const [ask, setAsk] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [q, setQ] = useState<BlogQuality | null>(null), [prev, setPrev] = useState<{ title: string; excerpt: string; html: string } | null>(null);
  const ed = useRef<HTMLDivElement>(null), dirty = useRef(false), started = useRef(false), alive = useRef(true), has = !!(title || html);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const put = useCallback((t: string, e: string, b: string) => { const c = cleanHtml(b); setTitle(t); setExcerpt(e); setHtml(c); if (ed.current) ed.current.innerHTML = c; dirty.current = true; }, []);
  useEffect(() => { if (ed.current && !ed.current.innerHTML) ed.current.innerHTML = html; }, [has]);   // eslint-disable-line react-hooks/exhaustive-deps
  const generate = useCallback(async (t: string) => {
    if (t.trim().length < 3) { setErr('Donne un sujet'); return; }
    setBusy('gen'); setErr('');
    try { const r = await business.blogGenerate(t.trim()); if (alive.current) put(r.article.title, r.article.excerpt, r.article.body); } catch (e) { if (alive.current) setErr(errMsg(e)); } finally { if (alive.current) setBusy(''); }
  }, [put]);
  useEffect(() => { if (start.idea && !started.current) { started.current = true; void generate(start.idea); } }, [start.idea, generate]);
  useEffect(() => { if (!has) return; let off = false; const t = setTimeout(() => { business.blogCheck({ title, excerpt, body: html, cover_url: cover }).then(x => { if (!off) setQ(x); }).catch(() => undefined); }, 700); return () => { off = true; clearTimeout(t); }; }, [title, excerpt, html, cover, has]);
  const rework = async () => {
    if (!ask.trim()) return; setBusy('ask'); setErr('');
    try { const old = { title, excerpt, html }, r = await business.blogRework({ title, excerpt, body: html }, ask.trim()); if (!alive.current) return; setPrev(old); put(r.article.title, r.article.excerpt, r.article.body); setAsk(''); } catch (e) { if (alive.current) setErr(errMsg(e)); } finally { if (alive.current) setBusy(''); }
  };
  const photo = async (f: File) => {
    setBusy('cover'); setErr('');
    try {
      const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('Photo illisible')); r.readAsDataURL(f); });
      setCover((await business.blogCover({ base64: data.split(',')[1] ?? '', fileName: f.name, mimeType: f.type })).url); dirty.current = true;
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(''); }
  };
  const save = async (published: boolean) => {
    const body = cleanHtml(ed.current?.innerHTML ?? html);
    if (!title.trim() || !body) { setErr('Il faut un titre et un texte.'); return; }
    setBusy(published ? 'pub' : 'draft'); setErr('');
    try {
      const x = { title: title.trim(), excerpt: excerpt.trim(), body, cover_url: cover, published };
      if (start.id) await business.blogUpdate(start.id, x); else await business.blogCreate(x);
      onSaved(published ? 'En ligne sur le site d’ici une minute' : 'Gardé en brouillon');
    } catch (e) { setErr(errMsg(e)); setBusy(''); }
  };
  const close = useCallback(() => { if (!dirty.current) { onClose(); return; } void askOk('Fermer sans enregistrer ?\nTes changements seront perdus.').then(ok => { if (ok) onClose(); }); }, [onClose]);
  const fmt = (cmd: string, v?: string) => { ed.current?.focus(); document.execCommand(cmd, false, v); setHtml(ed.current?.innerHTML ?? ''); dirty.current = true; };
  const work = !!busy;
  return <Sheet title={start.id ? 'Modifier l’article' : 'Nouvel article'} onClose={close} footer={has ? <>
    <Btn variant="ghost" disabled={work} onClick={() => void save(false)} style={{ flex: 1 }}>{busy === 'draft' ? 'Enregistrement…' : start.published ? 'Mettre en brouillon' : 'Brouillon'}</Btn>
    <Btn variant="primary" disabled={work} onClick={() => void save(true)} style={{ flex: 1.4 }}>{busy === 'pub' ? 'Envoi…' : start.published ? 'Enregistrer' : 'Publier'}</Btn></> : undefined}>
    {err && <div role="alert" style={{ ...box, borderColor: T.bad, fontSize: 14.5, color: T.text }}>{err}</div>}
    {!has && <>
      <Field label="Le sujet"><textarea aria-label="Le sujet" value={topic} onChange={e => setTopic(e.target.value)} rows={2} placeholder="Ex : louer une voiture à l’aéroport d’Oran" style={{ ...inputStyle, padding: '12px 14px', resize: 'none', lineHeight: 1.45 }} /></Field>
      <Btn variant="primary" disabled={work} onClick={() => void generate(topic)} style={{ width: '100%' }}>{busy === 'gen' ? 'Dzaryx écrit… (30 s environ)' : 'Dzaryx l’écrit'}</Btn>
      {busy === 'gen' ? <div style={{ marginTop: 16 }}><SkeletonCards count={3} height={70} /></div>
        : <Btn variant="ghost" onClick={() => setHtml('<p>Écris ici.</p>')} style={{ width: '100%', marginTop: 8 }}>Je l’écris moi-même</Btn>}
    </>}
    {has && <>
      <Field label="Titre" hint={`${title.trim().length} lettres, 70 au plus`}><textarea aria-label="Titre" value={title} rows={2} onChange={e => { setTitle(e.target.value.replace(/\n/g, ' ')); dirty.current = true; }} style={{ ...inputStyle, padding: '12px 14px', resize: 'none', fontWeight: 600, lineHeight: 1.35 }} /></Field>
      <Field label="Accroche" hint={`Le texte sous ton lien Google. ${excerpt.trim().length} lettres, 165 au plus`}><textarea aria-label="Accroche" value={excerpt} rows={3} onChange={e => { setExcerpt(e.target.value.replace(/\n/g, ' ')); dirty.current = true; }} style={{ ...inputStyle, padding: '12px 14px', resize: 'none', lineHeight: 1.45 }} /></Field>
      <Field label="Photo d’affiche">
        {cover && <img src={cover} alt="Photo d’affiche" style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 16, display: 'block', marginBottom: 8 }} />}
        <label style={{ ...tool, minHeight: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, borderStyle: cover ? 'solid' : 'dashed', position: 'relative' }}><Icon name="image" size={17} />{busy === 'cover' ? 'Envoi…' : cover ? 'Changer la photo' : 'Ajouter une photo'}
          <input type="file" accept="image/*" disabled={work} onChange={e => { const f = e.target.files?.[0]; if (f) void photo(f); e.currentTarget.value = ''; }} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} /></label>
      </Field>
      <Field label="Le texte">
        <div style={{ display: 'flex', gap: 7, marginBottom: 8 }}>{([['Sous-titre', () => fmt('formatBlock', 'h2')], ['Texte', () => fmt('formatBlock', 'p')], ['Gras', () => fmt('bold')], ['Liste', () => fmt('insertUnorderedList')]] as Array<[string, () => void]>).map(([l, f]) => <button key={l} onPointerDown={e => e.preventDefault()} onClick={f} style={{ ...tool, flex: 1, padding: '0 6px' }}>{l}</button>)}</div>
        <div ref={ed} className="dz-article" contentEditable={!work} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Texte de l’article" onInput={e => { setHtml(e.currentTarget.innerHTML); dirty.current = true; }}
          onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }} style={{ border: `1px solid ${T.lineStrong}`, borderRadius: 16, padding: 16, minHeight: 160, opacity: busy === 'ask' ? 0.45 : 1 }} />
      </Field>
      <Field label="Demander un changement à Dzaryx">
        <textarea aria-label="Demander un changement" value={ask} onChange={e => setAsk(e.target.value)} rows={2} placeholder="Ex : ajoute les papiers à préparer, plus court…" style={{ ...inputStyle, padding: '12px 14px', resize: 'none', lineHeight: 1.45 }} />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><Btn disabled={work || !ask.trim()} onClick={() => void rework()} style={{ flex: 1 }}>{busy === 'ask' ? 'Dzaryx réécrit…' : 'Réécrire'}</Btn>
          {prev && <Btn variant="ghost" disabled={work} onClick={() => { put(prev.title, prev.excerpt, prev.html); setPrev(null); flash('Version d’avant remise'); }} style={{ flex: 1 }}>Version d’avant</Btn>}</div>
      </Field>
      {q && <Missing q={q} />}
    </>}
  </Sheet>;
}
