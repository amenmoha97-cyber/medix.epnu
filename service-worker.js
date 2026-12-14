const CACHE_NAME = 'medix-app-shell-v1';
const APP_ROOT = new URL('./', self.registration.scope);
const APP_SHELL = new URL('index.html', APP_ROOT).href;
const APP_ROOT_PATH = APP_ROOT.pathname;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try { await cache.add(new Request(APP_SHELL, { cache: 'reload' })); }
    catch (error) { console.warn('MEDIX app shell was not cached:', error); }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('medix-app-shell-') && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== APP_ROOT_PATH && url.pathname !== new URL(APP_SHELL).pathname) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(APP_SHELL, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await caches.match(APP_SHELL);
      if (cached) return cached;
      throw error;
    }
  })());
});
