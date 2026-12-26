/** « 11 → 22 janv. 2027 » (26/12 : les cartes affichaient 2027-01-11 → 2027-01-22). */
export function periodFr(a: string, b: string): string {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', ...o });
  if (![a, b].every(d => /^\d{4}-\d\d-\d\d/.test(d))) return [a, b].filter(Boolean).join(' → ');
  const end = f(b, { day: 'numeric', month: 'short', year: 'numeric' });
  return a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8, 10))} → ${end}` : `${f(a, a.slice(0, 4) === b.slice(0, 4) ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })} → ${end}`;
}
