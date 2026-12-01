import { createMgPub } from '../src/marketing/pub-mg.js';
import { listStudioJobs, saveJob } from '../src/marketing/video-studio.js';
import { spawn } from 'node:child_process';
import { writeFileSync, openSync } from 'node:fs';
const PM = '/root/dzaryx/pubmg';
const emit = async (d: Record<string, unknown>) => {
  const jid = String(d.id).replace(/[^\w-]/g, '').slice(0, 24);
  const jf = `${PM}/job_${jid}.json`; writeFileSync(jf, JSON.stringify(d));
  const log = openSync(`${PM}/job_${jid}.log`, 'w');
  spawn('flock', [`${PM}/.render.lock`, 'python3', `${PM}/make.py`, jf], { cwd: PM, stdio: ['ignore', log, log], detached: true }).unref();
  console.log('JOB', jid); return { ok: true };
};
(async () => {
  const j = (await listStudioJobs()).jobs.find(x => x.id === '26749b2c');
  if (j) { Object.assign(j, { status: 'error', step: 'Annulée (doublon Noël)', error: 'annulée' }); await saveJob(j); console.log('cancelled 26749b2c'); }
  const idea = `PAS de Noël ni de fêtes dans cette pub (une autre pub en parle déjà). Thème UNIQUE : « Zéro surprise ». Accroche du genre « Louer à Oran sans mauvaise surprise ? » puis 3 raisons : 1) assurance INCLUSE, aucun supplément ; 2) aucune caution, l'acompte de 3 jours est déduit du total ; 3) clim et chauffage dans toutes les voitures. Puis CTA. Format 3 raisons. EXACTEMENT 5 scènes, 15 à 20 secondes, phrases très courtes. Ne parle QUE de location de voitures (pas d'immobilier, pas de conciergerie).`;
  console.log('>>', (await createMgPub({ idea, force: true }, 'kouider', emit)).slice(0, 400));
  process.exit(0);
})();
