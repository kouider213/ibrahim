// ATELIER DE CODE DE DZARYX (28/10/2026) — crontab root du VPS, toutes les 5 min (pas pm2 : cron_restart tuerait une tâche en cours).
// Lit la file app_kv `dev:queue` (outil se_coder, bugs de l'auto-critique, veille hebdo) et lance Claude Code en mode
// auto dans /root/dzaryx : code, tsc, tests, mise en ligne (skill dzaryx-livraison), puis rapport à Kouider sur Telegram
// (tgcall/outbox) : tout de suite pour « maintenant », à 5h pour la nuit.
// Garde-fous : une tâche à la fois (verrou), jamais si l'arbre git a des modifs non commitées (séance de dev en cours),
// 4 tâches max par nuit, 75 min max par tâche ; les modifs laissées à moitié sont rangées dans un git stash nommé.
import { createClient } from '@supabase/supabase-js';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';

const REPO = '/root/dzaryx';
const LOCK = '/root/.dzaryx-dev.lock';
const LOGS = '/root/dzaryx-dev-logs';
const OUTBOX = `${REPO}/tgcall/outbox`;
const NIGHT = { from: 30, to: 4 * 60 + 45 };   // 0h30 → 4h45 (heure de Bruxelles) ; il se lève à 5h
const REPORT_HOUR = 5;
const MAX_PER_NIGHT = 4;
const TASK_TIMEOUT_MS = 75 * 60_000;

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function kvGet(key, fallback) {
  const { data } = await sb.from('app_kv').select('value').eq('key', key).maybeSingle();
  try { return data?.value ? JSON.parse(data.value) : fallback; } catch { return fallback; }
}
async function kvSet(key, value) {
  const { error } = await sb.from('app_kv').upsert({ key, value: JSON.stringify(value), expires_at: null, updated_at: new Date().toISOString() });
  if (error) throw new Error(`app_kv ${key}: ${error.message}`);
}
// Relit la file juste avant d'écrire : Dzaryx peut y avoir ajouté une tâche pendant le travail
async function updateTask(id, patch) {
  const q = await kvGet('dev:queue', []);
  const t = q.find(x => x.id === id);
  if (t) Object.assign(t, patch);
  await kvSet('dev:queue', q);
}

function brussels() {
  const p = new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const g = t => p.find(x => x.type === t)?.value ?? '';
  return { min: Number(g('hour')) * 60 + Number(g('minute')), hour: Number(g('hour')), weekday: g('weekday'), day: `${g('year')}-${g('month')}-${g('day')}` };
}

function telegram(text) {
  mkdirSync(OUTBOX, { recursive: true });
  writeFileSync(`${OUTBOX}/${Date.now()}-atelier.txt`, text);
}

const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).trim();
const dirty = () => git('status', '--porcelain', '--untracked-files=no') !== '';

function undoPrompt(task) {
  return [
    `Tu es l'atelier de code autonome de Dzaryx. Kouider n'est pas là : décide seul.`,
    `TÂCHE n° ${task.id} : ${task.text}.`,
    `Dans ${REPO} : annule les commits ${task.from_sha}..${task.to_sha} (git revert --no-edit, du plus récent au plus ancien ; résous proprement un conflit éventuel en gardant le code d'avant le chantier ET les changements faits depuis par d'autres).`,
    `cd backend && npx tsc --noEmit = 0 erreur, puis mets en ligne selon le skill dzaryx-livraison (Railway, app gh-pages si simulator/ a changé, pm2 VPS si tgcall/ ou cloudpc/ a changé) et vérifie le déploiement.`,
    `TERMINE EXACTEMENT par :`,
    `STATUT: OK   (ou STATUT: ÉCHEC)`,
    `RAPPORT KOUIDER: <1 à 3 phrases simples : ce qui a été retiré, que tout est revenu comme avant>`,
  ].join('\n');
}

