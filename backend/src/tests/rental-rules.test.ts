/** 18/12 : changer les conditions doit changer TOUS les textes. Sans base ni réseau (règles injectées). */
import assert from 'node:assert';
import { DEFAULT_RULES, useRulesForTest, ruleText, minAgeAny, minAgeFor, exceptionsText, rulesPrompt, ageNote, cleanRules, passportFor } from '../integrations/rental-rules.js';
async function main() {
  const wa = await import('../integrations/whatsapp-web.js');
  const { WIDGET_BASE_PROMPT } = await import('../api/routes/widget.js');
  const { Dzaryx } = await import('../config/constants.js');
  const { MESSAGES } = await import('../integrations/options-messages.js');
  const texts = [WIDGET_BASE_PROMPT, Dzaryx.SYSTEM_PROMPT as string, 'Âge minimum : 35 ans (exigence de nos assurances).', 'Minimum age required: 35', 'السن الأدنى: 35 سنة (شرط تأميناتنا).', 'The driver must be at least 35 (required by our insurance).'];
  // 1. règle d'aujourd'hui : rien ne bouge, au caractère près
  useRulesForTest(DEFAULT_RULES);
  for (const t of texts) assert.equal(ruleText(t), t);
  assert.match(wa.declineText(false), /35 ans/); assert.match(wa.declineText(true), /35 سنة/); assert.match(wa.declineText('dz'), /35 ans/);
  assert.equal(ageNote(30), ''); assert.equal(exceptionsText(), '');
  // 2. règle générale à 28 ans, passeport rendu
  useRulesForTest(cleanRules({ min_age: 28, passport: false }));
  for (const t of texts) { const r = ruleText(t); assert.doesNotMatch(r, /\b35\s*(ans|سنة)|(?:age required: |at least )35/i); }
  assert.match(ruleText('Minimum age required: 35'), /: 28$/); assert.match(wa.declineText(true), /28 سنة/);
  for (const [a, b] of [['Passeport + permis valides ; le passeport est conservé durant la location.', 'Passeport + permis valides ; le passeport est vérifié puis rendu tout de suite.'],
    ['2. Le passeport du locataire est conserve par l\'agence pendant toute la duree de la location.', '2. Le passeport est vérifié puis rendu tout de suite.'],
    ['Le passeport ou la carte d\'identité nationale du locataire est conservé par l\'agence pendant toute la durée à titre de garantie. Aucune caution.', 'Le passeport est vérifié puis rendu tout de suite. Aucune caution.']] as const) assert.equal(ruleText(a), b);
  assert.doesNotMatch(ruleText(WIDGET_BASE_PROMPT), /passeport[^.\n]{0,30}conservé/i);
  const msgs = JSON.stringify(MESSAGES.map(m => { const x = (m as unknown as { text: Record<string, (c: unknown) => string> }).text; return Object.values(x).map(f => { try { return f({}); } catch { return ''; } }); }));
  assert.match(msgs, /28 ans/); assert.doesNotMatch(msgs, /35 ans|35 سنة/);
  // 3. sa voiture à lui dès 25 ans avec passeport, le reste à 35
  useRulesForTest(cleanRules({ min_age: 35, passport: true, cars: { c1: { name: 'Voiture Test', min_age: 25, passport: true }, c2: { name: 'X', min_age: 7 } } }));
  assert.equal(minAgeFor('c1'), 25); assert.equal(minAgeFor('autre'), 35); assert.equal(minAgeFor('c2'), 35); assert.equal(minAgeAny(), 25); assert.equal(passportFor('c1'), true);
  assert.match(ageNote(30), /Voiture Test/); assert.equal(ageNote(40), ''); assert.equal(ageNote(20), '');
  assert.match(wa.declineText(false), /25 ans/); assert.match(rulesPrompt(), /EXCEPTIONS.*Voiture Test : dès 25 ans/);
  assert.match(ruleText('Âge minimum : 35 ans', 'c1'), /25 ans/); assert.match(ruleText('Âge minimum : 35 ans'), /35 ans/);
  // 4. Karim n'a pas l'outil
  const A = await import('../auth/associate.js');
  assert.ok(!A.ASSOCIATE_TOOLS.has('conditions_location'));
  console.log('✅ rental-rules'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
