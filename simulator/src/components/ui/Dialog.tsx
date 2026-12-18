/** 18/12 : fenêtres de l'app à la place de celles de Safari (« kouider213.github.io indique… »).
 *  await askOk('Supprimer ?') → true / false · askChoice → true / false / null (fermée) · await askText('Montant ?') → texte / null · tell('…').
 *  Marche aussi dans FORME (couleurs --f-*). */
import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';

export interface AskOpts { ok?: string; no?: string; danger?: boolean; kind?: 'text' | 'amount'; placeholder?: string }
type Spec = AskOpts & { text: string; mode: 'ok' | 'text' | 'tell'; value?: string };
const v = (n: string, f: string, d: string) => `var(--dz-${n}, var(--f-${f}, ${d}))`;
const C = { sheet: v('sheet', 'card', '#16161a'), line: v('card-line', 'line', 'rgba(255,255,255,.12)'), text: v('text', 'text', '#fff'), muted: v('muted', 'muted', '#9a9aa5'), ink: v('ink', 'text', '#fff'), onInk: v('on-ink', 'bg', '#000'), card: v('card', 'bg', 'rgba(255,255,255,.06)') };
const VERBS: Array<[RegExp, string]> = [[/supprim/i, 'Supprimer'], [/effac/i, 'Effacer'], [/refus/i, 'Refuser'], [/désactiv/i, 'Désactiver'], [/abandonn/i, 'Abandonner'], [/retir/i, 'Retirer'], [/quitter/i, 'Quitter'], [/arrêter/i, 'Arrêter'], [/terminer/i, 'Terminer'], [/couper/i, 'Couper'],
  [/relancer/i, 'Relancer'], [/mettre à jour/i, 'Mettre à jour'], [/envoyer/i, 'Envoyer'], [/lanc/i, 'Lancer'], [/mettre .* sur hier/i, 'Mettre sur hier'], [/annuler/i, 'Oui, annuler']];
const BAD = /supprim|effac|refus|désactiv|abandonn|retir|quitter|couper|annuler|déconnecté/i;

let queue: Promise<unknown> = Promise.resolve();
function open<R>(s: Spec): Promise<R> {
  const run = () => new Promise<R>(resolve => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host), back = document.activeElement as HTMLElement | null;
    root.render(<Box s={s} done={r => { root.unmount(); host.remove(); try { back?.focus({ preventScroll: true }); } catch { /* élément parti */ } resolve(r as R); }} />);
  });
  const p = queue.then(run, run); queue = p; return p;
}
/** Question oui / non. */
export const askOk = async (text: string, o: AskOpts = {}): Promise<boolean> => (await open<boolean | null>({ ...o, text, mode: 'ok' })) === true;
/** Deux vrais choix : fermer la fenêtre (null) ne choisit rien. */
export const askChoice = (text: string, o: AskOpts & { ok: string; no: string }): Promise<boolean | null> => open({ ...o, text, mode: 'ok' });
export const askText = (text: string, value = '', o: AskOpts = {}): Promise<string | null> => open({ ...o, text, value, mode: 'text' });
export const tell = (text: string): Promise<void> => open({ text, mode: 'tell' });

function Box({ s, done }: { s: Spec; done: (r: unknown) => void }) {
  const [val, setVal] = useState(s.value ?? ''); const box = useRef<HTMLDivElement>(null);
  const [head, ...rest] = s.text.split('\n'); const body = rest.join('\n').trim();
  const danger = s.danger ?? (s.mode === 'ok' && BAD.test(head!));
  const ok = s.ok ?? (s.mode === 'tell' ? 'D\'accord' : s.mode === 'text' ? 'Valider' : VERBS.find(([r]) => r.test(head!))?.[1] ?? 'Oui');
  const none = s.mode === 'tell' ? undefined : null;
  useEffect(() => {
    (box.current?.querySelector('input') ?? box.current?.querySelector<HTMLElement>('[data-ok]'))?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); done(none); }   // ne ferme pas la fiche derrière
      if (e.key === 'Tab') { const f = [...box.current!.querySelectorAll<HTMLElement>('input,button')], i = f.indexOf(document.activeElement as HTMLElement); e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length]?.focus(); }
    };
    window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const btn = { flex: 1, minHeight: 50, padding: '8px 14px', borderRadius: 14, fontFamily: 'inherit', fontSize: 15.5, fontWeight: 600, cursor: 'pointer' } as const;
  return (
    <div onClick={e => { if (e.target === e.currentTarget) done(none); }} style={{ position: 'fixed', inset: 0, zIndex: 5000, background: 'rgba(0,0,0,.6)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, fontFamily: '"Geist", Inter, -apple-system, sans-serif', animation: 'dzDlgBg .15s ease' }}>
      <style>{'@keyframes dzDlgBg{from{opacity:0}}@keyframes dzDlg{from{opacity:0;transform:scale(.95)}}@media (prefers-reduced-motion:reduce){.dz-dlg{animation:none!important}}'}</style>
      <div ref={box} className="dz-dlg" role={s.mode === 'ok' ? 'alertdialog' : 'dialog'} aria-modal="true" aria-label={head} style={{ width: '100%', maxWidth: 380, maxHeight: '84dvh', overflowY: 'auto', boxSizing: 'border-box', background: C.sheet, border: `1px solid ${C.line}`, borderRadius: 24, padding: 20, boxShadow: '0 30px 70px -20px rgba(0,0,0,.7)', animation: 'dzDlg .2s cubic-bezier(.16,.84,.3,1)' }}>
        <div style={{ fontSize: 18, fontWeight: 650, letterSpacing: '-0.025em', lineHeight: 1.3, color: C.text, overflowWrap: 'anywhere' }}>{head}</div>
        {body && <div style={{ fontSize: 14.5, lineHeight: 1.5, color: C.muted, marginTop: 8, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{body}</div>}
        {s.mode === 'text' && <input value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) done(val); }} aria-label={head} placeholder={s.placeholder} inputMode={s.kind === 'amount' ? 'decimal' : undefined} enterKeyHint="done" autoComplete="off"
          style={{ width: '100%', boxSizing: 'border-box', minHeight: 50, marginTop: 14, padding: '0 14px', borderRadius: 14, border: `1px solid ${C.line}`, background: C.card, color: C.text, fontFamily: 'inherit', fontSize: 16, outline: 'none' }} />}
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          {s.mode !== 'tell' && <button onClick={() => done(s.mode === 'ok' ? false : null)} style={{ ...btn, background: C.card, color: C.text, border: `1px solid ${C.line}` }}>{s.no ?? 'Retour'}</button>}
          <button data-ok onClick={() => done(s.mode === 'text' ? val : s.mode === 'ok' ? true : undefined)} style={{ ...btn, background: danger ? '#d92d20' : C.ink, color: danger ? '#fff' : C.onInk, border: 'none' }}>{ok}</button>
        </div>
      </div>
    </div>);
}