function prompt(task) {
  return [
    `Tu es l'atelier de code autonome de Dzaryx (l'assistant IA de Kouider). Kouider n'est PAS là (il dort ou travaille) : personne ne répondra à tes questions, décide seul comme un bon développeur senior et va jusqu'au bout.`,
    `TÂCHE n° ${task.id} (source : ${task.source === 'kouider' ? 'demandée par Kouider' : task.source === 'veille' ? 'veille hebdomadaire' : "bug trouvé par l'auto-critique de Dzaryx"}) :`,
    task.text,
    task.source === 'veille' ? `CETTE TÂCHE EST UNE RECHERCHE : ne modifie aucun fichier, ne fais aucun commit, ne mets rien en ligne. Rends seulement le rapport.` : ``,
    `Méthode :`,
    `- Le projet est dans ${REPO} (lis CLAUDE.md et l'état dans DZARYX/). Ta mémoire (MEMORY.md) contient les décisions de Kouider : respecte-les (idées refusées, règles).`,
    `- Si c'est un bug vécu : retrouve le vrai échange (table conversations, logs pm2) pour comprendre la cause avant de corriger.`,
    `- Si la demande est vague (« une nouveauté », « une amélioration », « surprends-moi ») : c'est à toi de choisir. Relis ses derniers jours (conversations, ce qui l'a agacé, ce qu'il fait souvent à la main, app_kv improve:dev, DZARYX/BUGS.md), choisis LA chose qui lui fera gagner le plus de temps ou d'argent (jamais une idée déjà refusée dans la mémoire), et fais-la à fond.`,
    `- Si la demande est dictée à la voix, elle peut contenir des mots mal compris : retrouve le sens le plus probable.`,
    `- Fais-le complètement et proprement, dans le style du code existant. Ajoute ce qui rend la fonction vraiment utile (et ce à quoi Kouider n'aurait pas pensé) tant que ça reste dans le sujet.`,
    `- cd backend && npx tsc --noEmit = 0 erreur ; lance les tests utiles (crash-test sandboxé si ça touche les conversations). Ne démarre JAMAIS un 2e backend local.`,
    `- Le repo est PUBLIC : aucun secret, aucune donnée de santé ou perso dans le code. AVANT chaque git push : node scripts/git-hooks/secret-guard.mjs --range origin/main..HEAD doit dire « ✅ rien » (sinon retire la valeur, git commit --amend / nouveau commit, jamais --no-verify).`,
    `- Ne touche pas aux données réelles (clients, réservations, paiements) et n'envoie rien à un client : seulement du code.`,
    `- Commit (git add de fichiers précis), puis mets en ligne en suivant le skill dzaryx-livraison (push Railway, app gh-pages si l'app change, redémarrage pm2 VPS si besoin) et vérifie que c'est bien déployé.`,
    `- APRÈS la mise en ligne, vérifie-toi comme un testeur : déploiement Railway SUCCESS, /health de Railway et du VPS, puis essaie TA nouveauté en vrai dans le bac à sable (scripts/crash-test.ts avec un filtre, ou un petit src/tests/_x.ts) et 2-3 questions de base (réservations de demain, WhatsApp non lus) pour être sûr que rien d'autre n'est cassé. Si quelque chose ne va plus : git revert de tes commits, remets en ligne, et STATUT: ÉCHEC avec l'explication.`,
    `- Mets à jour ta mémoire si c'est une nouveauté importante.`,
    `- Si la tâche est impossible ou dangereuse, ne force pas : explique pourquoi.`,
    ``,
    `TERMINE ta réponse EXACTEMENT par :`,
    `STATUT: OK   (ou STATUT: ÉCHEC)`,
    `RAPPORT KOUIDER: <en français simple, 2 à 5 phrases pour Kouider : ce que tu as fait, comment s'en servir (la phrase à dire à Dzaryx), ce qui reste à faire par lui s'il y a quelque chose>`,
  ].join('\n');
}

