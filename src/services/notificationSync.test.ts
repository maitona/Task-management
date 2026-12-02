import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../db/defaults';
import { createTask } from '../logic';
import {
  generateRandomNtfyTopic,
  isNotificationConfigured,
  sendTestNotification,
  syncNotificationsToWorker,
} from './notificationSync';
// @ts-expect-error Worker is a plain ESM .mjs file outside tsconfig.app.json
import worker, { getJstDateAndSlot, handleScheduled } from '../../worker/index.mjs';

function createMockKv() {
  const store = new Map<string, string>();
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
    store,
  };
}

describe('notificationSync frontend client', () => {
  it('validates configuration and generates high-entropy ntfy topics', () => {
    expect(isNotificationConfigured(DEFAULT_SETTINGS)).toBe(false);
    expect(
      isNotificationConfigured({
        ...DEFAULT_SETTINGS,
        workerUrl: 'https://meguri.example.workers.dev/',
        workerToken: 'tok-abc',
        ntfyTopic: 'meguri-abc123',
      }),
    ).toBe(true);

    const topicA = generateRandomNtfyTopic();
    const topicB = generateRandomNtfyTopic();
    expect(topicA).toMatch(/^meguri-[a-z0-9]{16}$/);
    expect(topicA).not.toBe(topicB);
  });

  it('sends 60-day sync payload with Bearer token and handles 401 cleanly', async () => {
    const task = createTask({
      id: 't1',
      name: '洗濯機を回す',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'ask',
      missedMode: 'carry',
    });

    const configuredSettings = {
      ...DEFAULT_SETTINGS,
      notifyEnabled: true,
      notifyTime: '07:30',
      workerUrl: 'https://meguri.example.workers.dev/',
      workerToken: 'my-secret-token',
      ntfyTopic: 'meguri-topic-1',
    };

    const okFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const res = await syncNotificationsToWorker(
      [task],
      configuredSettings,
      '2026-12-02',
      okFetch as unknown as typeof fetch,
    );

    expect(res.ok).toBe(true);
    expect(okFetch).toHaveBeenCalledTimes(1);
    const [url, init] = okFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://meguri.example.workers.dev/sync');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer my-secret-token',
    );

    const unauthFetch = vi.fn(async () => new Response('Unauthorized', { status: 401 }));
    const errRes = await sendTestNotification(
      configuredSettings,
      unauthFetch as unknown as typeof fetch,
    );
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.error).toContain('認証トークン');
    }
  });
});

describe('Cloudflare Worker (worker/index.mjs)', () => {
  it('converts UTC timestamps to JST date and 15-minute slot', () => {
    // 2026-12-01 22:32 UTC == 2026-12-02 07:32 JST -> slot 07:30
    expect(getJstDateAndSlot(new Date('2026-12-01T22:32:00Z'))).toEqual({
      date: '2026-12-02',
      slot: '07:30',
    });
    // 2026-12-02 14:59 UTC == 2026-12-02 23:59 JST -> slot 23:45
    expect(getJstDateAndSlot(new Date('2026-12-02T14:59:00Z'))).toEqual({
      date: '2026-12-02',
      slot: '23:45',
    });
  });

  it('authenticates /sync, stores schedule in KV, sends once on matching JST slot, and skips task-free days', async () => {
    const kv = createMockKv();
    const env = { MEGURI_KV: kv, AUTH_TOKEN: 'super-secret' };

    // Unauthorized request rejected
    const badReq = new Request('https://worker.example/sync', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect((await worker.fetch(badReq, env)).status).toBe(401);

    // Authorized /sync persists payload
    const payload = {
      enabled: true,
      notifyTime: '07:30',
      timezone: 'Asia/Tokyo',
      ntfyTopic: 'meguri-secret-topic',
      days: {
        '2026-12-02': '今日は『洗濯機を回す』『筋トレ』の日です',
      },
      updatedAt: '2026-12-02T00:00:00.000Z',
    };
    const syncReq = new Request('https://worker.example/sync', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer super-secret',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    expect((await worker.fetch(syncReq, env)).status).toBe(200);

    const ntfyFetch = vi.fn(async () => new Response('ok', { status: 200 }));

    // Wrong time slot (07:15 JST) -> does not send
    const rWrongTime = await handleScheduled(
      env,
      new Date('2026-12-01T22:15:00Z'),
      ntfyFetch,
    );
    expect(rWrongTime.sent).toBe(false);
    expect(ntfyFetch).not.toHaveBeenCalled();

    // Matching time slot (07:31 JST -> 07:30 slot) -> sends exactly 1 summary notification
    const envWithNtfyToken = { ...env, NTFY_TOKEN: 'tk_test_token_123' };
    const rSend = await handleScheduled(
      envWithNtfyToken,
      new Date('2026-12-01T22:31:00Z'),
      ntfyFetch,
    );
    expect(rSend.sent).toBe(true);
    expect(ntfyFetch).toHaveBeenCalledTimes(1);
    const [, ntfyInit] = ntfyFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect((ntfyInit.headers as Record<string, string>).Authorization).toBe(
      'Bearer tk_test_token_123',
    );

    // Second trigger same day -> deduplicated via lastSentDate
    const rDup = await handleScheduled(
      env,
      new Date('2026-12-01T22:34:00Z'),
      ntfyFetch,
    );
    expect(rDup).toMatchObject({ sent: false, reason: 'already_sent' });
    expect(ntfyFetch).toHaveBeenCalledTimes(1);

    // Next day with no tasks (2026-12-03 07:30 JST) -> skips silently
    const rNoTask = await handleScheduled(
      env,
      new Date('2026-12-02T22:30:00Z'),
      ntfyFetch,
    );
    expect(rNoTask).toMatchObject({ sent: false, reason: 'no_tasks_today' });
    expect(ntfyFetch).toHaveBeenCalledTimes(1);
  });
});
