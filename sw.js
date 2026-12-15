importScripts('https://www.gstatic.com/firebasejs/10.9.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.9.0/firebase-messaging-compat.js');

// 1. Inicializar Firebase en Segundo Plano (FCM Push Notifications)
firebase.initializeApp({
  apiKey: "AIzaSyBmM0YUumjsEo0ApyJ78ah1OQPxcMzFcNY",
  projectId: "nouveltyhedam",
  messagingSenderId: "518596302149",
  appId: "1:518596302149:web:10b3e91c765dfc65841a2c"
});

const messaging = firebase.messaging();

// 2. Escuchar Notificaciones Push en segundo plano (enviadas desde el backend en Render)
messaging.onBackgroundMessage((payload) => {
  console.log('[GOXCUP FCM] Notificación recibida en segundo plano:', payload);
  const notificationTitle = payload?.notification?.title || 'GOXCUP Esports';
  const notificationOptions = {
    body: payload?.notification?.body || 'Nueva actualización oficial en GOXCUP.',
    icon: './assets/goxcup-icon-512.png',
    badge: './assets/goxcup-icon-512.png',
    data: { url: './index.html' }
  };
  self.registration.showNotification(notificationTitle, notificationOptions);
});

// 3. Caché Oficial PWA de GOXCUP
const CACHE_NAME = 'goxcup-cache-v5';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './ocr-comprobantes.js',
  './app.js',
  './manifest.json',
  './goxcup_logoo.jpeg',
  './assets/goxcup-icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((key) => {
        if (key !== CACHE_NAME) return caches.delete(key);
      }))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = event.request.url;
  if (!reqUrl.startsWith('http')) return;

  // No interceptar streams en tiempo real de Firestore, Firebase Auth ni Gemini API
  if (
    reqUrl.includes('firestore.googleapis.com') ||
    reqUrl.includes('identitytoolkit.googleapis.com') ||
    reqUrl.includes('securetoken.googleapis.com') ||
    reqUrl.includes('fcmregistrations.googleapis.com') ||
    reqUrl.includes('generativelanguage.googleapis.com')
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache));
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          const accept = event.request.headers.get('accept') || '';
          if (accept.includes('text/html')) {
            return caches.match('./index.html');
          }
        })
      )
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes('index.html') && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow('./index.html');
    })
  );
});