// 09/11 — Kouider arrête l'abonnement Claude Code. Sans lui, `claude -p` répond « pas connecté / abonnement / limite » au lieu de coder.
// Avant : chaque tâche partait en ❌ ÉCHEC avec un rapport incompréhensible, 4 fois par nuit. Maintenant : l'atelier se met EN PAUSE
// (app_kv dev:atelier_off), prévient Kouider UNE fois, garde toutes les demandes dans la file, et re-teste une fois par jour :
// le jour où un abonnement revient, il reprend tout seul là où il s'était arrêté.
const OFF_RE = /not logged in|please run \/login|invalid api key|authentication[_ ]error|oauth token|subscription|credit balance is too low|unauthorized|\b401\b|\b403\b/i;
// 27/12 (veille hebdo, idée OpenClaw « réessayer quand la limite est levée ») : limite de quelques heures ≠ abonnement terminé.
// La demande reste dans la file et repart toute seule ; avant : pause de 24 h annoncée à tort, ou demande perdue en ❌.
const LIMIT_RE = /(hit|reached|exceeded) (your|the) [\w\s-]{0,30}limit|usage limit|limit (will )?resets?\b/i;
const claudeLimited = out => !/STATUT:\s*(OK|ÉCHEC|ECHEC)/i.test(out) && LIMIT_RE.test(out.slice(-1500));
const claudeOff = out => !/STATUT:\s*(OK|ÉCHEC|ECHEC)/i.test(out) && OFF_RE.test(out.slice(-4000));
function claudeEnv() { return Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^ANTHROPIC_(API_KEY|AUTH_TOKEN)$/.test(k))); }
function claudeAlive() {
  const r = spawnSync('claude', ['-p', 'Réponds seulement : OK', '--output-format', 'json'], { cwd: '/root', encoding: 'utf8', timeout: 90_000, env: claudeEnv() });
  if (r.error) return false;
  let text = ''; try { text = JSON.parse(r.stdout).result ?? ''; } catch { text = r.stdout ?? ''; }
  return !claudeOff(`${text}\n${r.stderr ?? ''}`) && /\bOK\b/i.test(text);
}

function runClaude(task) {
  mkdirSync(LOGS, { recursive: true });
  const r = spawnSync('claude', ['-p', task.kind === 'undo' ? undoPrompt(task) : prompt(task), '--permission-mode', 'auto', '--output-format', 'json'], {
    cwd: '/root', encoding: 'utf8', timeout: TASK_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024,
    // 04/11 Kouider : le crédit API Claude (10 €) est réservé à Dzaryx → l'atelier passe par l'abonnement Claude Code, jamais par la clé API
    env: claudeEnv(),
  });
  writeFileSync(`${LOGS}/${task.id}-${Date.now()}.json`, `${r.stdout ?? ''}\n--- stderr ---\n${r.stderr ?? ''}`);
  if (r.error?.code === 'ENOENT') return { ok: false, off: true, report: 'Claude Code n\'est plus installé sur le serveur.' };
  if (r.error) return { ok: false, report: `l'atelier s'est arrêté (${r.error.code === 'ETIMEDOUT' ? 'plus de 75 min' : r.error.message}).` };
  let text = '';
  try { text = JSON.parse(r.stdout).result ?? ''; } catch { text = r.stdout ?? ''; }
  if (claudeLimited(`${text}\n${r.stderr ?? ''}`)) return { ok: false, later: true, report: 'limite Claude Code atteinte pour l\'instant.' };
  if (claudeOff(`${text}\n${r.stderr ?? ''}`)) return { ok: false, off: true, report: 'abonnement Claude Code terminé ou non connecté.' };
  const ok = /STATUT:\s*OK/i.test(text);
  const report = (text.split(/RAPPORT KOUIDER:\s*/i)[1] ?? text.slice(-600)).trim().slice(0, 1500);
  return { ok, report };
}

async function healthy() {
  for (let i = 0; i < 6; i++) {   // tsx watch recharge en quelques secondes
    try { const r = await fetch('http://localhost:3000/health', { signal: AbortSignal.timeout(8000) }); if (r.ok) return true; } catch { /* */ }
    await new Promise(r => setTimeout(r, 10_000));
  }
  return false;
}

