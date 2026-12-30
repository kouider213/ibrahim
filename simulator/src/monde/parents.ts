// MON MONDE — le coin des parents : on y entre en gardant le doigt 2 secondes sur le cadenas.
import { S, save, saveSettings, months, stage, baby, places, says, knows, today, extraTime, day, photos, idb, loadPhotos, game, connected, isFamily, familyLink, link, pull, tired } from './store.ts';
import { WORDS, LINES, FIRST, SOCIAL, NOISES, allLines, word } from './words.ts';
import { music, say, unlock, hush, micOn, micOff } from './audio.ts';

const el = document.getElementById('parents')!; let tab = 'bilan', onClose = () => {}, rec: { r: MediaRecorder; k: string } | null = null, lang: 'fr' | 'dz' = 'dz';
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const FAM = ['papa', 'maman', 'mamie', 'papi'];
const STAGES = ['1 à 2 ans : toucher, écouter, nommer', '2 à 3 ans : choisir, trier, compter jusqu’à 4', '3 à 4 ans : couleurs, formes, chiffres', '4 à 5 ans : lettres, additions, mémoire', '5 ans et plus : écrire, lire les sons, calculer'];
/** Une idée SANS écran, tirée des mots qu'il apprend en ce moment. */
const BABY_IDEAS = ['Dites un seul mot, lentement, puis comptez jusqu’à 5 dans votre tête. C’est dans ce silence qu’il essaie.', 'S’il dit « ba » pour ballon, répondez « oui, le ballon ! ». Pas besoin de le corriger.', 'Montrez-lui deux choses et demandez : « de l’eau ou du lait ? ». Attendez qu’il montre ou qu’il dise.', 'Au bain, nommez ce que vous lavez : le nez, les pieds, le ventre.', 'Faites le bruit avant le mot : « miaou… le chat ! ». Les bruits sont souvent ses premiers mots.', 'Chantez une petite chanson avec des gestes et arrêtez-vous juste avant la fin.', 'Regardez un livre ensemble : il tourne les pages, vous dites un mot par image.'];
function idea(): string {
  if (baby()) return BABY_IDEAS[new Date().getDay()]!;
  const w = Object.entries(S.words).filter(([id, k]) => k.n > 0 && !knows(id) && word(id)).sort((a, b) => b[1].at - a[1].at).slice(0, 3).map(([id]) => word(id)); if (!w.length) return 'Jouez une première partie ensemble : assis à côté de lui, vous répétez les mots à voix haute. C’est ce qui l’aide le plus.';
  const x = w[0]!, by: Record<string, string> = { food: `Au repas, montrez-lui ${x.fr} en vrai et demandez « c’est quoi ? ».`, animal: `Dehors ou dans un livre, cherchez ${x.fr} ensemble et faites son cri.`, body: `Au bain, demandez-lui de montrer ${x.fr}.`, color: `En vous habillant, cherchez ${x.fr} sur ses vêtements.`, move: `Dans la rue, montrez-lui ${x.fr} et dites le mot ensemble.`, shape: `Cherchez ${x.fr} dans la maison : une assiette, un coussin, un livre.`, thing: `Montrez-lui ${x.fr} en vrai et dites le mot ensemble.`, family: `Regardez des photos et demandez « où est ${x.fr} ? ».`, num: 'Comptez les marches à voix haute.' }; return by[x.cat]!;
}
const spoken = () => Object.entries(S.says).filter(([, x]) => x.on).map(([k]) => k);
const label = (k: string) => (k.startsWith('x:') ? k.slice(2) : word(k)?.fr ?? SOCIAL.find(x => x[0] === k)?.[1] ?? k);
function fav(): string {
  const l = places().filter(p => p.id !== 'dodo').map(p => ({ p, n: S.games[p.id]?.plays ?? 0 })).sort((x, y) => y.n - x.n), m = Math.max(1, l[0]!.n);
  return l[0]!.n ? l.filter(x => x.n).slice(0, 6).map(x => `<div class="lv"><span>${x.p.fr}</span><i><u style="width:${(x.n / m) * 100}%"></u></i><em>${x.n}</em></div>`).join('') : '<p class="mut">Rien encore : jouez une première partie avec lui.</p>';
}
/** Les mots qu'il dit déjà : les parents cochent, le jeu s'en sert (un mot qu'il sait dire, puis des nouveaux). */
function mots(): string {
  const n = spoken().length, chip = (k: string, t: string) => `<button data-say="${esc(k)}" class="${says(k) ? 'on' : ''}">${esc(t)}</button>`, own = Object.keys(S.says).filter(k => k.startsWith('x:'));
  return `<section><h3>${n ? `Il dit ${n} mot${n > 1 ? 's' : ''}` : 'Quels mots dit-il ?'}</h3><p>Touchez chaque mot qu’il dit, même mal prononcé : « ba » pour ballon, ça compte. « Miaou » aussi. Le jeu commence par un mot qu’il sait, puis lui en apprend des nouveaux.</p></section>
  <section><h3>Les choses</h3><div class="pick">${FIRST.map(k => chip(k, label(k))).join('')}</div></section><section><h3>Les petits mots</h3><div class="pick">${[...SOCIAL.map(([k, t]) => chip(k, t)), ...own.map(k => chip(k, label(k)))].join('')}</div><div class="add"><input id="p-word" placeholder="Un autre mot" maxlength="24" autocomplete="off"><button data-act="addword">Ajouter</button></div></section>
  <section><h3>Bon à savoir</h3><p>À cet âge, il comprend beaucoup plus de mots qu’il n’en dit. Chaque enfant va à son rythme. Si quelque chose vous inquiète, ou s’il semble mal entendre, parlez-en à son médecin.</p></section>`;
}
let share = '', shareErr = '';
function telephones(): string {
  if (isFamily()) return `<section><h3>Deux téléphones</h3><p>${link.cut ? 'Ce lien a été coupé. Demandez un nouveau lien.' : link.ok ? 'Relié : sa progression est la même sur les deux téléphones.' : 'Pas de réseau pour l’instant. Tout sera réuni dès que la connexion revient.'}</p></section>`;
  if (!connected()) return '';
  return `<section><h3>Jouer à deux téléphones</h3><p>Envoyez ce lien à sa maman : elle ouvre le même jeu, avec la même planète et les mêmes mots. Le lien ne donne accès à rien d’autre.</p>${share ? `<input readonly value="${esc(share)}"><button class="big" data-act="share">Envoyer le lien</button>` : '<button class="big" data-act="mklink">Créer le lien</button>'}${shareErr ? `<p class="mut">${shareErr}</p>` : ''}${link.count ? `<button class="quit" data-act="cut">Couper les liens (${link.count})</button>` : ''}<p class="mut">Les photos et les voix enregistrées restent sur chaque téléphone.</p></section>`;
}
function bilan(): string {
  const learned = WORDS.filter(w => knows(w.id)), now = WORDS.filter(w => S.words[w.id]?.n && !knows(w.id)), days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return { l: 'DLMMJVS'[d.getDay()]!, m: Math.round((S.days[day(d)]?.s ?? 0) / 60) }; }), mx = Math.max(10, ...days.map(d => d.m));
  return `<div class="cards">${baby() ? `<div><b>${spoken().length}</b><span>mots qu’il dit</span></div><div><b>${WORDS.filter(w => S.words[w.id]?.n).length}</b><span>mots entendus</span></div>` : `<div><b>${learned.length}</b><span>mots connus</span></div><div><b>${now.length}</b><span>en cours</span></div>`}<div><b>${S.gifts}</b><span>cadeaux sur sa planète</span></div></div>
  <section><h3>Ce soir, sans écran</h3><p>${esc(idea())}</p></section>
  <section><h3>Minutes de jeu cette semaine</h3><div class="week">${days.map(d => `<div><em>${d.m || ''}</em><i style="height:${Math.max(3, (d.m / mx) * 70)}px"></i><span>${d.l}</span></div>`).join('')}</div></section>
  ${baby() ? `<section><h3>Ses jeux préférés</h3>${fav()}</section>` : `<section><h3>Son niveau dans chaque jeu</h3>${places().filter(p => p.id !== 'dodo').map(p => { const l = S.games[p.id] ? game(p.id).lvl : 0; return `<div class="lv"><span>${p.fr}</span><i><u style="width:${(l / 15) * 100}%"></u></i><em>${l || '–'}</em></div>`; }).join('')}<p class="mut">Le jeu monte tout seul après 3 réussites et redescend s’il bloque. Âge : ${months()} mois. ${STAGES[stage() - 1]}.</p></section>`}
  ${learned.length ? `<section><h3>Il connaît</h3><p class="chips">${learned.map(w => `<span>${w.fr}</span>`).join('')}</p></section>` : ''}${now.length ? `<section><h3>Il est en train d’apprendre</h3><p class="chips alt">${now.map(w => `<span>${w.fr}</span>`).join('')}</p></section>` : ''}`;
}
const seg = (k: string, cur: string | number, o: Array<[string | number, string]>) => `<div class="seg" data-seg="${k}">${o.map(([v, t]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
function reglages(): string {
  return `<section><h3>Prénom</h3><input id="p-name" value="${esc(S.name)}" maxlength="20" autocomplete="off"></section><section><h3>Né en</h3><input id="p-born" type="month" value="${esc(S.born)}"><p class="mut">L’âge règle le niveau de départ et la difficulté maximum. Vérifiez cette date.</p></section>
  <section><h3>Jeux</h3>${seg('mode', S.mode, [['auto', 'Selon l’âge'], ['petit', 'Tout-petit'], ['grand', 'Plus grand']])}<p class="mut">Tout-petit : un mot à la fois, tout ce qu’il touche répond, pas de question piège. Jusqu’à 2 ans, c’est automatique.</p></section>${telephones()}
  ${baby() ? `<section><h3>Le jeu l’écoute</h3>${seg('mic', S.mic ? 1 : 0, [[0, 'Non'], [1, 'Oui']])}<p class="mut">Dans « Mes premiers mots », le jeu fait la fête quand il entend sa voix. Rien n’est enregistré ni envoyé. Le téléphone demande l’accès au micro. Si le son devient plus faible, remettez sur Non.</p></section>` : ''}
  <section><h3>Langue du jeu</h3>${seg('lang', S.lang, [['both', 'Les deux'], ['fr', 'Français'], ['dz', 'دارجة']])}</section>
  <section><h3>Temps de jeu par jour</h3>${seg('minutes', S.minutes, [[10, '10 min'], [15, '15'], [20, '20'], [30, '30'], [0, 'Libre']])}<p class="mut">À la fin, Fennou emmène tout le monde au lit et la planète s’endort. Avant 2 ans, les médecins conseillent d’éviter les écrans, ou alors très court et avec un parent à côté.</p>${tired() ? '<button class="big" data-act="more">Donner 5 minutes de plus</button>' : ''}</section>
  <section><h3>Musique</h3>${seg('music', S.music ? 1 : 0, [[1, 'Oui'], [0, 'Non']])}</section><section><h3>L’installer sur la tablette</h3><p>Ouvrez cette page dans Safari, touchez Partager puis « Sur l’écran d’accueil ». Pour qu’il ne sorte pas du jeu : Réglages › Accessibilité › Accès guidé.</p><p class="mut">${connected() ? 'Progression sauvegardée sur le serveur.' : 'Progression gardée sur cet appareil.'}</p></section>`;
}
function famille(): string {
  return `<section><h3>Photos de la famille</h3><p>Il verra leur vraie photo dans le jeu : « Où est papa ? ». Elles restent sur cet appareil.</p><div class="fam">${FAM.map(f => `<label><i style="${photos.has(f) ? `background-image:url(${photos.get(f)})` : ''}">${photos.has(f) ? '' : '+'}</i>${f}<input type="file" accept="image/*" data-ph="${f}"></label>`).join('')}</div><p class="mut">Il faut au moins 2 photos pour lancer la question.</p></section>`;
}
let owned = new Set<string>();
function voix(): string {
  const all = allLines(), ks = [...['bravo1', 'bravo2', 'bravo5', 'hello', 'night', 'toi', 'coucou', 'boum', 'heard'], ...(baby() ? [...FIRST.map(k => word(k)), ...WORDS.filter(w => w.cat === 'animal' && !FIRST.includes(w.id))].flatMap(w => [`n-${w.id}`, ...(NOISES[w.id] ? [`e-${w.id}`] : [])]) : WORDS.flatMap(w => [`n-${w.id}`, `q-${w.id}`]))];
  return `<section><h3>Votre voix dans le jeu</h3><p>Une voix est déjà là pour chaque mot. Si vous préférez la vôtre, ou si un mot ne se dit pas comme ça chez vous, enregistrez-le.</p>${seg('vlang', lang, [['dz', 'دارجة'], ['fr', 'Français']])}</section><section class="vx">${ks.map(k => { const t = all[k]![lang === 'fr' ? 0 : 1], own = owned.has(`voice:${lang}:${k}`); return `<div data-k="${k}"><span ${lang === 'dz' ? 'dir="rtl"' : ''}>${esc(t)}${lang === 'dz' ? `<small dir="ltr">${esc(all[k]![0])}</small>` : ''}</span><button data-act="play" aria-label="Écouter"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button><button data-act="rec" class="${rec?.k === k ? 'live' : ''}" aria-label="Enregistrer"><svg viewBox="0 0 24 24">${rec?.k === k ? '<rect x="6" y="6" width="12" height="12" rx="2"/>' : '<circle cx="12" cy="12" r="7"/>'}</svg></button>${own ? '<button data-act="del" aria-label="Effacer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button>' : ''}</div>`; }).join('')}</section>`;
}
function draw(keep = false): void {
  const y = keep ? el.querySelector('main')?.scrollTop ?? 0 : 0;
  el.innerHTML = `<header><h2>Coin des parents</h2><button data-act="close">Revenir au jeu</button></header><nav>${[['bilan', 'Progrès'], ...(baby() ? [['mots', 'Ses mots']] : []), ['reglages', 'Réglages'], ['famille', 'Photos'], ['voix', 'Voix']].map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${t}</button>`).join('')}</nav><main>${({ bilan, mots, reglages, famille, voix } as Record<string, () => string>)[tab]!()}${window.parent !== window ? '<button class="quit" data-act="quit">Quitter vers Dzaryx</button>' : ''}</main>`; el.querySelector('main')!.scrollTop = y;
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
  if (sg) { const v = b.dataset['v']!; if (sg === 'lang') S.lang = v as typeof S.lang; if (sg === 'minutes') S.minutes = +v; if (sg === 'music') { S.music = v === '1'; void music(); } if (sg === 'vlang') lang = v as typeof lang; if (sg === 'mode') { S.mode = v as typeof S.mode; } if (sg === 'mic') { S.mic = v === '1'; if (S.mic) void micOn().then(ok => { micOff(); if (!ok) { S.mic = false; saveSettings(); draw(true); alert('Le micro est refusé. Autorisez-le dans les réglages du téléphone.'); } }); } saveSettings(); draw(true); return; }
  const sy = b.dataset['say']; if (sy) { S.says[sy] = { on: !says(sy), at: Date.now() }; save(); draw(true); return; }
  if (act === 'addword') { const t = (el.querySelector('#p-word') as HTMLInputElement).value.trim().toLowerCase(); if (t) { S.says[`x:${t}`] = { on: true, at: Date.now() }; save(); } draw(true); return; }
  if (act === 'mklink') { shareErr = ''; void familyLink().then(u => { share = u; }).catch(() => { shareErr = 'Le lien n’a pas pu être créé. Vérifiez la connexion et réessayez.'; }).then(() => draw(true)); return; }
  if (act === 'share') { const n = navigator as Navigator & { share?: (d: object) => Promise<void> }; if (n.share) void n.share({ title: 'Mon monde', text: 'Ouvre ce lien, puis Partager › Sur l’écran d’accueil.', url: share }).catch(() => {}); else void navigator.clipboard?.writeText(share).then(() => { shareErr = 'Lien copié.'; draw(true); }); return; }
  if (act === 'cut') { if (confirm('Couper tous les liens ? L’autre téléphone gardera sa partie, mais ne sera plus relié.')) void familyLink(true).then(() => { share = ''; shareErr = 'Liens coupés.'; }).catch(() => { shareErr = 'Pas réussi. Réessayez.'; }).then(() => draw(true)); return; }
  if (act === 'close') { rec?.r.stop(); el.hidden = true; onClose(); } if (act === 'quit') window.parent.postMessage({ type: 'monde:exit' }, '*'); if (act === 'more') { extraTime(Math.ceil(today().s / 60) - S.minutes + 5); draw(true); }
  if (act === 'play' && k) { const old = S.lang; S.lang = lang; void say(k); S.lang = old; } if (act === 'rec' && k) void record(k); if (act === 'del' && k) void idb.put(`voice:${lang}:${k}`, null).then(() => { owned.delete(`voice:${lang}:${k}`); draw(true); });
});
el.addEventListener('change', e => { const i = e.target as HTMLInputElement; if (i.id === 'p-name') S.name = i.value.trim(); if (i.id === 'p-born') { S.born = i.value; S.games = {}; S.gAt = Date.now(); } if (i.id === 'p-name' || i.id === 'p-born') { saveSettings(); return; } if (i.id === 'p-word') return; if (i.dataset['ph'] && i.files?.[0]) void photo(i.dataset['ph']!, i.files[0]); save(); });
export function openParents(close: () => void): void { onClose = close; tab = 'bilan'; hush(); void idb.keys().then(k => { owned = new Set(k); }); draw(); el.hidden = false; void pull().then(() => { if (!el.hidden && !el.contains(document.activeElement)) draw(true); }); }
void LINES;
