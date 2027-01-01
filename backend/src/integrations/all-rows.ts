// 01/01/2027 — la base ne rend JAMAIS plus de 1 000 lignes par lecture, même avec .limit(5000). Le 26/12 (1 191 pages vues) la fin de la journée
// disparaissait du bilan, et « visites des 30 derniers jours » était calculé sur 1 000 lignes au lieu de 4 763.
// `page(from, to)` doit être TRIÉE (order) sinon des lignes sont lues deux fois ou jamais.
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, max = 30_000): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let i = 0; i < max; i += 1000) {
    const { data, error } = await page(i, i + 999);
    if (error) return { data: out, error };
    const l = (data ?? []) as T[];
    out.push(...l);
    if (l.length < 1000) break;
  }
  return { data: out, error: null };
}
