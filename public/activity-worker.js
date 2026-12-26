self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('AiVA · Cardiovascular Monitor', {
    body: 'Walking, running and other exercise can raise your heart rate. For a resting reading, wait until you are rested.',
    tag: 'aiva-activity', icon: '/assets/AIVA.png',
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const heart = windows.find(client => new URL(client.url).pathname === '/heart');
    if (heart) return heart.focus();
    return self.clients.openWindow('/heart');
  })());
});
