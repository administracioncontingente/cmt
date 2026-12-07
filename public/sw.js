self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function (event) {
  let payload = {
    title: 'Solicitud de ubicación • AGSCH',
    body: 'El equipo del contingente solicita tu ubicación actual. Toca para compartirla.',
    requestId: '',
    url: '/portal',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  const targetUrl =
    payload.url ||
    (payload.requestId
      ? '/portal?geoRequest=' + encodeURIComponent(payload.requestId)
      : '/portal');

  const options = {
    body: payload.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    vibrate: [150, 75, 150],
    requireInteraction: true,
    tag: payload.requestId ? 'agsch-geo-' + payload.requestId : 'agsch-geo-request',
    data: {
      url: targetUrl,
      requestId: payload.requestId || null,
      type: payload.type || 'LOCATION_REQUEST',
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, options),
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then(function (windowClients) {
          windowClients.forEach(function (client) {
            client.postMessage({
              type: 'AGSCH_PUSH_LOCATION_REQUEST',
              requestId: payload.requestId || null,
            });
          });
        }),
    ])
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/portal';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (let i = 0; i < clientList.length; i++) {
          const client = clientList[i];
          if (client.url.includes('/portal') && 'focus' in client) {
            client.postMessage({
              type: 'AGSCH_PUSH_LOCATION_REQUEST',
              requestId: data.requestId || null,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
