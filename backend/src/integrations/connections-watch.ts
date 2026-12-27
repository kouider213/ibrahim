import { kvGet, kvSet } from './app-store.js';
import { localNow } from './morning-routine.js';
import { emitProactive } from '../notifications/mobile-push.js';

// SURVEILLANCE DES CONNEXIONS (Kouider 25/10 : WhatsApp déconnecté depuis la veille et « il m'a même pas prévenu »).
// Toutes les 15 min : WhatsApp Business (PC cloud), PC cloud, service Telegram, Gmail, Agenda Google.
// Coupure → message TOUT DE SUITE (Telegram + app, sans passer par le tri anti-bruit), puis rappel toutes les 2 h
// (8h-22h) tant que ce n'est pas réparé, et « ✅ c'est revenu » à la fin. Lecture seule : rien n'est envoyé ailleurs.

interface ConnState { down?: number; fails: number; lastAlert?: number; alerts: number }
const KEY = 'conn:watch';
const REMIND_MS = 2 * 3600_000;

type Check = { id: string; label: string; every?: number; need?: number; how: string; title?: string; remind?: number; test: () => Promise<{ ok: boolean; info?: string }> };

const CHECKS: Check[] = [
  {
    id: 'whatsapp', label: 'Ton WhatsApp Business', need: 1,
    how: 'Réponds « connecte mon WhatsApp » : je t\'envoie un code à taper dans WhatsApp Business → Paramètres → Appareils connectés → Connecter un appareil → « avec un numéro de téléphone ». Sans ça je ne vois plus tes messages clients.',
    test: async () => {
      const { isCloudPcOnline, cloudEmit } = await import('../actions/handlers/cloudpc-relay.js');
      if (isCloudPcOnline()) {
        const s = await cloudEmit<{ ok: boolean; logged_in?: boolean; number?: string | null }>('cloud:wa', { action: 'status' }, 30_000).catch(() => null);
        if (s?.ok) { await (await import('./wa-number.js')).noteWaState(!!s.logged_in, s.number); return { ok: !!s.logged_in }; }
      }
      return { ok: (await kvGet('wa:web:logged_in')) !== '0' };
    },
  },
  {
    // 26/12 : numéro changé dans MA SOCIÉTÉ mais pas sur le PC cloud (ou l'inverse) → les clients écrivent dans le vide
    id: 'wa-numero', label: 'Le bon numéro WhatsApp', need: 2, remind: 24 * 3600_000,
    title: 'Le WhatsApp que je lis n\'est pas le numéro que tes clients voient.',
    how: 'Ouvre MA SOCIÉTÉ → WhatsApp dans l\'app et suis les 3 étapes (ou dis « connecte mon nouveau numéro »). Sans ça je ne vois pas les messages envoyés au numéro affiché.',
    test: async () => ({ ok: (await (await import('./wa-number.js')).waLink()).same !== false }),
  },
  {
    id: 'cloudpc', label: 'Le PC cloud (WhatsApp, navigateur)', need: 2,
    how: 'Mon réparateur automatique le relance tout seul (toutes les 10 min). Si ça dure plus d\'1 h : va dans l\'espace client de ton hébergeur du serveur (VPS) et clique « Redémarrer » — tout se rallume tout seul en 2 min, rien n\'est perdu.',
    test: async () => ({ ok: (await import('../actions/handlers/cloudpc-relay.js')).isCloudPcOnline() }),
  },
  {
    id: 'telegram', label: 'Le service Telegram de Dzaryx (messages et appels)', need: 1,
    how: 'Je ne peux plus t\'écrire ni t\'appeler sur Telegram (l\'app marche toujours). Mon réparateur automatique le relance tout seul (toutes les 10 min). Si ça dure plus d\'1 h : va dans l\'espace client de ton hébergeur du serveur (VPS) et clique « Redémarrer » — tout se rallume tout seul en 2 min, rien n\'est perdu.',
    test: async () => {
      const beat = await kvGet('tgcall:heartbeat');
      return { ok: !!beat && Date.now() - Date.parse(beat) < 12 * 60_000 };
    },
  },
  {
    id: 'telegram-host', label: 'Le vrai cerveau de Dzaryx sur Telegram', need: 2,
    how: 'Telegram parle au serveur de secours : je réponds, mais avec une ancienne version. Tu n\'as rien à régler toi-même : demande à Claude Code de « remettre Telegram sur Railway ».',
    test: async () => ({ ok: (await kvGet('tgcall:host')) !== 'secours' }),
  },
  {
    id: 'gmail', label: 'Tes mails (Gmail / contact@)', every: 2 * 3600_000, need: 1,
    how: 'Dis « reconnecte mes mails » ou ouvre le lien d\'autorisation Google que je t\'envoie.',
    test: async () => {
      const { executeTool, isToolFailureResult } = await import('./tool-executor.js');
      const out = await executeTool('list_emails', { max_results: 1 }, 'conn-watch');
      return { ok: !(isToolFailureResult(out, 'list_emails') || /^❌|Il faut d'abord autoriser|reconnect|invalid_grant/i.test(out)), info: out.slice(0, 120) };
    },
  },
  {
    id: 'agenda', label: 'Ton Agenda Google', every: 2 * 3600_000, need: 1,
    how: 'Dis « reconnecte mon agenda » : sans lui, tes séances, rappels et RDV ne s\'écrivent plus.',
    test: async () => {
      const { executeTool, isToolFailureResult } = await import('./tool-executor.js');
      const out = await executeTool('list_calendar_events', {}, 'conn-watch');
      return { ok: !(isToolFailureResult(out, 'list_calendar_events') || /^❌|Il faut d'abord autoriser|reconnect|invalid_grant/i.test(out)), info: out.slice(0, 120) };
    },
  },
];

async function tell(text: string): Promise<void> {
  // Passe devant le tri anti-bruit (digest) : une coupure n'attend jamais le point de 12h30
  emitProactive(text, 'alert', undefined, 'kouider', undefined, true);
  const { queueTelegramMessage } = await import('../notifications/tg-outbox.js');
  await queueTelegramMessage(text, undefined, 'kouider', undefined, true).catch(() => {});
  // 25/11 : le VPS est tombé de 2h10 à 12h56 — les alertes partaient par Telegram… qui passe PAR le VPS : rien n'est arrivé.
  // Service Telegram muet → l'alerte passe aussi par le bot des notifs FIK (hébergé avec le site, indépendant du VPS).
  const beat = await kvGet('tgcall:heartbeat').catch(() => null);
  if (!beat || Date.now() - Date.parse(beat) > 12 * 60_000) {
    const { createDecision } = await import('./conscience.js');
    await createDecision(`${text}\n\n(Message envoyé par le bot des notifs FIK, car Telegram Dzaryx est coupé. En attendant, écris-moi ICI : je te réponds par ce bot, texte seulement.)`, [{ label: '👍 Vu', say: 'je redémarre le serveur dans l\'espace client si ça dure' }]).catch(() => {});
  }
}

const since = (ts: number) => { const h = (Date.now() - ts) / 3600_000; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} jours`; };

export async function jobConnectionsWatch(): Promise<string> {
  const state = JSON.parse((await kvGet(KEY)) ?? '{}') as Record<string, ConnState & { checkedAt?: number }>;
  const { hhmm } = localNow();
  const daytime = hhmm >= '08:00' && hhmm < '22:00';
  const out: string[] = [];
  for (const c of CHECKS) {
    const s = state[c.id] ?? { fails: 0, alerts: 0 };
    if (c.every && s.checkedAt && Date.now() - s.checkedAt < c.every && !s.down) continue;   // contrôles lourds : toutes les 2 h si tout va bien
    s.checkedAt = Date.now();
    const r = await Promise.race([c.test(), new Promise<{ ok: boolean }>(res => setTimeout(() => res({ ok: true }), 60_000))]).catch(() => ({ ok: true }));
    if (r.ok) {
      if (s.down && s.alerts > 0) await tell(c.title ? `✅ ${c.label} : c'est réglé.` : `✅ ${c.label} : c'est reconnecté (coupé pendant ${since(s.down)}).`);
      state[c.id] = { fails: 0, alerts: 0, checkedAt: s.checkedAt };
      continue;
    }
    s.fails++;
    s.down ??= Date.now();
    out.push(c.id);
    const first = s.alerts === 0 && s.fails >= (c.need ?? 1);
    const remind = s.alerts > 0 && daytime && Date.now() - (s.lastAlert ?? 0) >= (c.remind ?? REMIND_MS);
    if (first || remind) {
      // Il se répare seul quand c'est possible (code WhatsApp, lien Google, relance côté VPS) — Kouider 27/10
      const fix = first ? await import('./guardian-ops.js').then(m => m.tryAutoRepair(c.id)).catch(() => '') : '';
      await tell(first
        ? `⚠️ ${c.title ?? `${c.label} est déconnecté.`}\n${fix || c.how}`
        : `🔔 Rappel (depuis ${since(s.down)}) : ${c.title ?? `${c.label} est toujours déconnecté.`}\n${c.how}`);
      s.alerts++; s.lastAlert = Date.now();
    }
    state[c.id] = s;
  }
  await kvSet(KEY, JSON.stringify(state));
  return out.length ? `coupé : ${out.join(', ')}` : 'tout est connecté';
}

/** Pour le dossier de Dzaryx : ce qui est coupé en ce moment (il le dit quand Kouider parle d'un sujet lié). */
export async function connectionsText(): Promise<string> {
  const state = JSON.parse((await kvGet(KEY)) ?? '{}') as Record<string, ConnState>;
  const down = CHECKS.filter(c => state[c.id]?.down && (state[c.id]?.fails ?? 0) >= (c.need ?? 1));
  return down.length ? `CONNEXIONS COUPÉES EN CE MOMENT (rappelle-le-lui s'il parle de ça, et propose de réparer) : ${down.map(c => `${c.label} depuis ${since(state[c.id]!.down!)} — ${c.how}`).join(' | ')}` : '';
}

/** 27/12 : « connecte Gmail / WhatsApp / l'agenda » → testé tout de suite, réponse claire (avant : « donne-moi ton identifiant »). */
export async function connectionSay(name: 'WhatsApp' | 'Gmail' | 'Agenda' | 'Telegram'): Promise<string> {
  const id = { WhatsApp: 'whatsapp', Gmail: 'gmail', Agenda: 'agenda', Telegram: 'telegram' }[name];
  const c = CHECKS.find(x => x.id === id)!;
  const r = await c.test().catch(() => null);
  return !r ? `Je n'arrive pas à vérifier ${name} là tout de suite. Redemande-moi dans deux minutes.` : r.ok ? `✅ ${name} est déjà connecté et il marche, tu n'as rien à faire.` : `⚠️ ${name} est déconnecté. ${c.how}`;
}
