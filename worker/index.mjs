/**
 * めぐり（Meguri）まとめ通知用 Cloudflare Worker（Web Push 対応・無期限動的スケジュール）
 *
 * 必要なバインディング・シークレット（ソースコードには一切記載しないこと）:
 * - KV Namespace: MEGURI_KV
 * - Secret:       AUTH_TOKEN  (アプリとの認証用トークン)
 * - Secret:       VAPID_JWK   (node generate-vapid.mjs | npx wrangler secret put VAPID_JWK)
 * - Cron Trigger: 15分おき (wrangler.toml)
 */

import { computeDayNotificationSlots } from './schedule.mjs';
import { sendWebPushNotification, vapidPublicKeyFromJwk } from './webpush.mjs';

const SCHEDULE_KEY = 'schedule';
const SUBSCRIPTIONS_KEY = 'subscriptions';
const LAST_SENT_DATE_KEY = 'lastSentDate';
const LAST_SENT_SLOTS_KEY = 'lastSentSlots';
const LAST_CRON_STATUS_KEY = 'lastCronStatus';
const APP_URL = 'https://maitona.github.io/Task-management/';

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(body, status = 200, origin = '*') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(origin),
    },
  });
}

function resolveNotificationIconPath(appIcon) {
  if (appIcon === 'leaf') return './icon-leaf-192.png';
  if (appIcon === 'wave') return './icon-wave-192.png';
  return './pwa-192x192.png';
}

export function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

/**
 * Converts a Date to JST (UTC+9) date string (YYYY-MM-DD) and 15-minute slot (HH:MM).
 */
export function getJstDateAndSlot(now = new Date()) {
  const jstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const jst = new Date(jstMs);

  const year = String(jst.getUTCFullYear()).padStart(4, '0');
  const month = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(jst.getUTCDate()).padStart(2, '0');
  const hours = String(jst.getUTCHours()).padStart(2, '0');
  const flooredMin = Math.floor(jst.getUTCMinutes() / 15) * 15;
  const minutes = String(flooredMin).padStart(2, '0');

  return {
    date: `${year}-${month}-${day}`,
    slot: `${hours}:${minutes}`,
  };
}

function isAuthorized(request, env) {
  const expected = env?.AUTH_TOKEN;
  if (!expected || typeof expected !== 'string') {
    return false;
  }
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Bearer ')) {
    return false;
  }
  const provided = header.slice('Bearer '.length).trim();
  return constantTimeEqual(provided, expected);
}

