const CACHE = 'rellano-v35';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './src/core/i18n.js?v=3',
  './src/core/app.js?v=3',
  './src/auth/authentication.js?v=3',
  './src/social/feed.js?v=2',
  './src/monetization/amazon-shopping.js?v=1',
  './src/monetization/nexo-services.js?v=1',
  './src/monetization/carousel.js?v=1',
  './src/messaging/chat-ui.js?v=4',
  './src/monetization/shared-storage.js?v=1',
  './src/social/community-state.js?v=2',
  './src/social/social.js?v=7',
  './src/messaging/direct-messages.js?v=5',
  './src/messaging/attachments.js?v=4',
  './src/community/board.js?v=1',
  './src/community/residence.js?v=2',
  './src/monetization/business-ads.js?v=1',
  './legal/privacidad.html',
  './legal/seguridad-datos.html',
  './legal/clasificacion-contenido.html',
  './legal/informacion-anuncios.html',
  './legal/legal.css',
  './img/icons/icon-192.png',
  './img/icons/icon-512.png',
  './img/icons/icon-maskable-512.png',
  './img/icons/logo.svg',
  './img/icons/logo-maskable.svg',
  './img/organizador-fregadero.avif'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.all(APP_SHELL.map(url => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Los datos y la autenticaci�n de Supabase y Stripe nunca se guardan en cach�.
  if (/supabase\.(co|in)$/.test(url.hostname) || url.hostname.endsWith('stripe.com')) return;

  if (request.mode === 'navigate') {
    const appPath = new URL('./', self.location.href).pathname;
    const isAppShell = url.origin === self.location.origin
      && (url.pathname === appPath || url.pathname === appPath + 'index.html');
    const cacheKey = isAppShell ? './index.html' : request;
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok && url.origin === self.location.origin) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(cacheKey, copy));
          }
          return response;
        })
        .catch(() => caches.match(cacheKey))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request)
        .then(response => {
          if (response.ok || response.type === 'opaque') {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