async function main() {
  const now = brussels();
  const night = now.min >= NIGHT.from && now.min <= NIGHT.to;

  // Rapport de la nuit → au réveil
  const pending = await kvGet('dev:report_pending', []);
  if (pending.length && now.hour >= REPORT_HOUR && now.hour < 22 && !night) {
    telegram(`🛠️ Cette nuit je me suis amélioré tout seul (${pending.length} chantier${pending.length > 1 ? 's' : ''}) :\n\n${pending.join('\n\n')}\n\nDis « qu'est-ce que tu as codé ? » pour revoir la liste.`);
    await kvSet('dev:report_pending', []);
  }

  // Atelier en pause (plus d'abonnement Claude Code) : rien ne tourne, un seul re-test par jour.
  const off = await kvGet('dev:atelier_off', null);
  if (off) {
    if (Date.now() - Date.parse(off.probed_at ?? off.since) < 24 * 3600_000) return;
    if (!claudeAlive()) { await kvSet('dev:atelier_off', { ...off, probed_at: new Date().toISOString() }); log('atelier toujours en pause'); return; }
    await kvSet('dev:atelier_off', null);
    const waiting = (await kvGet('dev:queue', [])).filter(t => t.status === 'todo').length;
    telegram(`🛠️ Mon atelier de code est de retour (abonnement Claude Code actif).${waiting ? ` Je reprends les ${waiting} demande${waiting > 1 ? 's' : ''} gardée${waiting > 1 ? 's' : ''} en attente, la nuit comme avant.` : ''}`);
    log('atelier de retour');
  }

  if (Date.now() < Number(await kvGet('dev:limit_until', 0))) return;   // limite Claude Code : on réessaie toutes les 45 min

  let q = await kvGet('dev:queue', []);
  // Tâche restée « en cours » (VPS redémarré pendant le travail)
  for (const t of q.filter(t => t.status === 'running' && Date.now() - Date.parse(t.started_at ?? t.at) > 2 * TASK_TIMEOUT_MS)) {
    await updateTask(t.id, { status: 'todo', started_at: undefined });
  }

  // Veille hebdo : nuit de samedi à dimanche
  if (now.weekday.startsWith('dim') && night && !q.some(t => t.source === 'veille' && Date.now() - Date.parse(t.at) < 3 * 86400_000)) {
    const src = readFileSync(`${REPO}/backend/src/integrations/self-dev.ts`, 'utf8');   // même texte que l'outil se_coder 'veille'
    const text = (src.match(/WEEKLY_WATCH = ([\s\S]*?);\n/)?.[1] ?? '').split(/'\s*\+\s*'/).join('').replace(/^'|'$/g, '').replace(/\\'/g, "'")
      || 'VEILLE HEBDO : nouveautés Anthropic, GitHub (agents IA open source dont Hermes Agent), assistants vocaux → max 3 fonctions utiles à Kouider, codées, testées, en ligne.';
    q.push({ id: Math.random().toString(36).slice(2, 7), text, source: 'veille', now: false, status: 'todo', at: new Date().toISOString() });
    await kvSet('dev:queue', q);
  }

  const doneTonight = q.filter(t => t.done_at && Date.now() - Date.parse(t.done_at) < 6 * 3600_000 && !t.now).length;
  const task = q.find(t => t.status === 'todo' && t.now)
    ?? (night && doneTonight < MAX_PER_NIGHT ? q.find(t => t.status === 'todo' && t.source === 'kouider') ?? q.find(t => t.status === 'todo') : undefined);
  if (!task) return;

  if (dirty()) {   // Kouider est en séance de dev avec Claude Code : on attend
    if (task.now && !task.waiting_told) {
      telegram(`🛠️ « ${task.text.slice(0, 80)} » : une séance de code est déjà en cours sur le serveur, je m'y mets dès qu'elle est finie.`);
      await updateTask(task.id, { waiting_told: true });
    }
    log('arbre git modifié → attente');
    return;
  }

  log('tâche', task.id, task.text.slice(0, 100));
  await updateTask(task.id, { status: 'running', started_at: new Date().toISOString() });
  if (task.now && task.source === 'kouider') telegram(`🛠️ Je me mets au code : « ${task.text.slice(0, 120)} ». Rapport dès que c'est en ligne.`);
  try { git('pull', '--rebase', '--autostash', 'origin', 'main'); } catch (e) { log('pull', e.message); }

  const before = git('rev-parse', 'HEAD');
  let { ok, report, off: nowOff, later } = runClaude(task);
  if (later) {
    if (dirty()) { try { git('stash', 'push', '-m', `atelier-${task.id}`); } catch (e) { log('stash', e.message); } }
    await kvSet('dev:limit_until', Date.now() + 45 * 60_000);
    await updateTask(task.id, { status: 'todo', started_at: undefined, limit_told: true });
    if (task.now && task.source === 'kouider' && !task.limit_told) telegram(`🛠️ « ${task.text.slice(0, 80)} » : j'ai atteint la limite de mon atelier de code pour l'instant. Je garde ta demande et je m'y remets tout seul dès qu'elle est levée.`);
    log('limite atteinte → nouvel essai dans 45 min');
    return;
  }
  if (nowOff) {   // la demande n'est PAS perdue : elle retourne dans la file et attend le retour d'un abonnement
    await updateTask(task.id, { status: 'todo', started_at: undefined, now: false });
    await kvSet('dev:atelier_off', { since: new Date().toISOString(), probed_at: new Date().toISOString(), reason: report });
    const waiting = (await kvGet('dev:queue', [])).filter(t => t.status === 'todo').length;
    telegram(`🛠️ Mon atelier de code est en pause : ${report}\nJe continue à tout faire comme d'habitude (messages, appels, coach, FIK) — je ne peux juste plus me modifier moi-même.\n${waiting} demande${waiting > 1 ? 's' : ''} gardée${waiting > 1 ? 's' : ''} dans ma liste (« qu'est-ce que tu dois coder ? »). Le jour où tu reprends un abonnement Claude Code, je m'y remets tout seul.`);
    log('atelier mis en pause :', report);
    return;
  }
  if (dirty()) {   // travail laissé à moitié : rangé, jamais perdu, et l'arbre redevient libre
    try { git('stash', 'push', '-m', `atelier-${task.id}`); } catch (e) { log('stash', e.message); }
  }
  // Commits du chantier (les siens seulement : poussés entre avant et après) → permet « annule ce que tu as codé »
  let after = before;
  try { git('fetch', '-q', 'origin', 'main'); after = git('rev-parse', 'origin/main'); } catch (e) { log('fetch', e.message); }
  const shas = after !== before && task.kind !== 'undo' ? { from_sha: before, to_sha: after } : {};
  // Filet de sécurité : le serveur de secours doit répondre après le chantier, sinon annulation automatique
  if (task.kind !== 'undo' && shas.from_sha && !(await healthy())) {
    ok = false;
    report += '\n⚠️ Après ce chantier le serveur ne répondait plus : je l\'annule tout seul et je remets la version d\'avant.';
    const q2 = await kvGet('dev:queue', []);
    q2.push({ id: Math.random().toString(36).slice(2, 7), text: `ANNULER le chantier n° ${task.id} (serveur KO après mise en ligne)`, source: 'auto', now: true, status: 'todo', at: new Date().toISOString(), kind: 'undo', ...shas });
    await kvSet('dev:queue', q2);
  }
  // Garde-fou anti-fuite (veille 07/11, repo PUBLIC) : les commits du chantier ne doivent contenir aucun secret ni nom privé
  if (shas.from_sha) {
    const g = spawnSync('node', [`${REPO}/scripts/git-hooks/secret-guard.mjs`, '--range', `${shas.from_sha}..${shas.to_sha}`], { cwd: REPO, encoding: 'utf8' });
    if (g.status === 1) {
      ok = false;
      const found = (g.stdout ?? '').split('\n').filter(l => l.startsWith('  • ')).slice(0, 8).join('\n');
      report += `\n🛑 FUITE POSSIBLE dans le code mis en ligne (repo public) :\n${found}\n→ change la clé concernée (elle est visible sur GitHub) ; je ne l'ai pas recopiée ici.`;
      log('secret-guard', found);
    }
  }
  await updateTask(task.id, { status: ok ? 'done' : 'failed', done_at: new Date().toISOString(), summary: report.slice(0, 600), ...shas });
  const line = `${ok ? '✅' : '❌'} ${task.kind === 'undo' ? '↩️ Annulation' : task.source === 'veille' ? '🔭 Veille' : task.source === 'auto' ? '🐞 Bug repéré seul' : '👤 Ta demande'} : ${task.text.slice(0, 120)}\n${report}${shas.from_sha ? `\n(n° ${task.id} — « annule le chantier ${task.id} » pour revenir en arrière)` : ''}`;
  if (!night || (task.now && task.source === 'kouider')) telegram(`🛠️ ${line}`);   // la nuit, rien ne le réveille : rapport à 5h
  else await kvSet('dev:report_pending', [...await kvGet('dev:report_pending', []), line]);
  log('fin', task.id, ok ? 'OK' : 'ÉCHEC');
}

if (existsSync(LOCK)) {
  const pid = Number(readFileSync(LOCK, 'utf8'));
  try { process.kill(pid, 0); log('déjà en cours', pid); process.exit(0); } catch { /* verrou orphelin */ }
}
writeFileSync(LOCK, String(process.pid));
try { await main(); } catch (e) { log('erreur', e); } finally { try { unlinkSync(LOCK); } catch { /* */ } }
