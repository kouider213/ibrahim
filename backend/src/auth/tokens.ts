import { createHmac, timingSafeEqual } from 'crypto';
import { env } from '../config/env.js';
import { assocName } from './associate.js';
import type { Request } from 'express';
import { deviceActor, legacyMobileAllowed } from './device-auth.js';

export type TokenType = 'mobile' | 'pc-agent' | 'webhook';

const TOKEN_MAP: Record<TokenType, string> = {
  'mobile':    env.MOBILE_ACCESS_TOKEN,
  'pc-agent':  env.PC_AGENT_TOKEN,
  'webhook':   env.WEBHOOK_SECRET,
};

function safeEqual(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a.padEnd(64));
    const bb = Buffer.from(b.padEnd(64));
    return ba.length === bb.length && timingSafeEqual(ba, bb);
  } catch { return false; }
}

export function validateToken(token: string, type: TokenType): boolean {
  if (type === 'mobile') return identifyMobileActor(token) !== null;
  const expected = TOKEN_MAP[type];
  if (!expected) return false;
  return safeEqual(token, expected);
}

export interface MobileActor {
  id:          string;  // 'kouider' | 'houari' | 'karim'
  displayName: string;
  ownerKey:    string;  // for data filtering
  role:        'owner' | 'admin';
}

// Identify which mobile user based on their token
const KOUIDER = (): MobileActor => ({ id: 'kouider', displayName: env.OWNER_NAME, ownerKey: 'kouider', role: 'owner' });
const HOUARI  = (): MobileActor => ({ id: 'houari', displayName: env.PARTNER_NAME, ownerKey: 'houari', role: 'admin' });
// 29/11 : Karim, associé FIK — accès limité (auth/associate.ts)
const KARIM   = (): MobileActor => ({ id: 'karim', displayName: assocName(), ownerKey: 'karim', role: 'admin' });

// Identify which mobile user based on their token : jeton d'appareil (connexion par mot de passe, device-auth.ts),
// puis anciens codes statiques tant qu'ils ne sont pas coupés (app_kv auth:legacy = off).
export function identifyMobileActor(token: string): MobileActor | null {
  if (!token) return null;
  const dev = deviceActor(token);
  // Correspondance explicite : un acteur inconnu n'est JAMAIS pris pour Kouider
  if (dev === 'kouider') return KOUIDER();
  if (dev === 'houari') return HOUARI();
  if (dev === 'karim') return KARIM();
  if (dev) return null;
  if (!legacyMobileAllowed()) return null;
  if (env.MOBILE_ACCESS_TOKEN && safeEqual(token, env.MOBILE_ACCESS_TOKEN)) return KOUIDER();
  if (env.MOBILE_TOKEN_HOUARI && safeEqual(token, env.MOBILE_TOKEN_HOUARI)) return HOUARI();
  return null;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization?.trim();
  // Raccourcis iPhone (27/10) : clé collée avec un crochet, des guillemets, un espace ou un retour à la ligne en trop
  const m = header ? /^\[?\s*bearer\s+(.+)$/i.exec(header) : null;
  if (!m) return null;
  return m[1]!.trim().replace(/^[\[\s"'«“]+|[\]\s"'»”]+$/g, '') || null;
}

export function signHmac(payload: string): string {
  return createHmac('sha256', env.WEBHOOK_SECRET).update(payload).digest('hex');
}

export function verifyHmac(payload: string, signature: string): boolean {
  const expected = signHmac(payload);
  try {
    return timingSafeEqual(
      Buffer.from(expected, 'hex'),
      Buffer.from(signature, 'hex'),
    );
  } catch {
    return false;
  }
}
