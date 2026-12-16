// Score de récupération (16/12) : plus de saut énorme en un jour, jamais « pousse » sans la nuit.
import assert from 'node:assert/strict';
import { scoreDay, effectiveToday, type HDay } from '../integrations/workout-live.js';
const day = (n: number, x: Partial<HDay> = {}): HDay => ({ date: new Date(Date.UTC(2026, 10, 1 + n, 12)).toISOString().slice(0, 10), hrv: 32 + (n % 4) * 3, rhr: 75 + (n % 3), active_kcal: 650 + (n % 5) * 30, sleep_h: 6.8, ...x });
const base = Array.from({ length: 20 }, (_, n) => day(n));
const score = (x: Partial<HDay>, tail: HDay[] = []) => { const a = [...base, ...tail, day(20 + tail.length, x)]; return scoreDay(a, a.length - 1)!; };
let ok = 0; const t = (n: string, f: () => void) => { f(); ok++; console.log('✓', n); };
t('journée normale ≈ milieu', () => { const s = score({}).score; assert.ok(s >= 50 && s <= 72, String(s)); });
t('sans la nuit : partiel et ≤ 75', () => { const r = score({ sleep_h: undefined, hrv: 90, rhr: 60 }); assert.ok(r.partial && r.score <= 75, String(r.score)); });
t('une VFC bizarre seule ne fait pas 100', () => assert.ok(score({ hrv: 93 }).score < 90));
t('bonne nuit + bon cœur = feu vert', () => assert.ok(score({ sleep_h: 8, hrv: 45, rhr: 71 }).score >= 67));
t('nuit de 4 h = bas', () => assert.ok(score({ sleep_h: 4 }).score < 45));
t('cœur haut + VFC basse + nuit courte = très bas', () => assert.ok(score({ sleep_h: 5, hrv: 20, rhr: 85 }).score < 34));
t('aucune donnée = null', () => assert.equal(scoreDay([{ date: '2026-12-01', steps: 10 }], 0), null));
t('peu d\'historique : pas de plantage', () => assert.ok(scoreDay([day(0), day(1)], 1)!.score > 0));
t('montre pas encore envoyée ce matin : la nuit d\'hier n\'est pas celle d\'aujourd\'hui', () => {
  const y = new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
  const e = effectiveToday([{ date: y, hrv: 35, rhr: 75, sleep_h: 8 }])!;
  assert.ok(e.day.sleep_h === undefined && e.day.date > y && e.from === y && e.arr.length === 2);
});
console.log(`${ok} OK`);
