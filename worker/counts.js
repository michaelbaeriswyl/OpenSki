const events = ['home', 'play', 'copy', 'ski', 'board', 'flight', 'speed'];
const sports = events.slice(3);
const sources = ['github','linkedin','instagram','facebook','reddit','youtube','x','search',
  'signal','whatsapp','email','direct','other','again'];
const accepted = new Set([...events, ...sports.flatMap(s => sources.map(src => s + ':' + src))]);
const diagnostic = /^perf:(?:load:[0-4]|frames:[0-4]:[0-3]|lost|failed)$/;
const maxBytes = Math.max('perf:frames:4:3'.length, ...Array.from(accepted, name => name.length));

function device(ua) {
  if (/iPhone|iPod/i.test(ua)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  if (/iPad/i.test(ua)) return 'ipad';
  if (/Macintosh|Windows|Linux|CrOS/i.test(ua)) return 'computer';
  return 'other';
}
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
  if (accepted.has(name) || diagnostic.test(name)) return name;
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
        if (!name.startsWith('perf:') && name.includes(':') && !name.endsWith(':again')) {
          const code = request.cf?.country;
          name += ':' + (/^[A-Z]{2}$/.test(code) ? code : 'XX') + ':' + device(headers.get('User-Agent') || '');
        }
      } else if (method === 'GET') {
        if (!authorized(headers.get('Authorization'), env.COUNTS_TOKEN)) return empty(401);
      } else {
        return empty(405);
      }

      // Only bounded categories reach storage. Drop headers, addresses and credentials.
      return await env.COUNTS.getByName('daily').fetch('https://counts.internal/' + name, { method });
    } catch {
      return empty(503);
    }
  }
};

const retention = 30 * 86400000;
const day = ms => new Date(ms).toISOString().slice(0, 10);

