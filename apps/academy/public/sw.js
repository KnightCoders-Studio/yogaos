// Shows an alert from the studio, also while the app is closed, and opens its page on tap.
self.addEventListener('push', (event) => {
  const { title, body, href, key } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, tag: key, icon: '/icon-192.png', data: { href } }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data.href, self.location.origin).href;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    return open.navigate(url).catch(() => self.clients.openWindow(url));
  })());
});
