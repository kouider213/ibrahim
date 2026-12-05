/** Retouches de brouillon par le code (05/12). Run: npx tsx src/tests/draft-edits.test.ts */
import assert from 'assert';
import { applyDraftEdit } from '../integrations/draft-edits.js';
let ok = 0, ko = 0;
const t = (n: string, f: () => void) => { try { f(); ok++; console.log('✅', n); } catch (e) { ko++; console.log('❌', n, (e as Error).message); } };

const D1 = "Bonjour ! Effectivement, nous n'avons pas de numéro algérien car nous travaillons principalement avec une clientèle étrangère. Comme nous sommes nous-mêmes basés entre l'Europe et l'Algérie, ce numéro WhatsApp unique nous permet de centraliser toutes les demandes. Dites-moi, c'est pour une location de voiture ou pour un autre service ? Si c'est pour une location, j'ai juste besoin de vos dates. À tout de suite !";
t('03/12 enlève tout le reste apartir de dites moi', () => {
  const r = applyDraftEdit('Non enlève tout le reste apartir de dites moi', D1)!;
  assert.ok(r, 'null'); assert.ok(r.draft.endsWith('centraliser toutes les demandes.'), r.draft); assert.ok(r.removed.startsWith('Dites-moi'), r.removed); assert.equal(r.kind, 'cut_end');
});
const D2 = "Pour l'aménagement de vos F3 :\n- Priorité à la literie.\n- Déco : style moderne, sobre et lumineux. Si vous souhaitez qu'on en discute plus en détail de vive voix, Kouider peut vous appeler quand vous êtes disponible.";
t('05/12 enlève tout après su vous souhaitez (faute)', () => {
  const r = applyDraftEdit('Non enlève tout après su vous souhaitez', D2)!;
  assert.ok(r); assert.ok(r.draft.endsWith('sobre et lumineux.'), r.draft); assert.ok(r.removed.startsWith('Si vous souhaitez'));
});
t('après X en milieu de phrase = après la phrase', () => {
  const r = applyDraftEdit('enlève tout après centraliser', D1)!;
  assert.ok(r.draft.endsWith('toutes les demandes.'), r.draft);
});
t('enlève la dernière phrase', () => {
  const r = applyDraftEdit('enlève la dernière phrase', D1)!;
  assert.ok(r.draft.endsWith('vos dates.'), r.draft); assert.equal(r.removed, 'À tout de suite !');
});
t('enlève une phrase du milieu', () => {
  const r = applyDraftEdit('enlève dites moi c\'est pour une location de voiture ou pour un autre service', D1)!;
  assert.ok(!/Dites-moi/.test(r.draft) && /demandes\. Si c'est/.test(r.draft), r.draft); assert.equal(r.kind, 'remove');
});
t('enlève quelques mots', () => {
  const r = applyDraftEdit('enlève principalement', D1)!;
  assert.ok(/travaillons avec une/.test(r.draft), r.draft);
});
t('remplace = laissé au cerveau', () => assert.equal(applyDraftEdit('enlève on peut échanger par téléphone remplace sa par laisser nous le temps', D1), null));
t('passage introuvable = null', () => assert.equal(applyDraftEdit('enlève tout après la caution est obligatoire', D1), null));
t('oui / change en darija = null', () => { assert.equal(applyDraftEdit('oui', D1), null); assert.equal(applyDraftEdit('change écris le en darija', D1), null); });
t('enlève tout = null (pas de coupe totale)', () => assert.equal(applyDraftEdit('enlève tout', D1), null));
console.log(`\n${ok} ok, ${ko} échec(s)`); process.exit(ko ? 1 : 0);
