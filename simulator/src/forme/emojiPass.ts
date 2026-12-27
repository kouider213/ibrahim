// 03/12 (Kouider : « rends FORME beaucoup plus pro ») — plus AUCUN emoji couleur dans l'appli : chaque emoji, qu'il vienne
// du code ou d'un texte du serveur (bilans, coach…), devient une icône au trait (jeu Icon.tsx), à la taille du texte.
// Sûr avec React : on ne remplace jamais un nœud texte, on change seulement sa valeur et on pose une icône à côté
// (retirée si React retire ou change le texte). Coupé en arabe (le traducteur i18n retravaille déjà les textes).
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Icon, emojiIcon } from '../components/ui/Icon.tsx';

const EMO = /(?:\p{Extended_Pictographic}|[✓✔✕↻⟳↩])(?:️|‍\p{Extended_Pictographic}️?|[\u{1F3FB}-\u{1F3FF}])*/gu;
const HAS = /[\p{Extended_Pictographic}✓✔✕↻⟳↩]/u;
const TONE: Record<string, string> = { checkCircle: '#12b76a', alert: '#f5a524', x: '#f04438', trophy: '#f5a524', star: '#f5a524', flame: '#ff5a1f' };
const svgCache = new Map<string, string>();
function svg(name: string): string {
  let s = svgCache.get(name);
  if (s) return s;
  const host = document.createElement('div');
  const r = createRoot(host);
  flushSync(() => r.render(createElement(Icon, { name, size: 16, stroke: 2 })));
  s = host.innerHTML.replace(/width="16" height="16"/, 'width="1em" height="1em"');
  r.unmount();
  svgCache.set(name, s);
  return s;
}

const icons = new WeakMap<Text, HTMLElement>();
const wrote = new WeakMap<Text, string>();   // ce que NOUS avons écrit (le MutationObserver le revoit après coup)
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'svg', 'SVG', 'OPTION', 'TITLE']);

function fix(t: Text) {
  if (t.nodeValue?.includes('\u202f') && t.parentElement && !SKIP.has(t.parentElement.tagName) && !t.parentElement.closest('[contenteditable="true"]')) t.nodeValue = t.nodeValue.replace(/\u202f/g, '\u00a0');   // textes du serveur (numSpace.ts)
  const v = t.nodeValue ?? '';
  const old = icons.get(t);
  if (!HAS.test(v)) return;
  const p = t.parentElement;
  if (!p || SKIP.has(p.tagName) || p.closest('[data-emoji],svg,[contenteditable="true"]')) return;
  const first = v.match(EMO)?.[0] ?? '';
  const lead = v.trimStart().startsWith(first);
  const name = lead ? emojiIcon(first) : null;
  const only = v.replace(EMO, '').trim() === '';
  t.nodeValue = v.replace(EMO, '').replace(/\s{2,}/g, ' ').replace(/^\s+/, lead ? '' : ' ').replace(/\s+([.,:)])/g, '$1');
  if (!t.nodeValue && !only) t.nodeValue = ' ';
  wrote.set(t, t.nodeValue ?? '');
  if (!name) { old?.remove(); icons.delete(t); return; }
  const el = old ?? document.createElement('span');
  el.className = 'f-ico';
  el.style.cssText = `display:inline-flex;vertical-align:-0.14em;${only && !/\s$/.test(v) && !t.nextSibling ? '' : 'margin-right:.34em;'}color:${TONE[name] ?? 'inherit'};line-height:0`;
  el.innerHTML = svg(name);
  if (el.nextSibling !== t) t.parentNode?.insertBefore(el, t);
  icons.set(t, el);
}

function sweep(root: Node) {
  if (root.nodeType === 3) { fix(root as Text); return; }
  if (root.nodeType !== 1) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const list: Text[] = [];
  while (w.nextNode()) list.push(w.currentNode as Text);
  list.forEach(fix);
}

export function startEmojiPass(root: HTMLElement) {
  if (document.documentElement.dir === 'rtl') return;
  sweep(root);
  new MutationObserver(ms => {
    if (document.documentElement.dir === 'rtl') return;
    for (const m of ms) {
      if (m.type === 'characterData') {
        const t = m.target as Text;
        if (wrote.get(t) === t.nodeValue) continue;   // notre propre écriture
        if (HAS.test(t.nodeValue ?? '')) fix(t);
        else { const i = icons.get(t); if (i) { i.remove(); icons.delete(t); } }   // React a remis un texte sans emoji → icône périmée
        continue;
      }
      m.removedNodes.forEach(n => { if (n.nodeType === 3) { const i = icons.get(n as Text); if (i) { i.remove(); icons.delete(n as Text); } } });
      m.addedNodes.forEach(n => { if (!(n as HTMLElement).classList?.contains('f-ico')) sweep(n); });
    }
  }).observe(root, { subtree: true, childList: true, characterData: true });
}
