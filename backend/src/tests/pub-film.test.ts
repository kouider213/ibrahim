/** 02/01/2027 — pubs « film » écrites par Dzaryx, remplacement d'une pub dépassée, textes qui suivent les conditions. */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { filmCaption, filmIssues, filmLabelIssues, filmScenes, filmSubject, filmText, remakeIdea, voiceOf } from '../marketing/pub-film.js';
import { cleanScript } from '../marketing/pub-mg.js';

const bon = ['Trois heures du matin. Tu dors. Ton appartement à Oran, lui, travaille.', 'Les voyageurs, les clés, le ménage : on s\'occupe de tout.', 'Chaque mois, tu reçois ton relevé.', 'Pas loué ? Rien à payer.', 'Alors dors tranquille.', 'Confie-nous ton bien sur Fik Conciergerie point com.'];
assert.deepEqual(filmIssues(bon), []);
assert.ok(filmIssues(bon.slice(3)).length, 'trop court');
assert.ok(filmIssues([...bon.slice(0, 4), 'Dès 25 € la journée.', bon[5]!]).some(x => /prix/.test(x)));
assert.ok(filmIssues([bon[0]!, 'Vous partez quand vous voulez.', ...bon.slice(2)]).some(x => /vous/.test(x)));
assert.ok(filmLabelIssues({ title: 'Votre foyer', says: bon, caption: 'Séjour tout inclus', hashtags: [] }).length === 2);
const t = filmText({ title: ' « Dors » ', says: bon.slice(0, 5), appel: 'Viens', caption: 'x', hashtags: ['oran'] });
assert.ok(t.title === 'Dors' && t.says.length === 6 && /Fik Conciergerie point com/.test(t.says[5]!), 'appel sans le nom → appel sûr');
const sc = cleanScript({ title: 't', caption: 'c', hashtags: [], scenes: filmScenes(bon, 'pied') }).scenes;
assert.ok(sc.length === 6 && sc[0]!.type === 'hook' && sc[5]!.type === 'cta', 'les 6 phrases restent, rien n\'est raccourci');
const cap = filmCaption('Oran 🌊\n👉 fikconciergerie.com\n\nTu viens quand ?', { age: 30, days: 3, rental: true });
assert.ok(cap.match(/fikconciergerie\.com/g)!.length === 1 && /dès 30 ans, 3 jours minimum/.test(cap) && /IA/.test(cap));
assert.ok(!/ans/.test(filmCaption('x', { age: 35, days: 4, rental: false })), 'appartement ou importation : pas de conditions de location');
assert.ok(filmSubject(['le mariage à Oran'], () => 0.5) !== 'le mariage à Oran');
assert.equal(voiceOf('{"script":{"scenes":[{"say":"Salut \\"toi\\"","bg":"seq"},{"say":"Viens"}]}}'), 'Salut "toi" Viens');
assert.ok(/zéro caution/.test(remakeIdea('A', 'b', ['« zéro caution »'])));

// Garde-fou : un fichier qui écrit une condition de location en dur doit passer par les réglages (rental-rules), sinon il ne suivra pas un changement.
const root = path.resolve(process.cwd(), 'src'), CLAIM = /\b(sans caution|z[ée]ro caution|35 ans|kilom[ée]trage illimit[ée]|km illimit[ée]s?|4 jours minimum)\b/i;
const CONNUS = new Set([   // vus un par un le 02/01 : recherche de mots, explications au cerveau, texte adapté par celui qui l'appelle
  'config/constants.ts', 'marketing/video-project-store.ts', 'marketing/scene-assembler.ts', 'marketing/import-ads.ts', 'marketing/pub-cond.ts', 'marketing/pub-mg.ts', 'marketing/pub-variety.ts', 'integrations/agencies-core.ts', 'integrations/vehicle-kinds.ts',
  'integrations/grand-coach-sages.ts', 'integrations/client-signals.ts', 'integrations/partner-cond.ts', 'integrations/foresight.ts', 'integrations/jarvis3-tools.ts', 'integrations/jarvis4-tools.ts', 'integrations/inbox.ts', 'integrations/tiktok-web.ts', 'integrations/tools.ts']);
const perdus: string[] = [];
const walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
  const p = path.join(d, f.name), r = path.relative(root, p);
  if (f.isDirectory()) { if (f.name !== 'tests') walk(p); continue; }
  if (!r.endsWith('.ts') || CONNUS.has(r)) continue;
  const s = fs.readFileSync(p, 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).map(l => l.replace(/\s\/\/ .*$/, '').replace(/\/\*.*?\*\//g, '')).join('\n');
  if (CLAIM.test(s) && !/\b(ruleText|applyRules|condText|condLines)\b/.test(s)) perdus.push(r);
} };
walk(root);
assert.deepEqual(perdus, [], 'conditions écrites en dur sans passer par les réglages');
console.log('✅ pub-film OK'); process.exit(0);
