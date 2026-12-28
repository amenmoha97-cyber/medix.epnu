const CACHE_NAME = 'medix-app-shell-v25';
const APP_ROOT = new URL('./', self.registration.scope);
const APP_SHELL = new URL('index.html', APP_ROOT).href;
const APP_ROOT_PATH = APP_ROOT.pathname;
const APP_SHELL_PATH = new URL(APP_SHELL).pathname;

function isAppShell(response) {
  if (!response?.ok || !response.url) return false;
  const url = new URL(response.url);
  return url.origin === APP_ROOT.origin
    && (url.pathname === APP_ROOT_PATH || url.pathname === APP_SHELL_PATH)
    && response.headers.get('content-type')?.includes('text/html');
}

async function fetchAppShell(request) {
  const response = await fetch(request, { redirect: 'error' });
  if (!isAppShell(response)) throw new Error('Invalid MEDIX app shell response');
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetchAppShell(new Request(APP_SHELL, { cache: 'reload' }));
      await cache.put(APP_SHELL, response);
    }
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
  if (url.pathname !== APP_ROOT_PATH && url.pathname !== APP_SHELL_PATH) return;

  event.respondWith((async () => {
    try {
      const response = await fetchAppShell(request);
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(APP_SHELL, response.clone());
      } catch (error) {
        console.warn('MEDIX app shell cache update failed:', error);
      }
      return response;
    } catch (error) {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(APP_SHELL);
      if (isAppShell(cached)) return cached;
      return new Response(
        '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MEDIX</title><body style="background:#101113;color:#e8d09a;font-family:system-ui;text-align:center;padding:3rem"><h1>MEDIX</h1><p>تعذر الاتصال بالموقع الآن. حاول مرة أخرى عند توفر الاتصال.</p><button onclick="location.reload()">إعادة المحاولة</button></body></html>',
        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
      );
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
