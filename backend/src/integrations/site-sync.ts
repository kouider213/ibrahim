// 28/12 (Kouider : « quand je rajoute une voiture, ça se modifie vraiment ») : TOUTE écriture qui change une page publique prévient
// le site, quel que soit le chemin (app, Telegram, partenaires, simulateur, photos…). Un seul endroit : le client Supabase.
// Avant, chaque outil devait y penser, et aucun ne le faisait pour les voitures à louer. Même table côté site : lib/siteRefresh.js.
export type SiteKind = 'car' | 'sale' | 'property' | 'pack' | 'review' | 'blog' | 'settings';
const KIND_OF: Record<string, SiteKind> = {
  cars: 'car', car_photos: 'car', vehicles_for_sale: 'sale', vehicle_sale_photos: 'sale', properties: 'property', property_photos: 'property',
  packs: 'pack', pack_photos: 'pack', reviews: 'review', blog_posts: 'blog', site_settings: 'settings',
  legal_pages: 'settings', site_faq: 'settings', site_conditions: 'settings',   // 29/12 : une question ou une condition ajoutée depuis Telegram se voit tout de suite
};
/** Colonnes d'une voiture visibles sur le site : un kilométrage ou une assurance ne refait pas les pages. */
const CAR_PUBLIC = ['name', 'resale_price', 'currency', 'image_url', 'category', 'seats', 'fuel', 'transmission', 'available', 'description', 'featured'];

export function kindOfWrite(url: string, method?: string, body?: unknown): SiteKind | null {
  if (!method || /^(GET|HEAD|OPTIONS)$/i.test(method)) return null;
  const table = /\/rest\/v1\/([a-z_]+)(?:\?|$)/.exec(url)?.[1] ?? '', kind = Object.hasOwn(KIND_OF, table) ? KIND_OF[table]! : null;
  if (table === 'cars' && /^PATCH$/i.test(method) && typeof body === 'string') {
    try { const keys = Object.keys(JSON.parse(body) as object); if (!keys.some(k => CAR_PUBLIC.includes(k))) return null; } catch { /* illisible : on prévient */ }
  }
  return kind;
}
export function makeSiteSyncFetch(base: typeof fetch, notify: (k: SiteKind) => void = k => { void import('./listings.js').then(m => m.refreshSoon(k)).catch(() => {}); }): typeof fetch {
  return async (input, init) => {
    const r = await base(input, init);
    if (r.ok) { const k = kindOfWrite(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, init?.method, init?.body); if (k) notify(k); }
    return r;
  };
}

/** Regarde la vraie page des voitures. La phrase dit ce qui a été VU, pas ce qui est espéré. */
export async function carSiteLine(id: string, want: 'visible' | 'cachee' = 'visible'): Promise<string> {
  const { refreshSite } = await import('./listings.js');
  await refreshSite('car');
  for (let i = 0; i < 2; i++) {
    try {
      const h = await (await fetch('https://fikconciergerie.com/cars?moi=1', { signal: AbortSignal.timeout(8_000) })).text();
      const d = JSON.parse(/__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(h)?.[1] ?? '{}') as { props?: { pageProps?: { cars?: Array<{ id: string; name: string; available: boolean | null }> } } };
      const cars = (d.props?.pageProps?.cars ?? []).filter(c => c.available !== false), there = cars.some(c => c.id === id);
      if (cars.length && there === (want === 'visible')) return want === 'visible' ? `🌐 Vérifié sur le site : elle y est. ${cars.length} voitures affichées.` : `🌐 Vérifié sur le site : elle n'y est plus. ${cars.length} voitures affichées.`;
    } catch { /* on réessaie */ }
    if (!i) await new Promise(r => setTimeout(r, 2500));
  }
  return '⏳ Enregistré, mais je ne le vois pas encore sur le site. Il se met à jour tout seul en moins d\'une minute.';
}
