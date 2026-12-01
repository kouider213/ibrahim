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
const SHORT = ' Pub COURTE : 15 à 20 secondes maximum, 5 scènes au plus, phrases très courtes, l\'accroche forte dès la 1re seconde (leçon de nos dernières pubs : trop longues = peu de vues).';
const IDEAS = [
  `Question client réelle « Pour les kilomètres c'est comment ? » → réponse : kilométrage illimité, aucun supplément, tu roules dans TOUTE l'Algérie (Oran, Tlemcen, la côte, le Sud). Format question/réponse, on n'a JAMAIS fait de pub sur le kilométrage illimité.${SHORT}`,
  `Vacances de Noël : tu rentres au pays pour les fêtes ? Réserve AVANT d'atterrir : confirmation en moins d'une heure, voiture remise à l'aéroport d'Oran, service 7j/7 même les jours fériés. Urgence générale seulement (« pour les fêtes, les voitures partent vite »).${SHORT}`,
  `Zéro surprise : assurance INCLUSE (aucun supplément), aucune caution, l'acompte de 3 jours est déduit du total, clim et chauffage dans toutes les voitures. Format « 3 raisons » ou comparaison simple, sans accuser les autres agences, sans aucun chiffre d'argent.${SHORT}`,
];
(async () => {
  for (const idea of IDEAS) console.log('\n>>', (await createMgPub({ idea, force: true }, 'kouider', emit)).slice(0, 500));
  process.exit(0);
})();