export class DailyCounts {
  constructor(state, env) {
    this.limit = Number(env?.RACE_DAILY_BUDGET);
    if (!Number.isSafeInteger(this.limit) || this.limit < 1) this.limit = 0;
    this.storage = state.storage;
    this.sql = state.storage.sql;
    // One operational total, independent of optional player statistics.
    if (this.limit) this.sql.exec('CREATE TABLE IF NOT EXISTS capacity (id INTEGER PRIMARY KEY, day TEXT, used INTEGER, rooms INTEGER)');
    const columns = events.map(name => name + ' INTEGER NOT NULL DEFAULT 0');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS breakdown (
      day TEXT, kind TEXT, label TEXT, n INTEGER NOT NULL,
      PRIMARY KEY(day, kind, label))`);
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
    const url = new URL(request.url);
    if (url.search || url.hash || request.body) return empty(400);
    // Internal only. No await between reading the counter and reserving space.
    // Expired capacity is replaced on the next write, even after a restart.
    const today = day(now);
    const usage = () => [...this.sql.exec('SELECT used,rooms FROM capacity WHERE id=1 AND day=?', today)][0]
      ?? { used: 0, rooms: 0 };
    // Leave room for a full eight-rider race even when many hosts arrive at once.
    const margin = 2700;
    const charge = /^\/capacity\/(open|[1-9]\d{0,7})(?:\/(\d{4}-\d{2}-\d{2}))?$/.exec(url.pathname);
    if (charge && request.method === 'POST') {
      if (!this.limit) return empty(503);
      let { used, rooms } = usage();
      if (charge[1] === 'open') {
        if (used + 50 + (rooms + 1) * margin > this.limit) return empty(429);
        used += 50;
        rooms++;
      } else {
        used += Number(charge[1]);
        // A room crossing midnight must never release another day's reservation.
        if (charge[2] === today && rooms) rooms--;
      }
      this.sql.exec('INSERT OR REPLACE INTO capacity (id,day,used,rooms) VALUES (1,?,?,?)', today, used, rooms);
      return new Response(null, { status: 204, headers: { 'X-Budget-Day': today } });
    }
    if (request.method === 'GET' && url.pathname === '/') {
      const budget = this.limit ? { day: today, ...usage(), margin, limit: this.limit } : undefined;
      const days = this.sql.exec('SELECT * FROM daily WHERE day > ? ORDER BY day', day(now - retention));
      const breakdowns = [...this.sql.exec('SELECT * FROM breakdown WHERE day > ? ORDER BY day, kind, label', day(now - retention))];
      // Older readers expect only play and race groups in breakdowns.
      const performance = breakdowns.filter(row => row.kind.startsWith('perf:'));
      const activity = breakdowns.filter(row => !row.kind.startsWith('perf:'));
      return Response.json({ days: [...days], budget, ...(activity.length ? {breakdowns:activity} : {}),
        ...(performance.length ? {performance} : {}) }, { headers });
    }

    if (request.method !== 'POST') return empty(400);
    // Only race rooms send these paths. The public event list stays separate.
    const race = /^\/multiplayer\/(rooms|joins|ski|board|starts|finishes|rematches)(?:\/([1-8]))?$/.exec(url.pathname);
    const event = url.pathname.slice(1);
    const metric = diagnostic.test(event);
    const parts = event.split(':');
    const [name, source, country, platform] = parts;
    const totals = [];
    if (metric) {
      const [, kind, bucket, stalls] = parts;
      if (kind === 'frames') totals.push(['perf:fps',bucket], ['perf:stalls',stalls]);
      else if (kind === 'load') totals.push(['perf:load',bucket]);
      else totals.push(['perf:error',kind]);
    } else if (race) {
      if (race[2] && race[1] !== 'starts') return empty(400);
      totals.push(['multiplayer', race[1], Number(race[2] ?? 1)]);
    } else if (!events.includes(name)) return empty(400);
    else if (parts.length > 1) {
      if (!sports.includes(name) || !sources.includes(source)) return empty(400);
      if (source === 'again') {
        if (parts.length !== 2) return empty(400);
        totals.push(['repeat', name]);
      } else {
        if (parts.length !== 4 || !/^[A-Z]{2}$/.test(country) ||
            !['iphone','android','ipad','computer','other'].includes(platform)) return empty(400);
        totals.push(['first',name], ['country',country], ['device',platform], ['source',source]);
      }
    }
    // Separate counters, never one row per session. Keep all writes synchronous.
    // The daily row drives expiry even on days with only race or performance events.
    if (race || metric) this.sql.exec('INSERT INTO daily (day) VALUES (?) ON CONFLICT(day) DO NOTHING', day(now));
    else this.sql.exec(`INSERT INTO daily (day, ${name}) VALUES (?, 1)
      ON CONFLICT(day) DO UPDATE SET ${name} = ${name} + 1`, day(now));
    for (const [kind, label, n = 1] of totals) {
      this.sql.exec(`INSERT INTO breakdown (day,kind,label,n) VALUES (?,?,?,?)
        ON CONFLICT(day,kind,label) DO UPDATE SET n = n + excluded.n`, day(now), kind, label, n);
    }
    const alarm = await this.storage.getAlarm();
    if (alarm === null || alarm > Date.parse(day(now)) + retention) await this.scheduleExpiry();
    return empty(204);
  }

  async scheduleExpiry() {
    const [oldest] = this.sql.exec('SELECT day FROM daily ORDER BY day LIMIT 1');
    if (oldest) await this.storage.setAlarm(Date.parse(oldest.day) + retention);
  }

  async alarm() {
    const cutoff = day(Date.now() - retention);
    if (this.limit) this.sql.exec('DELETE FROM capacity WHERE day <= ?', cutoff);
    this.sql.exec('DELETE FROM breakdown WHERE day <= ?', cutoff);
    this.sql.exec('DELETE FROM daily WHERE day <= ?', cutoff);
    await this.scheduleExpiry();
  }
}
