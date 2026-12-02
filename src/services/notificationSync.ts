import { buildNotificationSyncPayload, toDateString } from '../logic';
import type { DateString, Settings, Task } from '../types/domain';

export type SyncResult =
  | { ok: true; dayCount: number; syncedAt: string }
  | { ok: false; error: string };

export type TestNotificationResult =
  | { ok: true }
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
  return (
    isValidWorkerUrl(settings.workerUrl) &&
    settings.workerToken.trim().length > 0 &&
    settings.ntfyTopic.trim().length > 0
  );
}

export function generateRandomNtfyTopic(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const length = 16;
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < length; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `meguri-${suffix}`;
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
  if (!settings.ntfyTopic.trim()) {
    return { ok: false, error: 'ntfy トピック名を入力してください。' };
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
      dayCount: Object.keys(payload.days).length,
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
  if (!settings.ntfyTopic.trim()) {
    return { ok: false, error: 'ntfy トピック名を入力してください。' };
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
        ntfyTopic: settings.ntfyTopic.trim(),
        notifyTime: settings.notifyTime,
      }),
    });

    if (!response.ok) {
      return { ok: false, error: await parseErrorMessage(response) };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'テスト通知の送信に失敗しました。Worker URL と通信状態を確認してください。',
    };
  }
}
