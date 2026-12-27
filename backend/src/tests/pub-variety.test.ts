/** 27/12 : variété des pubs. Aucune base, aucun rendu. npx tsx src/tests/pub-variety.test.ts */
import assert from 'node:assert/strict';
import { CODE_FORMATS, codeScript, MECHANICS, myths, nextLook, nextTheme, parseShorts, pickFormat, rankMechanics, THEMES, type VCar } from '../marketing/pub-variety.js';
import { ORIGIN } from '../integrations/agencies-core.js';
import { claimsNow } from '../marketing/pub-cond.js';
import { codeFormatAsked, DISPO_RE, SHORT_WORDS } from '../marketing/pub-mg.js';
const c = (name: string, category: string, seats = 5, transmission = 'manuelle'): VCar => ({ id: name.toLowerCase().replace(/[^a-z0-9]/g, ''), name, category, seats, transmission });
const cars = [c('Fiat 500 X', 'berline'), c('Clio 4 Diesel', 'citadine'), c('Berlingo', 'familiale', 7), c('Jogger', 'familiale'), c('Dacia Duster', 'SUV'), c('Clio 5 Alpine', 'premium'), c('i10', 'citadine', 5, 'automatique'), c('Fiat 500', 'citadine', 4, 'automatique'), c('Creta', 'SUV'), c('Mercedes CLS — Mariage', 'premium', 5, 'Automatique'), c('Sandero', 'citadine'), c('Jumpy 9 Places', 'familiale', 9), c('Clio campus', 'citadine'), c('Renault Duster', 'SUV')];
const w = (s: string) => s.split(/\s+/).map(x => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let n = 0; const texts = new Set<string>();
for (let i = 0; i < 400; i++) for (const f of CODE_FORMATS) {
  const s = codeScript(f, cars.slice().sort(() => rnd() - 0.5), ORIGIN, nextLook(null, rnd), '', rnd); if (!s) continue; n++;
  const all = s.scenes.map(x => x.say).join(' '); texts.add(all);
  assert.ok(w(all).length <= SHORT_WORDS + 6, `${f} trop long : ${all}`); assert.ok(!DISPO_RE.test(`${all} ${s.caption}`), all);
  assert.equal(s.scenes.at(-1)!.type, 'cta'); assert.match(all, /fik conciergerie point com\.$/);
  for (const x of s.scenes) for (const cue of [...((x['cues'] as string[]) ?? []), ...((x['rows'] as string[][]) ?? []).map(r => r[1]!)]) assert.ok(w(x.say).some(y => y.includes(cue)), `repère « ${cue} » absent de « ${x.say} »`);
  if (/automatique/i.test(all)) { const v = cars.find(y => y.id === s.scenes[0]!['car'])!; assert.match(v.transmission!, /auto/i, `${v.name} n'est pas automatique`); }
}
for (const only of ['i10', 'Clio 4 Diesel']) for (let i = 0; i < 30; i++) assert.ok(codeScript('devine', [c(only, 'citadine'), c('Creta', 'SUV')], ORIGIN, nextLook(null, rnd), only, rnd), `devine impossible avec ${only}`);   // « i10 » : nom trop court pour un repère
assert.ok(n > 1900, `scripts ratés : ${n}`); assert.ok(texts.size > 120, `pas assez varié : ${texts.size}`);
// les conditions changent → la pub ne ment pas
const strict = { ...ORIGIN, deposit: 300, km_day: 200, insurance: 'none' as const };
for (let i = 0; i < 60; i++) for (const f of CODE_FORMATS) { const s = codeScript(f, cars, strict, nextLook(null, rnd), '', rnd); if (s) assert.doesNotMatch(JSON.stringify(s), /pas de caution|sans caution|une caution|kilomètres sont|assurance est|km illimité/i); }
assert.equal(myths(strict).length, 4); assert.equal(myths(ORIGIN).length, 7);
assert.equal(codeScript('devine', cars, ORIGIN, nextLook(null), 'une pub devine avec le Creta')!.scenes[0]!['car'], 'creta');
// jamais un des 4 derniers styles
const all = ['probleme', 'pov', 'question', 'flotte', ...CODE_FORMATS];
for (let i = 0; i < 500; i++) assert.ok(!['duel', 'pov', 'mythe', 'flotte'].includes(pickFormat(all, ['duel', 'pov', 'mythe', 'flotte', 'question'], [], rnd)));
for (let i = 0; i < 50; i++) { const l = nextLook({ trans: 'or', end: 'or' }, rnd); assert.ok(l.trans !== 'or' && l.end !== 'or'); assert.ok(!['famille', 'nuit'].includes(nextTheme(['famille', 'nuit'], rnd).id)); }
const m = rankMechanics([{ desc: 'Il fourgue son Cayenne, tu le prends ? #porsche', plays: 318000, net: 'TikTok' }, { desc: 'match de foot', plays: 9e6, net: 'TikTok' }, { desc: 'Récupération d’une voiture à l’aéroport', plays: 1400, net: 'YouTube' }, { desc: 'location prix par jour', plays: 19000, net: 'YouTube' }]);
assert.equal(m[0]!.id, 'combien'); assert.ok(m.some(x => x.id === 'choix') && m.some(x => x.id === 'vecu'));
const freq: Record<string, number> = {}; for (let i = 0; i < 4000; i++) { const f = pickFormat(['duel', 'mots'], ['duel', 'mots', 'a', 'b', 'c'], [{ ...m[0]!, formats: ['duel'] }], rnd); freq[f] = (freq[f] ?? 0) + 1; }
assert.deepEqual(parseShorts('x"accessibilityText":"Location, à Oran \\u0026 Alger, 19 mille vues, il y a 2 ans - lire" "accessibilityText":"Clio 5, 1,4 mille vues, il y a 9 mois" "accessibilityText":"Duster, 52 vues, il y a 12 jours"').map(x => [x.desc, x.plays]), [['Location, à Oran & Alger', 19000], ['Clio 5', 1400], ['Duster', 52]]);
for (const [t, f] of [['fais une pub devine la voiture', 'devine'], ['un duel Clio contre Duster', 'duel'], ['pub vrai ou faux', 'mythe'], ['une pub pour la Clio', '']]) assert.equal(codeFormatAsked(t!), f, t);
assert.equal(THEMES.length, new Set(THEMES.map(x => x.id)).size); assert.ok(MECHANICS.every(x => x.formats.length)); void claimsNow;
console.log('✅ pub-variety', texts.size, 'textes différents'); process.exit(0);
