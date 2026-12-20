// 17/12 : base Supabase injoignable pendant 3 h → chaque lecture réessayait 7 s, une réponse à Kouider prenait plus de 3 min.
// Après 3 échecs réseau de suite, on répond « erreur » tout de suite pendant 15 s, puis UNE requête d'essai.
const FAILS = 3, OPEN_MS = 15_000;
let fails = 0, openUntil = 0;
// 18/12 : au début et à la fin d'une panne, l'adresse répond encore mais par une page d'erreur (521 le 17/12 à 11h04) : c'est une panne aussi.
const DOWN = (s: number) => s === 502 || s === 503 || (s >= 520 && s <= 530);
function failed(): void {
  if (++fails >= FAILS) {
    if (fails === FAILS) console.error('[db] 🚨 base injoignable → réponses immédiates en erreur');
    openUntil = Date.now() + OPEN_MS;
  }
}

export const dbReachable = (): boolean => fails < FAILS;

/** 20/12 : un emoji coupé en deux (texte raccourci) → « Empty or invalid json », et tout l'enregistrement était perdu (son message de 18h17).
 *  Dans un corps JSON, une moitié d'emoji est toujours écrite \\udXXX (une paire entière reste en clair) ; un \\\\ud… dans un JSON imbriqué est valide, on n'y touche pas. */
export const cleanBody = (b: string): string => !/\\u(?:d[89a-f]|0000)/i.test(b) ? b : b.replace(/(?<!\\)((?:\\\\)*)\\u(?:d[89a-f][0-9a-f]{2}|0000)/gi, '$1');

export function makeBreakerFetch(base: typeof fetch = (...a) => fetch(...a)): typeof fetch {
  return async (input, init) => {
    if (typeof init?.body === 'string') init = { ...init, body: cleanBody(init.body) };
    if (fails >= FAILS) {
      // statut 500 : supabase-js ne réessaie pas et renvoie { error }, comme pour une vraie panne
      if (Date.now() < openUntil) return new Response(JSON.stringify({ message: 'TypeError: fetch failed (base injoignable)', code: 'DB_DOWN' }), { status: 500, headers: { 'content-type': 'application/json' } });
      openUntil = Date.now() + OPEN_MS;   // celle-ci sert d'essai, les autres attendent
    }
    try {
      const r = await base(input, init);
      if (DOWN(r.status)) { failed(); return r; }
      if (fails >= FAILS) console.log('[db] ✅ base de nouveau joignable');
      fails = 0;
      return r;
    } catch (err) {
      if (!init?.signal?.aborted) failed();
      throw err;
    }
  };
}
