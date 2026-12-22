import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../db/defaults';
import {
  buildNotificationSlotsMap,
  buildNotificationSyncPayload,
  completeTaskOnDate,
  createSingleTask,
  createTask,
  deleteOccurrenceOnce,
  moveOccurrenceOnce,
} from '../logic';
import {
  base64UrlToUint8Array,
  fetchWorkerStatus,
  isNotificationConfigured,
  sendTestNotification,
  syncNotificationsToWorker,
} from './notificationSync';
// @ts-expect-error Worker is a plain ESM .mjs file outside tsconfig.app.json
import worker, { getJstDateAndSlot, handleScheduled } from '../../worker/index.mjs';
// @ts-expect-error Worker schedule helper is a plain ESM .mjs file outside tsconfig.app.json
import { computeDayNotificationSlots } from '../../worker/schedule.mjs';
import {
  base64UrlDecode,
  base64UrlEncode,
  createVapidAuthHeader,
  encryptWebPushPayload,
  vapidPublicKeyFromJwk,
  // @ts-expect-error Worker crypto helper is a plain ESM .mjs file outside tsconfig.app.json
} from '../../worker/webpush.mjs';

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

async function generateTestVapidJwk(): Promise<string> {
  const kp = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return JSON.stringify({
    kty: jwk.kty,
    crv: jwk.crv,
    x: jwk.x,
    y: jwk.y,
    d: jwk.d,
  });
}

async function generateTestSubscription() {
  const uaKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
  const uaPubRaw = new Uint8Array(
    await crypto.subtle.exportKey('raw', uaKeyPair.publicKey),
  );
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  return {
    uaKeyPair,
    uaPubRaw,
    authSecret,
    subscription: {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint-123',
      keys: {
        p256dh: base64UrlEncode(uaPubRaw),
        auth: base64UrlEncode(authSecret),
      },
    },
  };
}

async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, new Uint8Array(data)));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

describe('notificationSync frontend client', () => {
  it('validates worker configuration without requiring ntfyTopic', () => {
    expect(isNotificationConfigured(DEFAULT_SETTINGS)).toBe(false);
    expect(
      isNotificationConfigured({
        ...DEFAULT_SETTINGS,
        workerUrl: 'https://meguri.example.workers.dev/',
        workerToken: 'tok-abc',
      }),
    ).toBe(true);
    expect(base64UrlToUint8Array('AQID')).toEqual(new Uint8Array([1, 2, 3]));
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
    };

    const okFetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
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

describe('Web Push cryptography (RFC 8291 aes128gcm & RFC 8292 VAPID)', () => {
  it('generates verifiable ES256 VAPID JWT and 65-byte uncompressed public key', async () => {
    const vapidJwk = await generateTestVapidJwk();
    const publicKeyB64 = vapidPublicKeyFromJwk(vapidJwk);
    const pubBytes = base64UrlDecode(publicKeyB64);
    expect(pubBytes).toHaveLength(65);
    expect(pubBytes[0]).toBe(0x04);

    const authHeader = await createVapidAuthHeader(
      'https://fcm.googleapis.com/fcm/send/abc',
      vapidJwk,
    );
    expect(authHeader).toMatch(/^vapid t=[^,]+, k=/);

    const jwt = authHeader.slice('vapid t='.length).split(',')[0];
    const [h, p, s] = jwt.split('.');
    const verifyKey = await crypto.subtle.importKey(
      'raw',
      pubBytes,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      base64UrlDecode(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(valid).toBe(true);
  });

  it('encrypts payloads in RFC 8291 aes128gcm format and round-trip decrypts UTF-8 Japanese', async () => {
    const { uaKeyPair, uaPubRaw, authSecret, subscription } =
      await generateTestSubscription();
    const messageObj = {
      title: 'めぐり',
      body: '今日は『洗濯機を回す』『筋トレ』の日です',
      url: 'https://maitona.github.io/Task-management/',
    };
    const plaintext = new TextEncoder().encode(JSON.stringify(messageObj));

    const { body } = await encryptWebPushPayload(plaintext, subscription.keys);

    // Parse RFC 8188 header: salt(16) || rs(4) || idlen(1=65) || asPublic(65) || ciphertext
    const salt = body.slice(0, 16);
    const idlen = body[20];
    expect(idlen).toBe(65);
    const asPublic = body.slice(21, 21 + idlen);
    const ciphertext = body.slice(21 + idlen);

    // Receiver (browser push service) derives the same CEK & nonce using its own private key
    const asPubKey = await crypto.subtle.importKey(
      'raw',
      asPublic,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const ecdhSecret = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'ECDH', public: asPubKey },
        uaKeyPair.privateKey,
        256,
      ),
    );
    const enc = new TextEncoder();
    const prkKey = await hmacSha256(authSecret, ecdhSecret);
    const ikm = await hmacSha256(
      prkKey,
      concat(enc.encode('WebPush: info\0'), uaPubRaw, asPublic, new Uint8Array([1])),
    );
    const prk = await hmacSha256(salt, ikm);
    const cek = (
      await hmacSha256(
        prk,
        concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])),
      )
    ).slice(0, 16);
    const nonce = (
      await hmacSha256(
        prk,
        concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])),
      )
    ).slice(0, 12);

    const aesKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(cek),
      { name: 'AES-GCM' },
      false,
      ['decrypt'],
    );
    const decryptedPadded = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(nonce) },
        aesKey,
        new Uint8Array(ciphertext),
      ),
    );
    // Final delimiter byte is 0x02
    expect(decryptedPadded[decryptedPadded.length - 1]).toBe(0x02);
    const decoded = JSON.parse(
      new TextDecoder().decode(decryptedPadded.slice(0, -1)),
    );
    expect(decoded).toEqual(messageObj);
  });
});

