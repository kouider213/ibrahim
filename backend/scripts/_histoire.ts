import { createMgPub } from '../src/marketing/pub-mg.js';
import { spawn } from 'node:child_process';
import { writeFileSync, openSync } from 'node:fs';
const PM = '/root/dzaryx/pubmg';
const emit = async (d: Record<string, unknown>) => {
  const jid = String(d.id).replace(/[^\w-]/g, '').slice(0, 24);
  const jf = `${PM}/job_${jid}.json`; writeFileSync(jf, JSON.stringify(d));
  const log = openSync(`${PM}/job_${jid}.log`, 'w');
  spawn('flock', [`${PM}/.render.lock`, 'python3', `${PM}/make.py`, jf], { cwd: PM, stdio: ['ignore', log, log], detached: true }).unref();
  console.log('JOB', jid);
  return { ok: true };
};

(async () => {
  for (const idea of ['Pas de Noël. Il atterrit bientôt, il cherche une voiture sans caution, réserve sur le site, et c\'est confirmé sur WhatsApp. 20 à 30 secondes.']) console.log('\n>>', (await createMgPub({ idea, force: true, pub_format: 'histoire' }, 'kouider', emit)).slice(0, 500));
  process.exit(0);
})();
