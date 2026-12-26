import { reserve } from './admission.js';
import counts from './counts.js';
import { raceKey, roomForInvite, validKey } from '../src/race/rules.js';
export { DailyCounts } from './counts.js';
export { RaceRoom } from './room.js';

const reject = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/_race/')) return counts.fetch(request, env);
    if (env.MULTIPLAYER !== 'true') return reject(404);
    if (!env.RACES || !env.RACE_LIMIT || !env.RACE_CREATE_LIMIT) return reject(503);
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return reject(426);
    if (request.headers.get('Origin') !== url.origin || url.search) return reject(403);
    const key = url.pathname.slice('/_race/'.length);
    const create = key === 'new';
    if (!create && !validKey(key)) return reject(404);
    const address = request.headers.get('CF-Connecting-IP') || 'local';
    try {
      const limit = await env.RACE_LIMIT.limit({ key: (create ? 'host:' : 'join:') + address });
      if (!limit.success) return reject(429);
      // Reserve room capacity before allocating an object. Guests can still join.
      if (create && !(await env.RACE_CREATE_LIMIT.limit({ key: 'rooms' })).success) return reject(429);
    } catch {
      return reject(503);
    }
    let day;
    if (create) {
      const admission = await reserve(env);
      day = admission.day;
      const reason = admission.reason;
      if (reason) {
        // A failed HTTP upgrade exposes no reason to the browser.
        const pair = new WebSocketPair();
        pair[1].accept();
        pair[1].close(4001, reason);
        return new Response(null, { status: 101, webSocket: pair[0] });
      }
    }
    const code = create ? raceKey() : null;
    const room = create ? await roomForInvite(code) : key;
    const id = env.RACES.idFromName(room);
    // Never forward browser cookies, IP addresses or page URLs to a room.
    const exclude = request.headers.get('DNT') === '1' || request.headers.get('Sec-GPC') === '1';
    return env.RACES.get(id).fetch('https://race.internal/' + (create ? 'new/' + room : 'join'),
      { headers: { Upgrade: 'websocket', ...(exclude && { 'X-No-Counts': '1' }), ...(create && { 'X-Race-Invite': code, 'X-Budget-Day': day }) } });
  }
};
