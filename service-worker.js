const CACHE_NAME = 'medix-app-shell-v15';
const APP_ROOT = new URL('./', self.registration.scope);
const APP_SHELL = new URL('index.html', APP_ROOT).href;
const APP_ROOT_PATH = APP_ROOT.pathname;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try { await cache.addAll([new Request(APP_SHELL, { cache: 'reload' }), new Request(new URL('medix-academic-years.js', APP_ROOT), {cache:'reload'})]); }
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
  if (request.method !== 'GET') return;
  if(request.url===new URL('medix-academic-years.js',APP_ROOT).href){
    event.respondWith((async()=>{try{return await fetch(request);}catch(error){const cached=await caches.match(request);if(cached)return cached;throw error;}})());return;
  }
  if(request.mode!=='navigate')return;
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

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) { payload = { message: event.data?.text() || '' }; }
  const title = String(payload.title || 'MEDIX');
  const options = {
    body: String(payload.message || 'لديك إعلان جديد من MEDIX.'),
    icon: new URL('icons/medix-icon-192.png', APP_ROOT).href,
    badge: new URL('icons/medix-icon-192.png', APP_ROOT).href,
    tag: String(payload.tag || 'medix-announcement'),
    data: { url: payload.url || APP_SHELL },
    renotify: true,
  };
  event.waitUntil((async () => {
    await self.registration.showNotification(title, options);
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    clientsList.forEach(client => client.postMessage({ type: 'MEDIX_NOTIFICATION_RECEIVED' }));
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || APP_SHELL, APP_ROOT).href;
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clientsList) {
      if (new URL(client.url).origin === APP_ROOT.origin) { await client.navigate(target); return client.focus(); }
    }
    return self.clients.openWindow(target);
  })());
});
