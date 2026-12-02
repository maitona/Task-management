/**
 * めぐり（Meguri）まとめ通知用 Cloudflare Worker
 *
 * 必要なバインディング・シークレット（ソースコードには一切記載しないこと）:
 * - KV Namespace: MEGURI_KV
 * - Secret:       AUTH_TOKEN (wrangler secret put AUTH_TOKEN で設定)
 * - Cron Trigger: every 15 minutes (0/15 * * * * -> * /15 * * * *)
 */

const SCHEDULE_KEY = 'schedule';
const LAST_SENT_DATE_KEY = 'lastSentDate';
const APP_URL = 'https://maitona.github.io/Task-management/';
const NTFY_ENDPOINT = 'https://ntfy.sh';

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

export async function publishToNtfy(
  { topic, title, message, click = APP_URL, ntfyToken = '' },
  fetchImpl = fetch,
) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
  };
  if (ntfyToken && typeof ntfyToken === 'string' && ntfyToken.trim().length > 0) {
    headers.Authorization = `Bearer ${ntfyToken.trim()}`;
  }

  const res = await fetchImpl(NTFY_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      topic,
      title,
      message,
      click,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`ntfy error (${res.status}): ${text}`);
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
  if (!schedule.ntfyTopic || typeof schedule.ntfyTopic !== 'string') {
    return { sent: false, reason: 'no_topic' };
  }

  const { date: todayJst, slot: currentSlot } = getJstDateAndSlot(now);
  if (schedule.notifyTime !== currentSlot) {
    return { sent: false, reason: 'time_mismatch', todayJst, currentSlot };
  }

  const message = schedule.days?.[todayJst];
  if (!message || typeof message !== 'string') {
    return { sent: false, reason: 'no_tasks_today', todayJst };
  }

  const lastSentDate = await env.MEGURI_KV.get(LAST_SENT_DATE_KEY);
  if (lastSentDate === todayJst) {
    return { sent: false, reason: 'already_sent', todayJst };
  }

  await publishToNtfy(
    {
      topic: schedule.ntfyTopic,
      title: 'めぐり',
      message,
      ntfyToken: env?.NTFY_TOKEN || '',
    },
    fetchImpl,
  );

  await env.MEGURI_KV.put(LAST_SENT_DATE_KEY, todayJst);
  return { sent: true, todayJst, message };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'meguri-notify' }, 200, origin);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method Not Allowed' }, 405, origin);
    }

    if (!isAuthorized(request, env)) {
      return jsonResponse({ error: 'Unauthorized' }, 401, origin);
    }

    if (url.pathname === '/sync') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
      }

      if (
        typeof body?.enabled !== 'boolean' ||
        typeof body?.notifyTime !== 'string' ||
        typeof body?.ntfyTopic !== 'string' ||
        typeof body?.days !== 'object' ||
        body.days === null
      ) {
        return jsonResponse({ error: 'Invalid sync payload' }, 400, origin);
      }

      await env.MEGURI_KV.put(SCHEDULE_KEY, JSON.stringify(body));
      return jsonResponse(
        { ok: true, dayCount: Object.keys(body.days).length },
        200,
        origin,
      );
    }

    if (url.pathname === '/test') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
      }

      const topic = typeof body?.ntfyTopic === 'string' ? body.ntfyTopic.trim() : '';
      const notifyTime =
        typeof body?.notifyTime === 'string' ? body.notifyTime : '07:30';
      if (!topic) {
        return jsonResponse({ error: 'ntfyTopic is required' }, 400, origin);
      }

      try {
        await publishToNtfy({
          topic,
          title: 'めぐり（テスト通知）',
          message: `テスト通知です！タスクがある日は ${notifyTime} にまとめ通知が届きます。`,
          ntfyToken: env?.NTFY_TOKEN || '',
        });
        return jsonResponse({ ok: true }, 200, origin);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : 'Failed to send to ntfy' },
          502,
          origin,
        );
      }
    }

    return jsonResponse({ error: 'Not Found' }, 404, origin);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(handleScheduled(env));
  },
};
