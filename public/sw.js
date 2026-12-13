
const CACHE_NAME = 'flow-finance-cache-v4';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
  '/icon-192x192.png'
];
// Teto simples de entradas: assets com hash de deploys antigos não acumulam pra sempre.
const MAX_CACHE_ENTRIES = 120;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

const trimCache = async (cache) => {
  const keys = await cache.keys();
  if (keys.length <= MAX_CACHE_ENTRIES) return;
  // Remove as entradas mais antigas (ordem de inserção), preservando as do precache.
  const removable = keys.filter((req) => !ASSETS_TO_CACHE.includes(new URL(req.url).pathname));
  const excess = keys.length - MAX_CACHE_ENTRIES;
  await Promise.all(removable.slice(0, excess).map((req) => cache.delete(req)));
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Cross-origin (API Supabase, avatares, BrasilAPI, Google Fonts): network-only,
  // nunca cachear — dado de API não pode vir de cache nem ocupar o storage.
  if (url.origin !== self.location.origin) return;

  // Navegação/HTML: network-first com fallback pro shell em cache (offline).
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          const clonedResponse = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clonedResponse));
          return networkResponse;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/index.html')))
    );
    return;
  }

  // Assets same-origin (JS/CSS com hash em /assets/*, imagens, ícones, manifest):
  // cache-first — são imutáveis por URL; miss vai pra rede e popula o cache.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((networkResponse) => {
        if (networkResponse.ok) {
          const clonedResponse = networkResponse.clone();
          caches.open(CACHE_NAME).then(async (cache) => {
            await cache.put(request, clonedResponse);
            await trimCache(cache);
          });
        }
        return networkResponse;
      });
    })
  );
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-transactions') {
    console.log('Sincronização em segundo plano iniciada para transações.');
    // Logic to sync transactions would go here
    event.waitUntil(Promise.resolve());
  }
});

self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};

  const title = data.title || 'Flow Finance';
  const options = {
    body: data.body || 'Você tem uma nova notificação.',
    // Fix: Use the official branded favicon to look professional
    icon: '/icon-192x192.png',
    badge: '/notification-icon.png',
    vibrate: [100, 50, 100],
    tag: data.tag,
    data: {
      url: data.url || '/'
    }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // Focus existing window if open
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          return client.focus();
        }
      }
      // Open new window if none open
      if (clients.openWindow) {
        return clients.openWindow('/');
      }
    })
  );
});