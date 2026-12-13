const events = ['home', 'play', 'copy', 'ski', 'board', 'flight', 'speed'];
const maxBytes = Math.max(...events.map(name => name.length));
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const empty = status => new Response(null, { status, headers });

async function readEvent(request) {
  // Count bytes even when Content-Length is missing or wrong. All names are ASCII.
  const length = request.headers.get('Content-Length');
  if (!request.body || (length !== null && Number(length) > maxBytes)) return;
  const reader = request.body.getReader();
  let name = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (name.length + value.byteLength > maxBytes) {
      await reader.cancel();
      return;
    }
    name += String.fromCharCode(...value);
  }
  if (length !== null && length !== String(name.length)) return;
  if (events.includes(name)) return name;
}

function authorized(header, token) {
  if (typeof token !== 'string' || !/^[!-~]{32,}$/.test(token)) return false;
  const encoder = new TextEncoder();
  const expected = encoder.encode('Bearer ' + token);
  const actual = encoder.encode(header || '');
  return actual.length === expected.length && crypto.subtle.timingSafeEqual(actual, expected);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/_counts') return env.ASSETS.fetch(request);
    if (url.href.includes('?')) return empty(400);
    const { method, headers } = request;
    const site = headers.get('Sec-Fetch-Site');
    const origin = headers.get('Origin');
    if ((site && site !== 'same-origin') || (origin && origin !== url.origin)) return empty(403);

    try {
      let name = '';
      if (method === 'POST') {
        if (!origin) return empty(403);
        if (headers.get('DNT') === '1' || headers.get('Sec-GPC') === '1') return empty(204);
        if (!/^text\/plain(?:\s*;\s*charset=utf-8)?$/i.test(headers.get('Content-Type'))) return empty(415);
        name = await readEvent(request);
        if (!name) return empty(400);
      } else if (method === 'GET') {
        if (!authorized(headers.get('Authorization'), env.COUNTS_TOKEN)) return empty(401);
      } else {
        return empty(405);
      }

      // The object receives no request headers, credentials or visitor metadata.
      return await env.COUNTS.getByName('daily').fetch('https://counts.internal/' + name, { method });
    } catch {
      return empty(503);
    }
  }
};

const retention = 30 * 86400000;
const day = ms => new Date(ms).toISOString().slice(0, 10);

export class DailyCounts {
  constructor(state) {
    this.storage = state.storage;
    this.sql = state.storage.sql;
    const columns = events.map(name => name + ' INTEGER NOT NULL DEFAULT 0');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, ${columns.join(', ')})`);
  }

  async fetch(request) {
    // On first access, apply the current retention window to existing rows
    // and replace any alarm scheduled under an older policy.
    if (!this.initialized) {
      await this.alarm();
      this.initialized = true;
    }
    const now = Date.now();
    if (request.method === 'GET') {
      const days = this.sql.exec('SELECT * FROM daily WHERE day > ? ORDER BY day', day(now - retention));
      return Response.json({ days: [...days] }, { headers });
    }

    const name = new URL(request.url).pathname.slice(1);
    // Only a fixed column name may appear in the atomic increment.
    if (request.method !== 'POST' || !events.includes(name)) return empty(400);
    this.sql.exec(`INSERT INTO daily (day, ${name}) VALUES (?, 1)
      ON CONFLICT(day) DO UPDATE SET ${name} = ${name} + 1`, day(now));
    const alarm = await this.storage.getAlarm();
    if (alarm === null || alarm > Date.parse(day(now)) + retention) await this.scheduleExpiry();
    return empty(204);
  }

  async scheduleExpiry() {
    const [oldest] = this.sql.exec('SELECT day FROM daily ORDER BY day LIMIT 1');
    if (oldest) await this.storage.setAlarm(Date.parse(oldest.day) + retention);
  }

  async alarm() {
    this.sql.exec('DELETE FROM daily WHERE day <= ?', day(Date.now() - retention));
    await this.scheduleExpiry();
  }
}
