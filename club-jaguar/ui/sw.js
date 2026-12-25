// Club Jaguar — service worker: muestra el aviso de anuncios nuevos. El texto lo pide al Worker (el push llega sin contenido).
const U = new URL(self.location.href).searchParams.get('u');
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => e.waitUntil((async () => {
  let cuerpo = 'Hay novedades en el Marketplace. Entra a verlas.';
  try { const r = await fetch(U + '/novedades', { cache: 'no-store' }); const j = await r.json(); if (j && j.texto) cuerpo = j.texto; } catch { /* texto genérico */ }
  await self.registration.showNotification('Club Jaguar', { body: cuerpo, tag: 'novedades', renotify: true });
})()));
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil((async () => {
  const lista = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of lista) if ('focus' in c) return c.focus();
  return self.clients.openWindow(self.registration.scope);
})()); });
