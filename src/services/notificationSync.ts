import { buildNotificationSyncPayload, toDateString } from '../logic';
import type { DateString, Settings, Task } from '../types/domain';

export type SyncResult =
  | { ok: true; dayCount: number; syncedAt: string }
  | { ok: false; error: string };

export type TestNotificationResult =
  | { ok: true; sentCount?: number }
  | { ok: false; error: string };

export type SubscribeResult =
  | { ok: true; subscriptionCount: number }
  | { ok: false; error: string };

export function normalizeWorkerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function isValidWorkerUrl(url: string): boolean {
  const trimmed = normalizeWorkerUrl(url);
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://localhost') ||
    trimmed.startsWith('http://127.0.0.1')
  );
}

export function isNotificationConfigured(settings: Settings): boolean {
  return isValidWorkerUrl(settings.workerUrl) && settings.workerToken.trim().length > 0;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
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

async function parseErrorMessage(response: Response): Promise<string> {
  if (response.status === 401 || response.status === 403) {
    return '認証トークンが一致しません。Cloudflare Worker の AUTH_TOKEN を確認してください。';
  }
  try {
    const body = (await response.json()) as { error?: string };
    if (body?.error) {
      return body.error;
    }
  } catch {
    // ignore non-JSON body
  }
  return `Worker との通信に失敗しました（HTTP ${response.status}）。`;
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeDeviceForWebPush(
  settings: Settings,
  fetchImpl: typeof fetch = fetch,
): Promise<SubscribeResult> {
  if (!isValidWorkerUrl(settings.workerUrl)) {
    return {
      ok: false,
      error: 'Worker URL は https:// から始まる URL を入力してください。',
    };
  }
  if (!settings.workerToken.trim()) {
    return { ok: false, error: '認証トークンを入力してください。' };
  }
  if (!isWebPushSupported()) {
    return {
      ok: false,
      error:
        'このブラウザ環境では Web Push を利用できません（iPhone の場合はホーム画面に追加した「めぐり」から開いてください）。',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      error: '通知の許可がオフになっています。端末またはブラウザの通知設定で許可してください。',
    };
  }

  const baseUrl = normalizeWorkerUrl(settings.workerUrl);
  const token = settings.workerToken.trim();

  // 1. Fetch VAPID public key from Worker
  let vapidPublicKey: string;
  try {
    const keyRes = await fetchImpl(`${baseUrl}/vapid-public-key`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!keyRes.ok) {
      return { ok: false, error: await parseErrorMessage(keyRes) };
    }
    const keyJson = (await keyRes.json()) as { publicKey?: string };
    if (!keyJson.publicKey) {
      return {
        ok: false,
        error: 'Worker から VAPID 公開鍵を取得できませんでした。VAPID_JWK の設定を確認してください。',
      };
    }
    vapidPublicKey = keyJson.publicKey;
  } catch {
    return {
      ok: false,
      error: 'Worker に接続できませんでした。URL や通信状態を確認してください。',
    };
  }

  // 2. Subscribe via PushManager
  let subscription: PushSubscription;
  try {
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      // Re-subscribe cleanly so VAPID key rotation is always handled
      await existing.unsubscribe();
    }
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(vapidPublicKey),
    });
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `端末の通知登録に失敗しました: ${err.message}`
          : '端末の通知登録に失敗しました。',
    };
  }

  // 3. Send subscription to Worker
  const subJson = subscription.toJSON();
  try {
    const subRes = await fetchImpl(`${baseUrl}/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        endpoint: subJson.endpoint,
        keys: subJson.keys,
      }),
    });
    if (!subRes.ok) {
      return { ok: false, error: await parseErrorMessage(subRes) };
    }
    const data = (await subRes.json()) as { subscriptionCount?: number };
    return { ok: true, subscriptionCount: data.subscriptionCount ?? 1 };
  } catch {
    return {
      ok: false,
      error: '購読情報のサーバー保存に失敗しました。通信状態を確認してください。',
    };
  }
}

export async function unsubscribeDeviceForWebPush(
  settings: Settings,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const existing = await getExistingPushSubscription();
    if (existing) {
      const endpoint = existing.endpoint;
      await existing.unsubscribe();
      if (isNotificationConfigured(settings)) {
        const baseUrl = normalizeWorkerUrl(settings.workerUrl);
        await fetchImpl(`${baseUrl}/unsubscribe`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${settings.workerToken.trim()}`,
          },
          body: JSON.stringify({ endpoint }),
        }).catch(() => undefined);
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'この端末の通知解除に失敗しました。' };
  }
}

export async function syncNotificationsToWorker(
  tasks: readonly Task[],
  settings: Settings,
  today: DateString = toDateString(new Date()),
  fetchImpl: typeof fetch = fetch,
): Promise<SyncResult> {
  if (!isValidWorkerUrl(settings.workerUrl)) {
    return {
      ok: false,
      error: 'Worker URL は https:// から始まる URL を入力してください。',
    };
  }
  if (!settings.workerToken.trim()) {
    return { ok: false, error: '認証トークンを入力してください。' };
  }

  const baseUrl = normalizeWorkerUrl(settings.workerUrl);
  const syncedAt = new Date().toISOString();
  const payload = buildNotificationSyncPayload(tasks, settings, today, syncedAt);

  try {
    const response = await fetchImpl(`${baseUrl}/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.workerToken.trim()}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      return { ok: false, error: await parseErrorMessage(response) };
    }

    return {
      ok: true,
      dayCount: Object.keys(payload.slots).length,
      syncedAt,
    };
  } catch {
    return {
      ok: false,
      error: 'Worker に接続できませんでした。URL や通信状態を確認してください。',
    };
  }
}

export async function sendTestNotification(
  settings: Settings,
  fetchImpl: typeof fetch = fetch,
): Promise<TestNotificationResult> {
  if (!isValidWorkerUrl(settings.workerUrl)) {
    return {
      ok: false,
      error: 'Worker URL は https:// から始まる URL を入力してください。',
    };
  }
  if (!settings.workerToken.trim()) {
    return { ok: false, error: '認証トークンを入力してください。' };
  }

  const baseUrl = normalizeWorkerUrl(settings.workerUrl);

  try {
    const response = await fetchImpl(`${baseUrl}/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.workerToken.trim()}`,
      },
      body: JSON.stringify({
        notifyTime: settings.notifyTime,
      }),
    });

    if (!response.ok) {
      return { ok: false, error: await parseErrorMessage(response) };
    }

    const body = (await response.json().catch(() => ({}))) as { sentCount?: number };
    return { ok: true, sentCount: body.sentCount };
  } catch {
    return {
      ok: false,
      error: 'テスト通知の送信に失敗しました。Worker URL と通信状態を確認してください。',
    };
  }
}
