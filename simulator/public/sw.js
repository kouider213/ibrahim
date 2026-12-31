const CACHE = 'dzaryx-v482';
// 15/12 : photos des exercices gardées d'une version à l'autre (la salle est en sous-sol, souvent sans réseau)
const PHOTOS = 'forme-photos-1', PHOTOS_MAX = 500;
const isExPhoto = u => u.hostname === 'raw.githubusercontent.com' && u.pathname.includes('/free-exercise-db/');
// 30/12 : voix et sons du jeu « Mon monde » gardés d'une version à l'autre (il se joue sans réseau, en voiture)
const MONDE = 'monde-1';
const APP_URL = 'https://kouider213.github.io/ibrahim/';
const STATIC = [
  '/ibrahim/',
  '/ibrahim/index.html',
  '/ibrahim/manifest.json',
  '/ibrahim/icons/icon-192.png',
  '/ibrahim/icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(STATIC)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE && k !== PHOTOS && k !== MONDE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // Skip non-GET, chrome-extension, socket.io, API calls
  if (e.request.method !== 'GET') return;
  if (url.pathname.startsWith('/socket.io')) return;
  if (url.pathname.startsWith('/api/')) return;
  if (!url.protocol.startsWith('http')) return;

  if (isExPhoto(url)) {
    e.respondWith(caches.open(PHOTOS).then(async c => {
      const hit = await c.match(url.href);
      if (hit) return hit;
      const res = await fetch(url.href, { mode: 'cors' });
      if (res.ok) { const copy = res.clone(); e.waitUntil(c.put(url.href, copy).then(() => c.keys()).then(k => Promise.all(k.slice(0, Math.max(0, k.length - PHOTOS_MAX)).map(x => c.delete(x)))).catch(() => {})); }
      return res;
    }));
    return;
  }

  // Network-first for HTML (fresh app shell)
  if (e.request.mode === 'navigate') {
    // 13/11 : la page (FORME comprise) est gardée à chaque ouverture → elle s'ouvre aussi sans réseau (sous-sol de la salle)
    const shell = url.pathname.startsWith('/ibrahim/monde') ? '/ibrahim/monde/index.html' : url.pathname.startsWith('/ibrahim/forme') ? '/ibrahim/forme/index.html' : '/ibrahim/index.html';
    e.respondWith(
      fetch(e.request).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(shell, copy)).catch(() => {}); }
        return res;
      }).catch(() => caches.match(shell).then(r => r ?? caches.match(e.request)).then(r => r ?? fetch(e.request)))
    );
    return;
  }

  // Jeu : son + police, réponse du cache sinon réseau
  if (url.origin === self.location.origin && /^\/ibrahim\/monde\/[vsf]\//.test(url.pathname)) {
    e.respondWith(caches.open(MONDE).then(async c => {
      const hit = await c.match(url.pathname);
      if (hit) return hit;
      const res = await fetch(url.pathname);
      if (res.status === 200) await c.put(url.pathname, res.clone()).catch(() => {});
      return res;
    }));
    return;
  }

  // Cache-first for static assets
  if (url.origin === self.location.origin) {
    e.respondWith(
      caches.match(e.request).then(cached => {
        if (cached) return cached;
        return fetch(e.request).then(res => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then(c => c.put(e.request, clone));
          }
          return res;
        });
      })
    );
  }
});

// ── Push notifications ────────────────────────────────────────────────────────

self.addEventListener('push', e => {
  let title = '🔔 Dzaryx';
  let body  = 'Nouveau message';
  let data  = {};

  try {
    const payload = e.data ? e.data.json() : {};
    title = payload.title ?? title;
    body  = payload.body  ?? payload.text ?? body;
    data  = payload.data  ?? payload;
  } catch { /* ignore parse error */ }

  // Appel de Dzaryx : la notif reste affichée et remplace l'appel précédent
  const isCall = data && (data.type === 'call' || data.type === 'invite');
  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon:   data && data.url && String(data.url).includes('/forme/') ? '/ibrahim/icons/forme-192.png' : '/ibrahim/icons/icon-192.png',
      badge:  '/ibrahim/icons/icon-192.png',
      data,
      tag:    isCall ? (data.type === 'invite' ? 'jeux-invite' : 'dzaryx-call') : undefined,
      renotify: isCall || undefined,
      vibrate: isCall ? [600, 300, 600, 300, 600] : [200, 100, 200],
      requireInteraction: !!isCall,
    })
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const deepLink = e.notification.data?.deepLink ?? e.notification.data?.text;
  // Notif de l'appli FORME : elle porte sa propre adresse
  const url = e.notification.data?.url ?? (APP_URL + (deepLink ? `?deeplink=${encodeURIComponent(deepLink)}` : ''));
  if (e.notification.data?.url) { e.waitUntil(self.clients.openWindow(url)); return; }

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if (client.url.startsWith(APP_URL)) {
          client.focus();
          client.postMessage({ type: 'NOTIF_CLICK', deepLink });
          return;
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
