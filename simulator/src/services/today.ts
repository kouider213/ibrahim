/** Le jour à Bruxelles (AAAA-MM-JJ). `toISOString()` donne le jour de Londres : entre minuit et 1 h (2 h l'été), c'était encore hier. */
export const ymdBxl = (t: number | Date = Date.now()): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(t);
