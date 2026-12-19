// Firebase Auth loads this cross-origin script dynamically. Let the browser
// handle it under script-src instead of re-fetching it under the worker CSP.
// Also never let Angular Service Worker intercept same-origin /api/* routes
// (especially top-level OAuth redirects such as /api/oauth/google/callback).
// Register before Angular installs its fetch listener.
self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method === 'GET' && request.destination === 'script'
        && url.protocol === 'https:' && url.host === 'apis.google.com' && url.pathname === '/js/api.js') {
        event.stopImmediatePropagation();
        return;
    }
    if (self.location && url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
        event.stopImmediatePropagation();
    }
});

importScripts('./ngsw-worker.js');
importScripts('./vendor/firebase/firebase-app-compat.js');
importScripts('./vendor/firebase/firebase-messaging-compat.js');

const firebaseConfig = {
    apiKey: "AIzaSyDZmI3PE-j1ZhkqUd3mQaYmX1pJpWqtwck",
    authDomain: "lims-cloud-by-otada.firebaseapp.com",
    projectId: "lims-cloud-by-otada",
    messagingSenderId: "498845778988",
    appId: "1:498845778988:web:e20c971a3af3a1ca5bfd89"
};

firebase.initializeApp(firebaseConfig);

const messaging = firebase.messaging();

function pwaLaunchUrl(actionUrl) {
    const value = typeof actionUrl === 'string' ? actionUrl.trim() : '';
    if (!value || value === '/') return '/#/';
    if (value.startsWith('/#/')) return value;
    if (value.startsWith('/') && !value.startsWith('//')) return '/#' + value;
    return '/#/';
}

messaging.onBackgroundMessage((payload) => {
    console.log('[firebase-messaging-sw.js] Received background message ', payload);
    // Notification payloads are already rendered automatically by FCM.
    // Do not render them a second time if an old sender still uses that format.
    if (payload.notification) return;

    const data = payload.data || {};
    const notificationTitle = data.title || 'Thông báo mới từ LIMS';
    const notificationOptions = {
        body: data.body || 'Bạn có một thông báo mới chưa đọc.',
        icon: '/icons/icon-192x192.png',
        badge: '/icons/icon-72x72.png',
        tag: data.eventId || undefined,
        renotify: false,
        data
    };

    // Backend sends data-only messages. This is the single place that renders
    // a background notification; tag also collapses a retried event.
    return self.registration.showNotification(notificationTitle, notificationOptions);
});

// Pass notification click events to the app
self.addEventListener('notificationclick', function(event) {
    console.log('[firebase-messaging-sw.js] Notification click Received.', event);
    const actionUrl = (event.notification.data && event.notification.data.actionUrl)
        ? event.notification.data.actionUrl
        : '/';
    event.notification.close();
    event.waitUntil(
        clients.matchAll({type: 'window', includeUncontrolled: true}).then( function(windowClients) {
            // Check if there is already a window/tab open with the target URL
            for (var i = 0; i < windowClients.length; i++) {
                var client = windowClients[i];
                // If so, send SW_NAVIGATE message and focus it.
                if (client.url.indexOf(self.registration.scope) !== -1 && 'focus' in client) {
                    client.postMessage({ type: 'SW_NAVIGATE', url: actionUrl });
                    return client.focus();
                }
            }
            // If not, then open the target URL in a new window/tab.
            if (clients.openWindow) {
                return clients.openWindow(pwaLaunchUrl(actionUrl));
            }
        })
    );
});
