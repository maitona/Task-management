import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

interface PushMessagePayload {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
}

async function resolveNotificationIconPath(): Promise<string> {
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('meguri-db');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const iconId = await new Promise<string | undefined>((resolve) => {
      if (!db.objectStoreNames.contains('meta')) {
        db.close();
        resolve(undefined);
        return;
      }
      const tx = db.transaction('meta', 'readonly');
      const req = tx.objectStore('meta').get('settings');
      req.onsuccess = () => {
        const record = req.result as { value?: { appIcon?: string } } | undefined;
        resolve(record?.value?.appIcon);
      };
      req.onerror = () => resolve(undefined);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
    if (iconId === 'leaf') return './icon-leaf-192.png';
    if (iconId === 'wave') return './icon-wave-192.png';
  } catch {
    // Fallback to default icon
  }
  return './pwa-192x192.png';
}

self.addEventListener('push', (event) => {
  let title = 'めぐり';
  let body = '今日のタスクを確認しましょう';
  let url = '/Task-management/';
  let tag = 'meguri-daily-summary';

  if (event.data) {
    try {
      const parsed = event.data.json() as PushMessagePayload;
      if (parsed.title) title = parsed.title;
      if (parsed.body) body = parsed.body;
      if (parsed.url) url = parsed.url;
      if (parsed.tag) tag = parsed.tag;
    } catch {
      const text = event.data.text();
      if (text) body = text;
    }
  }

  event.waitUntil(
    resolveNotificationIconPath().then((iconPath) =>
      self.registration.showNotification(title, {
        body,
        icon: iconPath,
        badge: iconPath,
        tag,
        data: { url },
      }),
    ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data as { url?: string } | undefined)?.url ||
    '/Task-management/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