async function loadSubscriptions(env) {
  const raw = await env.MEGURI_KV.get(SUBSCRIPTIONS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveSubscriptions(env, subs) {
  await env.MEGURI_KV.put(SUBSCRIPTIONS_KEY, JSON.stringify(subs));
}

async function loadSchedule(env) {
  const raw = await env.MEGURI_KV.get(SCHEDULE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function loadLastCronStatus(env) {
  const raw = await env.MEGURI_KV.get(LAST_CRON_STATUS_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function saveLastCronStatus(env, statusObj) {
  try {
    await env.MEGURI_KV.put(LAST_CRON_STATUS_KEY, JSON.stringify(statusObj));
  } catch {
    // Non-fatal diagnostic write
  }
}

function isValidSubscription(sub) {
  return (
    sub &&
    typeof sub.endpoint === 'string' &&
    sub.endpoint.startsWith('https://') &&
    sub.keys &&
    typeof sub.keys.p256dh === 'string' &&
    typeof sub.keys.auth === 'string'
  );
}

async function broadcastWebPush(env, payloadObj, fetchImpl = fetch) {
  if (!env?.VAPID_JWK) {
    return {
      ok: false,
      sentCount: 0,
      error: 'Worker に VAPID_JWK シークレットが設定されていません。',
    };
  }

  const subs = await loadSubscriptions(env);
  if (subs.length === 0) {
    return {
      ok: false,
      sentCount: 0,
      error: '通知を受け取る端末が登録されていません。「この端末で通知を有効化」を先に押してください。',
    };
  }

  const kept = [];
  let sentCount = 0;
  let lastError = null;

  for (const sub of subs) {
    const res = await sendWebPushNotification(sub, payloadObj, env.VAPID_JWK, fetchImpl);
    if (res.ok) {
      sentCount++;
      kept.push(sub);
    } else if (!res.gone) {
      // Keep subscription on transient errors (429 / 5xx / network); prune only on 404/410 Gone
      kept.push(sub);
      lastError = res.error;
    } else {
      lastError = res.error;
    }
  }

  if (kept.length !== subs.length) {
    await saveSubscriptions(env, kept);
  }

  if (sentCount === 0) {
    return {
      ok: false,
      sentCount: 0,
      error: lastError || '通知の送信に失敗しました。端末の通知登録をやり直してください。',
    };
  }

  return { ok: true, sentCount };
}

async function loadTodaySentSlots(env, todayJst) {
  const raw = await env.MEGURI_KV.get(LAST_SENT_SLOTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const prefix = `${todayJst}@`;
    return parsed.filter((item) => typeof item === 'string' && item.startsWith(prefix));
  } catch {
    return [];
  }
}

export async function handleScheduled(env, now = new Date(), fetchImpl = fetch) {
  const raw = await env.MEGURI_KV.get(SCHEDULE_KEY);
  if (!raw) {
    return { sent: false, reason: 'no_schedule' };
  }

  let schedule;
  try {
    schedule = JSON.parse(raw);
  } catch {
    return { sent: false, reason: 'invalid_schedule' };
  }

  if (!schedule.enabled) {
    return { sent: false, reason: 'disabled' };
  }

  const { date: todayJst, slot: currentSlot } = getJstDateAndSlot(now);
  const hasDynamicTasks = Array.isArray(schedule.tasks);
  const hasSlots =
    schedule.slots &&
    typeof schedule.slots === 'object' &&
    !Array.isArray(schedule.slots);

  let message = null;

  if (hasDynamicTasks) {
    // Dynamic live calculation: works indefinitely without reopening the app and carries over missed tasks automatically
    const daySlots = computeDayNotificationSlots(
      schedule.tasks,
      schedule.notifyTime,
      todayJst,
      schedule.remindTimes ?? [],
    );
    if (Object.keys(daySlots).length === 0) {
      return { sent: false, reason: 'no_tasks_today', todayJst, currentSlot };
    }
    message = daySlots[currentSlot];
    if (!message || typeof message !== 'string') {
      return { sent: false, reason: 'time_mismatch', todayJst, currentSlot };
    }
  } else if (hasSlots) {
    const daySlots = schedule.slots[todayJst];
    if (!daySlots || typeof daySlots !== 'object' || Object.keys(daySlots).length === 0) {
      return { sent: false, reason: 'no_tasks_today', todayJst, currentSlot };
    }
    message = daySlots[currentSlot];
    if (!message || typeof message !== 'string') {
      return { sent: false, reason: 'time_mismatch', todayJst, currentSlot };
    }
  } else {
    // Legacy payload fallback (single global notifyTime + days map)
    if (schedule.notifyTime !== currentSlot) {
      return { sent: false, reason: 'time_mismatch', todayJst, currentSlot };
    }
    message = schedule.days?.[todayJst];
    if (!message || typeof message !== 'string') {
      return { sent: false, reason: 'no_tasks_today', todayJst };
    }
  }

  const slotKey = `${todayJst}@${currentSlot}`;
  const todaySentSlots = await loadTodaySentSlots(env, todayJst);
  if (todaySentSlots.includes(slotKey)) {
    return { sent: false, reason: 'already_sent', todayJst, currentSlot };
  }

  if (!hasDynamicTasks && !hasSlots) {
    const lastSentDate = await env.MEGURI_KV.get(LAST_SENT_DATE_KEY);
    if (lastSentDate === todayJst) {
      return { sent: false, reason: 'already_sent', todayJst, currentSlot };
    }
  }

  const pushRes = await broadcastWebPush(
    env,
    {
      title: 'めぐり',
      body: message,
      url: APP_URL,
      tag: `meguri-${todayJst}-${currentSlot}`,
      icon: resolveNotificationIconPath(schedule.appIcon),
    },
    fetchImpl,
  );

  if (!pushRes.ok) {
    await saveLastCronStatus(env, {
      ok: false,
      at: now.toISOString(),
      todayJst,
      slot: currentSlot,
      error: pushRes.error,
    });
    return { sent: false, reason: 'push_failed', error: pushRes.error };
  }

  const nextSentSlots = [...todaySentSlots, slotKey];
  await env.MEGURI_KV.put(LAST_SENT_SLOTS_KEY, JSON.stringify(nextSentSlots));
  if (!hasDynamicTasks && !hasSlots) {
    await env.MEGURI_KV.put(LAST_SENT_DATE_KEY, todayJst);
  }
  await saveLastCronStatus(env, {
    ok: true,
    at: now.toISOString(),
    todayJst,
    slot: currentSlot,
    sentCount: pushRes.sentCount,
  });
  return { sent: true, todayJst, currentSlot, message, sentCount: pushRes.sentCount };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse(
        { ok: true, service: 'meguri-notify', mode: 'web-push-dynamic' },
        200,
        origin,
      );
    }

    if (!isAuthorized(request, env)) {
      return jsonResponse({ error: 'Unauthorized' }, 401, origin);
    }

    if (request.method === 'GET' && url.pathname === '/status') {
      const [schedule, subs, lastCronStatus] = await Promise.all([
        loadSchedule(env),
        loadSubscriptions(env),
        loadLastCronStatus(env),
      ]);
      return jsonResponse(
        {
          ok: true,
          dynamicSchedule: Array.isArray(schedule?.tasks),
          enabled: Boolean(schedule?.enabled),
          notifyTime: typeof schedule?.notifyTime === 'string' ? schedule.notifyTime : null,
          remindCount: Array.isArray(schedule?.remindTimes) ? schedule.remindTimes.length : 0,
          taskCount: Array.isArray(schedule?.tasks) ? schedule.tasks.length : 0,
          subscriptionCount: subs.length,
          updatedAt: typeof schedule?.updatedAt === 'string' ? schedule.updatedAt : null,
          lastCronStatus,
        },
        200,
        origin,
      );
    }

    if (request.method === 'GET' && url.pathname === '/vapid-public-key') {
      if (!env?.VAPID_JWK) {
        return jsonResponse(
          { error: 'Worker に VAPID_JWK シークレットが設定されていません。' },
          500,
          origin,
        );
      }
      try {
        const publicKey = vapidPublicKeyFromJwk(env.VAPID_JWK);
        const subs = await loadSubscriptions(env);
        return jsonResponse(
          { ok: true, publicKey, subscriptionCount: subs.length },
          200,
          origin,
        );
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : 'Invalid VAPID_JWK' },
          500,
          origin,
        );
      }
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method Not Allowed' }, 405, origin);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
    }

    if (url.pathname === '/subscribe') {
      if (!isValidSubscription(body)) {
        return jsonResponse({ error: 'Invalid PushSubscription' }, 400, origin);
      }
      const subs = await loadSubscriptions(env);
      const filtered = subs.filter((s) => s.endpoint !== body.endpoint);
      filtered.push({
        endpoint: body.endpoint,
        keys: {
          p256dh: body.keys.p256dh,
          auth: body.keys.auth,
        },
        updatedAt: new Date().toISOString(),
      });
      await saveSubscriptions(env, filtered);
      return jsonResponse(
        { ok: true, subscriptionCount: filtered.length },
        200,
        origin,
      );
    }

    if (url.pathname === '/unsubscribe') {
      const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : '';
      const subs = await loadSubscriptions(env);
      const filtered = subs.filter((s) => s.endpoint !== endpoint);
      await saveSubscriptions(env, filtered);
      return jsonResponse(
        { ok: true, subscriptionCount: filtered.length },
        200,
        origin,
      );
    }

    if (url.pathname === '/sync') {
      if (
        typeof body?.enabled !== 'boolean' ||
        typeof body?.notifyTime !== 'string' ||
        typeof body?.days !== 'object' ||
        body.days === null ||
        (body.slots !== undefined &&
          (typeof body.slots !== 'object' || body.slots === null || Array.isArray(body.slots))) ||
        (body.tasks !== undefined && !Array.isArray(body.tasks)) ||
        (body.remindTimes !== undefined && !Array.isArray(body.remindTimes))
      ) {
        return jsonResponse({ error: 'Invalid sync payload' }, 400, origin);
      }

      await env.MEGURI_KV.put(SCHEDULE_KEY, JSON.stringify(body));
      const dynamicSchedule = Array.isArray(body.tasks);
      const dayCount =
        body.slots && typeof body.slots === 'object'
          ? Object.keys(body.slots).length
          : Object.keys(body.days).length;
      return jsonResponse({ ok: true, dayCount, dynamicSchedule }, 200, origin);
    }

    if (url.pathname === '/test') {
      const notifyTime =
        typeof body?.notifyTime === 'string' ? body.notifyTime : '07:30';
      const schedule = await loadSchedule(env);
      const pushRes = await broadcastWebPush(env, {
        title: 'めぐり（テスト通知）',
        body: `テスト通知です！タスクがある日は ${notifyTime} にまとめ通知が届きます。`,
        url: APP_URL,
        icon: resolveNotificationIconPath(body?.appIcon ?? schedule?.appIcon),
      });

      if (!pushRes.ok) {
        return jsonResponse({ error: pushRes.error }, 502, origin);
      }
      return jsonResponse({ ok: true, sentCount: pushRes.sentCount }, 200, origin);
    }

    return jsonResponse({ error: 'Not Found' }, 404, origin);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(handleScheduled(env));
  },
};
