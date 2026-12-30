// MON MONDE — le coin des parents : on y entre en gardant le doigt 2 secondes sur le cadenas.
import { S, save, months, stage, knows, today, day, photos, idb, loadPhotos, game, connected, tired } from './store.ts';
import { WORDS, PLACES, LINES, allLines, word } from './words.ts';
import { music, say, unlock, hush } from './audio.ts';

const el = document.getElementById('parents')!; let tab = 'bilan', onClose = () => {}, rec: { r: MediaRecorder; k: string } | null = null, lang: 'fr' | 'dz' = 'dz';
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const FAM = ['papa', 'maman', 'mamie', 'papi'];
const STAGES = ['1 à 2 ans : toucher, écouter, nommer', '2 à 3 ans : choisir, trier, compter jusqu’à 4', '3 à 4 ans : couleurs, formes, chiffres', '4 à 5 ans : lettres, additions, mémoire', '5 ans et plus : écrire, lire les sons, calculer'];
/** Une idée SANS écran, tirée des mots qu'il apprend en ce moment. */
function idea(): string {
  const w = Object.entries(S.words).filter(([id, k]) => k.n > 0 && !knows(id) && word(id)).sort((a, b) => b[1].at - a[1].at).slice(0, 3).map(([id]) => word(id)); if (!w.length) return 'Jouez une première partie ensemble : assis à côté de lui, vous répétez les mots à voix haute. C’est ce qui l’aide le plus.';
  const x = w[0]!, by: Record<string, string> = { food: `Au repas, montrez-lui ${x.fr} en vrai et demandez « c’est quoi ? ».`, animal: `Dehors ou dans un livre, cherchez ${x.fr} ensemble et faites son cri.`, body: `Au bain, demandez-lui de montrer ${x.fr}.`, color: `En vous habillant, cherchez ${x.fr} sur ses vêtements.`, move: `Dans la rue, montrez-lui ${x.fr} et dites le mot ensemble.`, shape: `Cherchez ${x.fr} dans la maison : une assiette, un coussin, un livre.`, thing: `Montrez-lui ${x.fr} en vrai et dites le mot ensemble.`, family: `Regardez des photos et demandez « où est ${x.fr} ? ».`, num: 'Comptez les marches à voix haute.' }; return by[x.cat]!;
}
function bilan(): string {
  const learned = WORDS.filter(w => knows(w.id)), now = WORDS.filter(w => S.words[w.id]?.n && !knows(w.id)), days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return { l: 'DLMMJVS'[d.getDay()]!, m: Math.round((S.days[day(d)]?.s ?? 0) / 60) }; }), mx = Math.max(10, ...days.map(d => d.m));
  return `<div class="cards"><div><b>${learned.length}</b><span>mots connus</span></div><div><b>${now.length}</b><span>en cours</span></div><div><b>${S.gifts}</b><span>cadeaux sur sa planète</span></div></div>
  <section><h3>Ce soir, sans écran</h3><p>${esc(idea())}</p></section>
  <section><h3>Minutes de jeu cette semaine</h3><div class="week">${days.map(d => `<div><em>${d.m || ''}</em><i style="height:${Math.max(3, (d.m / mx) * 70)}px"></i><span>${d.l}</span></div>`).join('')}</div></section>
  <section><h3>Son niveau dans chaque jeu</h3>${PLACES.filter(p => p.id !== 'dodo').map(p => { const l = S.games[p.id] ? game(p.id).lvl : 0; return `<div class="lv"><span>${p.fr}</span><i><u style="width:${(l / 15) * 100}%"></u></i><em>${l || '–'}</em></div>`; }).join('')}<p class="mut">Le jeu monte tout seul après 3 réussites et redescend s’il bloque. Âge : ${months()} mois. ${STAGES[stage() - 1]}.</p></section>
  ${learned.length ? `<section><h3>Il connaît</h3><p class="chips">${learned.map(w => `<span>${w.fr}</span>`).join('')}</p></section>` : ''}${now.length ? `<section><h3>Il est en train d’apprendre</h3><p class="chips alt">${now.map(w => `<span>${w.fr}</span>`).join('')}</p></section>` : ''}`;
}
const seg = (k: string, cur: string | number, o: Array<[string | number, string]>) => `<div class="seg" data-seg="${k}">${o.map(([v, t]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
function reglages(): string {
  return `<section><h3>Prénom</h3><input id="p-name" value="${esc(S.name)}" maxlength="20" autocomplete="off"></section><section><h3>Né en</h3><input id="p-born" type="month" value="${esc(S.born)}"><p class="mut">L’âge règle le niveau de départ et la difficulté maximum. Vérifiez cette date.</p></section>
  <section><h3>Langue du jeu</h3>${seg('lang', S.lang, [['both', 'Les deux'], ['fr', 'Français'], ['dz', 'دارجة']])}</section>
  <section><h3>Temps de jeu par jour</h3>${seg('minutes', S.minutes, [[10, '10 min'], [15, '15'], [20, '20'], [30, '30'], [0, 'Libre']])}<p class="mut">À la fin, Fennou emmène tout le monde au lit et la planète s’endort. Avant 2 ans, les médecins conseillent d’éviter les écrans, ou alors très court et avec un parent à côté.</p>${tired() ? '<button class="big" data-act="more">Donner 5 minutes de plus</button>' : ''}</section>
  <section><h3>Musique</h3>${seg('music', S.music ? 1 : 0, [[1, 'Oui'], [0, 'Non']])}</section><section><h3>L’installer sur la tablette</h3><p>Ouvrez cette page dans Safari, touchez Partager puis « Sur l’écran d’accueil ». Pour qu’il ne sorte pas du jeu : Réglages › Accessibilité › Accès guidé.</p><p class="mut">${connected() ? 'Progression sauvegardée sur le serveur.' : 'Progression gardée sur cet appareil.'}</p></section>`;
}
function famille(): string {
  return `<section><h3>Photos de la famille</h3><p>Il verra leur vraie photo dans le jeu : « Où est papa ? ». Elles restent sur cet appareil.</p><div class="fam">${FAM.map(f => `<label><i style="${photos.has(f) ? `background-image:url(${photos.get(f)})` : ''}">${photos.has(f) ? '' : '+'}</i>${f}<input type="file" accept="image/*" data-ph="${f}"></label>`).join('')}</div><p class="mut">Il faut au moins 2 photos pour lancer la question.</p></section>`;
}
let owned = new Set<string>();
function voix(): string {
  const all = allLines(), ks = [...['bravo1', 'bravo2', 'bravo5', 'hello', 'night'], ...WORDS.flatMap(w => [`n-${w.id}`, `q-${w.id}`])];
  return `<section><h3>Votre voix dans le jeu</h3><p>Une voix est déjà là pour chaque mot. Si vous préférez la vôtre, ou si un mot ne se dit pas comme ça chez vous, enregistrez-le.</p>${seg('vlang', lang, [['dz', 'دارجة'], ['fr', 'Français']])}</section><section class="vx">${ks.map(k => { const t = all[k]![lang === 'fr' ? 0 : 1], own = owned.has(`voice:${lang}:${k}`); return `<div data-k="${k}"><span ${lang === 'dz' ? 'dir="rtl"' : ''}>${esc(t)}${lang === 'dz' ? `<small dir="ltr">${esc(all[k]![0])}</small>` : ''}</span><button data-act="play" aria-label="Écouter"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button><button data-act="rec" class="${rec?.k === k ? 'live' : ''}" aria-label="Enregistrer"><svg viewBox="0 0 24 24">${rec?.k === k ? '<rect x="6" y="6" width="12" height="12" rx="2"/>' : '<circle cx="12" cy="12" r="7"/>'}</svg></button>${own ? '<button data-act="del" aria-label="Effacer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button>' : ''}</div>`; }).join('')}</section>`;
}
function draw(keep = false): void {
  const y = keep ? el.querySelector('main')?.scrollTop ?? 0 : 0;
  el.innerHTML = `<header><h2>Coin des parents</h2><button data-act="close">Revenir au jeu</button></header><nav>${[['bilan', 'Progrès'], ['reglages', 'Réglages'], ['famille', 'Photos'], ['voix', 'Voix']].map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${t}</button>`).join('')}</nav><main>${{ bilan, reglages, famille, voix }[tab]!()}${window.parent !== window ? '<button class="quit" data-act="quit">Quitter vers Dzaryx</button>' : ''}</main>`; el.querySelector('main')!.scrollTop = y;
}
async function record(k: string): Promise<void> {
  if (rec) { rec.r.stop(); return; }
  try { hush(); const s = await navigator.mediaDevices.getUserMedia({ audio: true }), r = new MediaRecorder(s), ch: Blob[] = [], l = lang; r.ondataavailable = e => { if (e.data.size) ch.push(e.data); }; r.onstop = async () => { s.getTracks().forEach(t => t.stop()); const b = new Blob(ch, { type: r.mimeType || 'audio/mp4' }); rec = null; if (b.size > 900) { await idb.put(`voice:${l}:${k}`, b); owned.add(`voice:${l}:${k}`); } draw(true); }; rec = { r, k }; r.start(); draw(true); setTimeout(() => { if (rec?.r === r) r.stop(); }, 6000); } catch { alert('Le micro est refusé. Autorisez-le dans les réglages du téléphone.'); }
}
async function photo(id: string, f: File): Promise<void> {
  const im = await createImageBitmap(f).catch(() => null); if (!im) { alert('Cette photo ne s’ouvre pas. Essayez-en une autre.'); return; } const c = document.createElement('canvas'); c.width = 448; c.height = 512; const k = Math.max(448 / im.width, 512 / im.height), w = im.width * k, h = im.height * k; c.getContext('2d')!.drawImage(im, (448 - w) / 2, (512 - h) * 0.3, w, h); const b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.86)); if (b) { await idb.put(`photo:${id}`, b); await loadPhotos(); draw(true); }
}
el.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button'); if (!b) return; unlock(); const act = b.dataset['act'], k = (b.closest('[data-k]') as HTMLElement | null)?.dataset['k'], sg = (b.closest('[data-seg]') as HTMLElement | null)?.dataset['seg'];
  if (b.dataset['tab']) { tab = b.dataset['tab']!; draw(); return; }
  if (sg) { const v = b.dataset['v']!; if (sg === 'lang') S.lang = v as typeof S.lang; if (sg === 'minutes') S.minutes = +v; if (sg === 'music') { S.music = v === '1'; void music(); } if (sg === 'vlang') lang = v as typeof lang; save(); draw(true); return; }
  if (act === 'close') { rec?.r.stop(); el.hidden = true; onClose(); } if (act === 'quit') window.parent.postMessage({ type: 'monde:exit' }, '*'); if (act === 'more') { today().extra = Math.ceil(today().s / 60) - S.minutes + 5; save(); draw(true); }
  if (act === 'play' && k) { const old = S.lang; S.lang = lang; void say(k); S.lang = old; } if (act === 'rec' && k) void record(k); if (act === 'del' && k) void idb.put(`voice:${lang}:${k}`, null).then(() => { owned.delete(`voice:${lang}:${k}`); draw(true); });
});
el.addEventListener('change', e => { const i = e.target as HTMLInputElement; if (i.id === 'p-name') S.name = i.value.trim(); if (i.id === 'p-born') { S.born = i.value; S.games = {}; } if (i.dataset['ph'] && i.files?.[0]) void photo(i.dataset['ph']!, i.files[0]); save(); });
export function openParents(close: () => void): void { onClose = close; tab = 'bilan'; hush(); void idb.keys().then(k => { owned = new Set(k); }); draw(); el.hidden = false; }
void LINES;
