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
  icon?: string;
}

interface PushSubscriptionChangeEventLike extends ExtendableEvent {
  oldSubscription?: PushSubscription | null;
  newSubscription?: PushSubscription | null;
}

interface StoredWorkerSettings {
  workerUrl: string;
  workerToken: string;
}

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const clean = base64Url.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const raw = atob(clean + pad);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

/**
 * Safely reads Worker connection settings from IndexedDB without ever creating or mutating the DB,
 * guarded by a timeout so background SW tasks never hang.
 */
async function readWorkerSettingsFromIdb(
  timeoutMs = 2000,
): Promise<StoredWorkerSettings | null> {
  return new Promise<StoredWorkerSettings | null>((resolve) => {
    let settled = false;
    const finish = (value: StoredWorkerSettings | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    try {
      const req = indexedDB.open('meguri-db');
      req.onupgradeneeded = () => {
        // Do not create an empty database if storage was evicted; abort cleanly
        try {
          req.transaction?.abort();
        } catch {
          // ignore
        }
        finish(null);
      };
      req.onblocked = () => finish(null);
      req.onerror = () => finish(null);
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('meta')) {
            db.close();
            finish(null);
            return;
          }
          const tx = db.transaction('meta', 'readonly');
          const getReq = tx.objectStore('meta').get('settings');
          getReq.onsuccess = () => {
            const record = getReq.result as
              | { value?: { workerUrl?: string; workerToken?: string } }
              | undefined;
            const workerUrl = (record?.value?.workerUrl ?? '').trim().replace(/\/+$/, '');
            const workerToken = (record?.value?.workerToken ?? '').trim();
            if (workerUrl.startsWith('https://') && workerToken.length > 0) {
              finish({ workerUrl, workerToken });
            } else {
              finish(null);
            }
          };
          getReq.onerror = () => finish(null);
          tx.oncomplete = () => db.close();
          tx.onerror = () => {
            db.close();
            finish(null);
          };
          tx.onabort = () => {
            db.close();
            finish(null);
          };
        } catch {
          db.close();
          finish(null);
        }
      };
    } catch {
      finish(null);
    }
  });
}

async function handlePushSubscriptionChange(
  event: PushSubscriptionChangeEventLike,
): Promise<void> {
  const settings = await readWorkerSettingsFromIdb();
  if (!settings) {
    return;
  }

  let nextSub: PushSubscription | null = event.newSubscription ?? null;

  if (!nextSub) {
    try {
      let appServerKey: BufferSource | null =
        event.oldSubscription?.options?.applicationServerKey ?? null;

      if (!appServerKey) {
        const keyRes = await fetch(`${settings.workerUrl}/vapid-public-key`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${settings.workerToken}` },
        });
        if (keyRes.ok) {
          const keyJson = (await keyRes.json()) as { publicKey?: string };
          if (keyJson.publicKey) {
            appServerKey = base64UrlToUint8Array(keyJson.publicKey);
          }
        }
      }

      if (appServerKey) {
        nextSub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey,
        });
      }
    } catch {
      return;
    }
  }

  if (!nextSub) {
    return;
  }

  const subJson = nextSub.toJSON();
  if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
    return;
  }

  try {
    await fetch(`${settings.workerUrl}/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.workerToken}`,
      },
      body: JSON.stringify({
        endpoint: subJson.endpoint,
        keys: subJson.keys,
      }),
    });

    const oldEndpoint = event.oldSubscription?.endpoint;
    if (oldEndpoint && oldEndpoint !== subJson.endpoint) {
      await fetch(`${settings.workerUrl}/unsubscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.workerToken}`,
        },
        body: JSON.stringify({ endpoint: oldEndpoint }),
      }).catch(() => undefined);
    }
  } catch {
    // Will retry on next app open or subscription rotation
  }
}

self.addEventListener('push', (event) => {
  let title = 'めぐり';
  let body = '今日のタスクを確認しましょう';
  let url = '/Task-management/';
  let tag = 'meguri-daily-summary';
  let icon = './pwa-192x192.png';

  if (event.data) {
    try {
      const parsed = event.data.json() as PushMessagePayload;
      if (parsed.title) title = parsed.title;
      if (parsed.body) body = parsed.body;
      if (parsed.url) url = parsed.url;
      if (parsed.tag) tag = parsed.tag;
      if (parsed.icon) icon = parsed.icon;
    } catch {
      const text = event.data.text();
      if (text) body = text;
    }
  }

  // Show notification immediately without touching IndexedDB so background wakes (especially on iOS)
  // never time out or trigger OS push subscription revocation.
  event.waitUntil(
    self.registration
      .showNotification(title, {
        body,
        icon,
        badge: icon,
        tag,
        data: { url },
      })
      .catch(() =>
        self.registration.showNotification(title, {
          body,
          data: { url },
        }),
      ),
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  const changeEvent = event as PushSubscriptionChangeEventLike;
  changeEvent.waitUntil(handlePushSubscriptionChange(changeEvent));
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