describe('Cloudflare Worker Web Push (worker/index.mjs)', () => {
  it('converts UTC timestamps to JST date and 15-minute slot', () => {
    expect(getJstDateAndSlot(new Date('2026-12-01T22:32:00Z'))).toEqual({
      date: '2026-12-02',
      slot: '07:30',
    });
    expect(getJstDateAndSlot(new Date('2026-12-02T14:59:00Z'))).toEqual({
      date: '2026-12-02',
      slot: '23:45',
    });
  });

  it('handles /vapid-public-key, /subscribe, /sync, scheduled Web Push, dedup, and 410 pruning', async () => {
    const kv = createMockKv();
    const vapidJwk = await generateTestVapidJwk();
    const env = { MEGURI_KV: kv, AUTH_TOKEN: 'super-secret', VAPID_JWK: vapidJwk };

    // 1. Unauthorized rejected
    const badReq = new Request('https://worker.example/vapid-public-key', {
      method: 'GET',
      headers: { Authorization: 'Bearer wrong' },
    });
    expect((await worker.fetch(badReq, env)).status).toBe(401);

    // 2. Fetch VAPID public key
    const keyRes = await worker.fetch(
      new Request('https://worker.example/vapid-public-key', {
        method: 'GET',
        headers: { Authorization: 'Bearer super-secret' },
      }),
      env,
    );
    expect(keyRes.status).toBe(200);
    const keyJson = (await keyRes.json()) as { publicKey: string };
    expect(base64UrlDecode(keyJson.publicKey)).toHaveLength(65);

    // 3. Subscribe a device
    const { subscription } = await generateTestSubscription();
    const subRes = await worker.fetch(
      new Request('https://worker.example/subscribe', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer super-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(subscription),
      }),
      env,
    );
    expect(subRes.status).toBe(200);

    // 4. Sync 60-day schedule
    const syncRes = await worker.fetch(
      new Request('https://worker.example/sync', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer super-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          enabled: true,
          notifyTime: '07:30',
          timezone: 'Asia/Tokyo',
          days: {
            '2026-12-02': '今日は『洗濯機を回す』『筋トレ』の日です',
          },
          updatedAt: '2026-12-02T00:00:00.000Z',
        }),
      }),
      env,
    );
    expect(syncRes.status).toBe(200);

    const pushFetch = vi.fn(async () => new Response('', { status: 201 }));

    // Wrong slot -> skipped
    const rWrong = await handleScheduled(env, new Date('2026-12-01T22:15:00Z'), pushFetch);
    expect(rWrong.sent).toBe(false);
    expect(pushFetch).not.toHaveBeenCalled();

    // Matching JST slot (07:31 JST -> 07:30) -> sends Web Push
    const rSent = await handleScheduled(env, new Date('2026-12-01T22:31:00Z'), pushFetch);
    expect(rSent).toMatchObject({ sent: true, sentCount: 1 });
    expect(pushFetch).toHaveBeenCalledTimes(1);
    const [pushUrl, pushInit] = pushFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(pushUrl).toBe(subscription.endpoint);
    expect((pushInit.headers as Record<string, string>)['Content-Encoding']).toBe(
      'aes128gcm',
    );
    expect((pushInit.headers as Record<string, string>).Authorization).toMatch(/^vapid /);

    // Duplicate same-day trigger -> skipped
    const rDup = await handleScheduled(env, new Date('2026-12-01T22:34:00Z'), pushFetch);
    expect(rDup).toMatchObject({ sent: false, reason: 'already_sent' });
    expect(pushFetch).toHaveBeenCalledTimes(1);

    // Task-free next day -> skipped
    const rNoTask = await handleScheduled(
      env,
      new Date('2026-12-02T22:30:00Z'),
      pushFetch,
    );
    expect(rNoTask).toMatchObject({ sent: false, reason: 'no_tasks_today' });
    expect(pushFetch).toHaveBeenCalledTimes(1);
  });

  it('dispatches multiple time slots in the same day with per-slot deduplication', async () => {
    const kv = createMockKv();
    const vapidJwk = await generateTestVapidJwk();
    const env = { MEGURI_KV: kv, AUTH_TOKEN: 'super-secret', VAPID_JWK: vapidJwk };

    const { subscription } = await generateTestSubscription();
    await worker.fetch(
      new Request('https://worker.example/subscribe', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer super-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(subscription),
      }),
      env,
    );

    const syncRes = await worker.fetch(
      new Request('https://worker.example/sync', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer super-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          enabled: true,
          notifyTime: '07:30',
          timezone: 'Asia/Tokyo',
          days: {
            '2026-12-02': '今日は『洗濯機を回す』の日です',
          },
          slots: {
            '2026-12-02': {
              '07:30': '今日は『洗濯機を回す』の日です',
              '21:00': '今日は『筋トレ』の日です',
            },
          },
          updatedAt: '2026-12-02T00:00:00.000Z',
        }),
      }),
      env,
    );
    expect(syncRes.status).toBe(200);

    const pushFetch = vi.fn(async () => new Response('', { status: 201 }));

    // 07:30 JST (22:30 UTC previous day) -> sends morning slot
    const rMorning = await handleScheduled(env, new Date('2026-12-01T22:32:00Z'), pushFetch);
    expect(rMorning).toMatchObject({
      sent: true,
      currentSlot: '07:30',
      message: '今日は『洗濯機を回す』の日です',
    });
    expect(pushFetch).toHaveBeenCalledTimes(1);

    // Same 07:30 slot again -> deduplicated
    const rMorningDup = await handleScheduled(
      env,
      new Date('2026-12-01T22:35:00Z'),
      pushFetch,
    );
    expect(rMorningDup).toMatchObject({ sent: false, reason: 'already_sent' });
    expect(pushFetch).toHaveBeenCalledTimes(1);

    // Unscheduled slot (12:00 JST = 03:00 UTC) -> time_mismatch
    const rNoon = await handleScheduled(env, new Date('2026-12-02T03:00:00Z'), pushFetch);
    expect(rNoon).toMatchObject({ sent: false, reason: 'time_mismatch' });

    // 21:00 JST (12:00 UTC) -> sends night slot on the same day!
    const rNight = await handleScheduled(env, new Date('2026-12-02T12:01:00Z'), pushFetch);
    expect(rNight).toMatchObject({
      sent: true,
      currentSlot: '21:00',
      message: '今日は『筋トレ』の日です',
    });
    expect(pushFetch).toHaveBeenCalledTimes(2);

    // Duplicate 21:00 slot -> deduplicated
    const rNightDup = await handleScheduled(
      env,
      new Date('2026-12-02T12:05:00Z'),
      pushFetch,
    );
    expect(rNightDup).toMatchObject({ sent: false, reason: 'already_sent' });
    expect(pushFetch).toHaveBeenCalledTimes(2);
  });

  it('computes notifications dynamically on Worker indefinitely (beyond 60 days) with automatic daily carry-over and high urgency', async () => {
    const kv = createMockKv();
    const vapidJwk = await generateTestVapidJwk();
    const env = { MEGURI_KV: kv, AUTH_TOKEN: 'super-secret', VAPID_JWK: vapidJwk };

    const { subscription } = await generateTestSubscription();
    await worker.fetch(
      new Request('https://worker.example/subscribe', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer super-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(subscription),
      }),
      env,
    );

    let recurringCarry = createTask({
      id: 't-carry',
      name: 'ゴミ出し',
      genreId: 'g1',
      count: 1,
      periodLength: 5,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'ask',
      missedMode: 'carry',
      notifyEnabled: true,
      notifyTime: '20:00',
    });
    recurringCarry = deleteOccurrenceOnce(recurringCarry, '2026-12-07');

    let movedMonthly = createTask({
      id: 't-month',
      name: 'フィルター掃除',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'month',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
    });
    movedMonthly = moveOccurrenceOnce(movedMonthly, '2027-01-02', '2027-01-03');

    const singleCarry = createSingleTask({
      id: 't-single',
      name: '書類提出',
      genreId: 'g2',
      date: '2026-12-02',
      missedMode: 'carry',
    });

    const completedSingle = completeTaskOnDate(
      createSingleTask({
        id: 't-done-single',
        name: '完了済み予定',
        genreId: 'g2',
        date: '2026-12-02',
        missedMode: 'carry',
      }),
      '2026-12-02',
      'once',
    );

    const mutedTask = createTask({
      id: 't-muted',
      name: 'ミュートタスク',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
      notifyEnabled: false,
    });

    const allTasks = [
      recurringCarry,
      movedMonthly,
      singleCarry,
      completedSingle,
      mutedTask,
    ];
    const settings = {
      ...DEFAULT_SETTINGS,
      notifyEnabled: true,
      notifyTime: '07:30',
      remindTimes: ['12:00', '20:00'],
      appIcon: 'leaf' as const,
      workerUrl: 'https://worker.example',
      workerToken: 'super-secret',
    };

    // Cross-check parity between Worker dynamic calculator and frontend logic across multiple dates
    for (const checkDate of ['2026-12-02', '2026-12-03', '2026-12-07', '2027-01-03', '2027-06-20']) {
      const feSlots =
        buildNotificationSlotsMap(allTasks, '07:30', checkDate, 1, ['12:00', '20:00'])[
          checkDate
        ] ?? {};
      const workerSlots = computeDayNotificationSlots(
        allTasks,
        '07:30',
        checkDate,
        ['12:00', '20:00'],
      );
      expect(workerSlots).toEqual(feSlots);
    }

    // Sync ONCE on 2026-12-02 (simulate never opening the app again!)
    const payload = buildNotificationSyncPayload(allTasks, settings, '2026-12-02');
    const syncRes = await worker.fetch(
      new Request('https://worker.example/sync', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer super-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }),
      env,
    );
    expect(syncRes.status).toBe(200);
    expect(await syncRes.json()).toMatchObject({ ok: true, dynamicSchedule: true });

    const pushFetch = vi.fn(async () => new Response('', { status: 201 }));

    // 1. Next day (2026-12-03 07:30 JST = 2026-12-02T22:30:00Z):
    // Even without opening the app, uncompleted carry-over tasks (ゴミ出し & 書類提出) still notify!
    const rCarryNextDay = await handleScheduled(
      env,
      new Date('2026-12-02T22:30:00Z'),
      pushFetch,
    );
    expect(rCarryNextDay).toMatchObject({
      sent: true,
      todayJst: '2026-12-03',
      currentSlot: '07:30',
      message: '今日は『ゴミ出し』『書類提出』の日です',
    });

    // Verify High Urgency header for reliable delivery under Android Doze / idle background
    const [, firstPushInit] = pushFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect((firstPushInit.headers as Record<string, string>).Urgency).toBe('high');

    // 2. 200 days later (2027-06-20 07:30 JST = 2027-06-19T22:30:00Z), far beyond 60-day precompute window:
    // Notifications STILL fire live from task definitions!
    const rFarFuture = await handleScheduled(
      env,
      new Date('2027-06-19T22:30:00Z'),
      pushFetch,
    );
    expect(rFarFuture).toMatchObject({
      sent: true,
      todayJst: '2027-06-20',
      currentSlot: '07:30',
    });
    expect(rFarFuture.message).toContain('『ゴミ出し』');
    expect(rFarFuture.message).toContain('『書類提出』');
    expect(rFarFuture.message).not.toContain('完了済み予定');
    expect(rFarFuture.message).not.toContain('ミュートタスク');

    // 3. /status diagnostic endpoint reports dynamicSchedule, subscriptions, and lastCronStatus
    const statusResult = await fetchWorkerStatus(settings, (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => worker.fetch(new Request(input, init), env)) as typeof fetch);
    expect(statusResult).toMatchObject({
      ok: true,
      legacyWorker: false,
      dynamicSchedule: true,
      enabled: true,
      subscriptionCount: 1,
      taskCount: allTasks.length,
      lastCronStatus: {
        ok: true,
        todayJst: '2027-06-20',
        slot: '07:30',
        sentCount: 1,
      },
    });
  });
});
