// Panel de Casa Samadhi: recibe la notificación de un turno nuevo aunque el panel no esté en pantalla.
const panels = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => /^\/admin(\/|$)/.test(new URL(c.url).pathname));

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('push', (e) => {
  const d = e.data?.json() || {};
  e.waitUntil((async () => {
    for (const c of await panels()) c.postMessage({ type: 'turno-nuevo' });
    await self.registration.showNotification(d.title || 'Turno nuevo', { body: d.body || '', tag: 'turno-' + d.n, renotify: true, requireInteraction: true, vibrate: [300, 120, 300, 120, 300], icon: '/media/panel-192.png', data: { id: Number(d.id) } });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = e.notification.data?.id;
  e.waitUntil((async () => {
    const [c] = await panels();
    if (!c) return self.clients.openWindow('/admin#turno/' + id);
    await c.focus();
    c.postMessage({ type: 'ver-turno', id });
  })());
});
