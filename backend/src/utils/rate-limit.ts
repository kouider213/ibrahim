/**
 * Limite de demandes par minute (sortie d'index.ts le 19/12/2026).
 * 18/12 au soir : Telegram, PC cloud et app passent par la même adresse, donc par la même limite → le serveur a refusé 78 demandes
 * de Dzaryx Telegram (« y a-t-il un appel à passer ? »). Un appareil CONNECTÉ a maintenant sa propre limite, plus large ;
 * un inconnu garde l'ancienne, et elle ne peut plus bloquer Kouider.
 */
import type { Request, Response, NextFunction } from 'express';
import { extractBearerToken, identifyMobileActor } from '../auth/tokens.js';

export function makeRateLimiter(max: number, windowMs: number, who: (req: Request) => string | null = req => { const t = extractBearerToken(req); return t ? identifyMobileActor(t)?.id ?? null : null; }, factor = 5) {
  const hits = new Map<string, { count: number; reset: number }>();
  let sweep = 0;
  return function rateLimiter(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now(), ip = String(req.headers['x-forwarded-for'] ?? req.ip ?? 'unknown').split(',')[0]!.trim(), actor = who(req);
    if (now > sweep) { for (const [k, e] of hits) if (now > e.reset) hits.delete(k); sweep = now + windowMs; }   // mémoire : les vieilles adresses partent
    const key = actor ? `${actor}|${ip}` : ip;
    let e = hits.get(key);
    if (!e || now > e.reset) { e = { count: 0, reset: now + windowMs }; hits.set(key, e); }
    if (++e.count > (actor ? max * factor : max)) {
      res.setHeader('Retry-After', String(Math.ceil((e.reset - now) / 1000)));
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    next();
  };
}
