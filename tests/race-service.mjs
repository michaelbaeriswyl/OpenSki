import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { roomForInvite } from '../src/race/rules.js';

// Only the room itself needs the Workers runtime. Test the real request handler.
const roomURL = new URL('../worker/room.js', import.meta.url).href;
const hook = registerHooks({
  load(url, context, next) {
    if (url === roomURL) return { format: 'module', source: 'export class RaceRoom {}', shortCircuit: true };
    return next(url, context);
  }
});
const { default: worker } = await import('../worker/index.js');
hook.deregister();

const config = path => JSON.parse(readFileSync(path, 'utf8'));
const solo = config('wrangler.jsonc'), example = config('wrangler.multiplayer.jsonc.example');
assert.equal(solo.main, './worker/counts.js');
assert.deepEqual(solo.assets.run_worker_first, ['/_counts']);
assert.equal(example.main, './worker/index.js');
assert.equal(example.vars.MULTIPLAYER, 'false');
assert.deepEqual(example.assets.run_worker_first, ['/_counts', '/_race/*']);
assert.deepEqual(example.migrations, [...solo.migrations, { tag: 'v2', new_sqlite_classes: ['RaceRoom'] }]);
assert.deepEqual(example.durable_objects.bindings, [
  ...solo.durable_objects.bindings, { name: 'RACES', class_name: 'RaceRoom' }
]);
assert.deepEqual(example.ratelimits.map(r => r.name), ['RACE_LIMIT', 'RACE_CREATE_LIMIT']);

const origin = 'https://openski.test';
const keys = [], calls = [];
const accept = { limit: async ({ key }) => { keys.push(key); return { success: true }; } };
const deny = { limit: async () => ({ success: false }) };
const env = {
  MULTIPLAYER: 'true', RACE_LIMIT: accept, RACE_CREATE_LIMIT: accept,
  COUNTS: { getByName: () => ({ fetch: async () => new Response(null, { status: 204, headers: { 'X-Budget-Day': '2026-01-01' } }) }) },
  ASSETS: { fetch: () => new Response('game') },
  RACES: {
    idFromName: name => name,
    get: id => ({ fetch: (url, { headers }) => {
      calls.push({ id, url, headers });
      return new Response(null, { status: 204 });
    } })
  }
};
const request = (path, overrides = {}, headers = {}) => worker.fetch(new Request(origin + path, {
  headers: { Origin: origin, Upgrade: 'websocket', 'CF-Connecting-IP': '192.0.2.1', ...headers }
}), { ...env, ...overrides });
const create = '/_race/new', join = '/_race/abcdefghijklmnop';
for (const MULTIPLAYER of [undefined, 'false', '1', true]) {
  for (const path of [create, join]) assert.equal((await request(path, { MULTIPLAYER })).status, 404);
  assert.equal(await (await request('/play', { MULTIPLAYER })).text(), 'game');
  assert.equal((await request('/_counts', { MULTIPLAYER })).status, 401);
}
for (const name of ['RACES', 'RACE_LIMIT', 'RACE_CREATE_LIMIT'])
  assert.equal((await request(create, { [name]: undefined })).status, 503);
assert.equal((await request(create, {}, { Origin: 'https://example.org' })).status, 403);
assert.equal((await request(create, {}, { Upgrade: '' })).status, 426);
assert.equal((await request('/_race/bad')).status, 404);
assert.equal((await request(create, { RACE_LIMIT: deny })).status, 429);
assert.equal((await request(join, { RACE_LIMIT: deny })).status, 429);
assert.equal((await request(create, { RACE_LIMIT: { limit: async () => { throw Error(); } } })).status, 503);
assert.deepEqual(keys, []);
assert.equal((await request(create, { RACE_CREATE_LIMIT: deny })).status, 429);
assert.deepEqual(calls, []);
assert.equal((await request(join, { RACE_CREATE_LIMIT: deny }, { DNT: '1' })).status, 204);
assert.deepEqual(calls[0], {
  id: 'abcdefghijklmnop', url: 'https://race.internal/join',
  headers: { Upgrade: 'websocket', 'X-No-Counts': '1' }
});
assert.equal((await request(create)).status, 204);
assert.deepEqual(keys, ['host:192.0.2.1', 'join:192.0.2.1', 'host:192.0.2.1', 'rooms']);
const host = calls[1];
assert.equal(host.id, await roomForInvite(host.headers['X-Race-Invite']));
assert.equal(host.url, 'https://race.internal/new/' + host.id);
console.log('Verified multiplayer defaults, service switch, counters and room admission limits.');
