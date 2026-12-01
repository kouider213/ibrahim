import { createMgPub } from '../src/marketing/pub-mg.js';
import { spawn } from 'node:child_process';
import { writeFileSync, openSync } from 'node:fs';
const PM = '/root/dzaryx/pubmg';
const emit = async (d: Record<string, unknown>) => {
  const jid = String(d.id).replace(/[^\w-]/g, '').slice(0, 24);
  const jf = `${PM}/job_${jid}.json`; writeFileSync(jf, JSON.stringify(d));
  const log = openSync(`${PM}/job_${jid}.log`, 'w');
  void spawn; console.log('NO-RENDER'); if (0) spawn('flock', [`${PM}/.render.lock`, 'python3', `${PM}/make.py`, jf], { cwd: PM, stdio: ['ignore', log, log], detached: true }).unref();
  console.log('JOB', jid);
  return { ok: true };
};

(async () => {
  for (const idea of ['Vraie question de client sur WhatsApp : « Vous travaillez le vendredi et les jours fériés ? » → réponse vraie : oui, 7j/7, jours fériés inclus, même l\'Aïd et Yennayer, confirmation en moins d\'une heure. Scènes : hook, pov chat (question + réponse), check (7j/7 · jours fériés · confirmation < 1 h), photo d\'une voiture, cta. PAS de Noël. 20 à 25 secondes.']) console.log('\n>>', (await createMgPub({ idea, force: true, pub_format: 'question' }, 'kouider', emit)).slice(0, 500));
  process.exit(0);
})();
