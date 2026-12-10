/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/11.2.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.2.0/firebase-messaging-compat.js');

const params = new URLSearchParams(self.location.search);

const swFirebaseConfig = {
  apiKey: params.get('apiKey') || '',
  authDomain: params.get('authDomain') || 'asilo-c6b26.firebaseapp.com',
  projectId: params.get('projectId') || 'asilo-c6b26',
  storageBucket: params.get('storageBucket') || 'asilo-c6b26.firebasestorage.app',
  messagingSenderId: params.get('messagingSenderId') || '616017073274',
  appId: params.get('appId') || '1:616017073274:web:b05cbff29d98e8ad4497c3',
};

if (swFirebaseConfig.apiKey) {
  firebase.initializeApp(swFirebaseConfig);
  const messaging = firebase.messaging();

  messaging.onBackgroundMessage((payload) => {
    const title =
      (payload.notification && payload.notification.title) ||
      (payload.data && payload.data.title) ||
      'AsiloCare · Aviso de Residencia';

    const options = {
      body:
        (payload.notification && payload.notification.body) ||
        (payload.data && payload.data.body) ||
        'Tienes una nueva actualización en AsiloCare.',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: (payload.data && payload.data.notificationId) || 'asilocare-push',
      data: {
        url: (payload.data && payload.data.url) || '/notifications',
        tenantId: payload.data && payload.data.tenantId,
        residentId: payload.data && payload.data.residentId,
      },
    };

    self.registration.showNotification(title, options);
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/notifications';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
