/** 26/12 : changer de numéro WhatsApp / d'adresse → tous les textes suivent, l'ancien numéro reste à nous. Sans base ni réseau. */
import assert from 'node:assert/strict';
async function main() {
  const R = await import('../integrations/rental-rules.js');
  const { WIDGET_BASE_PROMPT } = await import('../api/routes/widget.js');
  const { Dzaryx } = await import('../config/constants.js');
  const { compareWa } = await import('../integrations/wa-number.js');
  const { realPhone } = await import('../notifications/client-care.js');
  const T = [WIDGET_BASE_PROMPT, Dzaryx.SYSTEM_PROMPT as string, 'Agence Fik Conciergerie — Hay Badr, Oran', 'Hay Badr, Oran, Algérie', 'agence à Hay Badr (Oran)', "retrait à l'agence Hay Badr", 'contact@fikconciergerie.com'];
  R.useRulesForTest(R.DEFAULT_RULES);
  for (const t of T) assert.equal(R.ruleText(t), t, 'rien ne bouge sans changement');
  assert.ok(R.isOwnWa('+32 466 31 14 69')); assert.ok(!R.isOwnWa('+213 555 00 11 22')); assert.ok(!realPhone('32466311469'));
  const addr = '12 rue Test, Akid Lotfi, Oran 31000, Algérie';
  R.useRulesForTest(R.DEFAULT_RULES, '213555001122', { address: addr, email: 'a@b.com', old: ['32466311469'] });
  for (const t of T) { const r = R.ruleText(t); assert.doesNotMatch(r, /466 ?31 ?14 ?69|Derbouz|contact@fik/); if (t !== Dzaryx.SYSTEM_PROMPT) assert.doesNotMatch(r, /Hay Badr/, r.match(/.{40}Hay Badr.{20}/)?.[0]); }
  assert.match(R.ruleText(WIDGET_BASE_PROMPT), /213 ?555/); assert.ok(R.ruleText(WIDGET_BASE_PROMPT).includes(addr));
  assert.equal(R.ruleText(T[2]!), `Agence Fik Conciergerie — ${addr}`); assert.equal(R.ruleText(T[3]!), addr);
  assert.ok(R.isOwnWa('0555001122')); assert.ok(R.isOwnWa('32466311469'), 'ancien numéro = à nous'); assert.ok(!realPhone('213555001122'));
  assert.equal(compareWa(true, true, '32466311469', '+32 466 31 14 69').same, true);
  assert.equal(compareWa(true, true, '32466311469', '213555001122').same, false);
  assert.equal(compareWa(true, true, '', '213555001122').same, null, 'numéro inconnu = pas de fausse alerte');
  assert.equal(compareWa(true, false, '32466311469', '213555001122', 'ABCD-1234').code, 'ABCD-1234');
  assert.equal(compareWa(true, true, '213555001122', '213555001122', 'ABCD-1234').code, '');
  console.log('✅ wa-number'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
