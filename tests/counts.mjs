import assert from 'node:assert/strict';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import worker, { DailyCounts } from '../worker/counts.js';

import { report as loadReport } from '../tools/counts.mjs';

const origin = 'https://openski.test';
const token = randomBytes(32).toString('hex');
const auth = { Authorization: 'Bearer ' + token };
const zero = { home: 0, play: 0, copy: 0, ski: 0, board: 0, flight: 0, speed: 0 };

// Use real SQLite and adapt the Workers APIs that Node 24 lacks.
crypto.subtle.timingSafeEqual ??= timingSafeEqual;
function fixture(t, settings) {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-31T23:59:59Z'));
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  let alarm = null;
  const storage = {
    sql: { exec: (sql, ...args) => db.prepare(sql).all(...args) },
    getAlarm: () => alarm,
    setAlarm: time => { alarm = time }
  };
  const object = new DailyCounts({ storage }, settings);
  const forwarded = [];
  const env = {
    ASSETS: { fetch: request => new Response(request.url) },
    COUNTS_TOKEN: token,
    COUNTS: { getByName: name => ({
      fetch(url, init) {
        const request = new Request(url, init);
        forwarded.push({ name, request });
        return object.fetch(request);
      }
    }) }
  };
  async function send(init, path = '/_counts') {
    const request = new Request(origin + path, init);
    request.cf = {country:'CH'};
    const response = await worker.fetch(request, env);
    if (path.split('?')[0] === '/_counts') {
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      assert.equal(response.headers.get('Set-Cookie'), null);
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    }
    return response;
  }
  const post = (body, headers, path) => send({
    method: 'POST', body, duplex: 'half', headers: { origin, 'Content-Type': 'text/plain', ...headers }
  }, path);
  const report = async () => (await send({ headers: auth })).json();
  async function expire() {
    assert.equal(alarm, Date.now());
    alarm = null;
    await object.alarm();
  }
  return { env, forwarded, post, send, report, expire, storage };
}

test('only the exact endpoint handles counts', async t => {
  const { send, post, forwarded } = fixture(t);
  for (const path of ['/', '/play', '/_counts/']) {
    assert.equal(await (await send({}, path)).text(), origin + path);
  }
  assert.equal((await send({ method: 'OPTIONS' })).status, 405);
  assert.equal((await send({ headers: auth }, '/_counts?token=x')).status, 400);
  assert.equal((await post('play', {}, '/_counts?')).status, 400);
  assert.equal(forwarded.length, 0);
});

test('rejects cross-site requests, malformed events and oversize streams before storage', async t => {
  const { send, post, forwarded } = fixture(t);
  assert.equal((await send({ method: 'POST', body: 'ski' })).status, 403);
  for (const headers of [{ origin: 'null' }, { origin: origin + '.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await post('play', headers)).status, 403);
  }
  assert.equal((await post('play', { 'Content-Type': 'application/json' })).status, 415);
  for (const body of ['', 'Ski', 'ski\n', 'ski ', 'run', 'ski=1', 'ski\0', '\ufeffski', 'home,play']) {
    assert.equal((await post(body)).status, 400);
  }
  assert.equal((await post('ski', { 'Content-Length': '5' })).status, 400);
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(4)) },
    cancel() { cancelled = true }
  });
  assert.equal((await post(stream)).status, 400);
  assert.ok(cancelled);
  assert.equal(forwarded.length, 0);
});

test('respects browser privacy preferences before storage', async t => {
  const { post, forwarded } = fixture(t);
  for (const header of ['DNT', 'Sec-GPC']) {
    assert.equal((await post('ski', { [header]: '1' })).status, 204);
  }
  assert.equal(forwarded.length, 0);
});

test('reports require a configured, matching bearer secret', async t => {
  const { send, env, forwarded } = fixture(t);
  for (const Authorization of ['', 'Basic ' + token, 'Bearer ' + 'x'.repeat(token.length)]) {
    assert.equal((await send({ headers: { Authorization } })).status, 401);
  }
  for (const secret of [undefined, '', 'weak']) {
    env.COUNTS_TOKEN = secret;
    assert.equal((await send({ headers: { Authorization: 'Bearer ' + secret } })).status, 401);
  }
  assert.equal(forwarded.length, 0);
});

test('all events increment one UTC row without forwarding user data', async t => {
  const { post, report, forwarded } = fixture(t);
  assert.deepEqual(await report(), { days: [] });
  const names = [...Object.keys(zero), ...Array(25).fill('ski')];
  await Promise.all(names.map(async name => {
    const result = await post(name, {
      'Content-Type': 'text/plain;charset=UTF-8', Cookie: 'private', Referer: origin + '/private'
    });
    assert.equal(result.status, 204);
  }));
  assert.deepEqual(await report(), { days: [
    { day: '2026-12-31', home: 1, play: 1, copy: 1, ski: 26, board: 1, flight: 1, speed: 1 }
  ] });
  for (const { name, request } of forwarded) {
    assert.equal(name, 'daily');
    assert.deepEqual([...request.headers], []);
    assert.equal(request.body, null);
    assert.ok(['/', ...Object.keys(zero).map(key => '/' + key)].includes(new URL(request.url).pathname));
  }
});

test('only internal race messages can add bounded multiplayer totals', async t => {
  const { env, post, forwarded, report } = fixture(t);
  for (const body of ['rooms', 'joins', 'starts', 'finishes', 'rematches', 'multiplayer/ski',
    'multiplayer/board', '/multiplayer/rooms', 'multiplayer:starts', 'multiplayer/starts/8'])
    assert.equal((await post(body)).status, 400);
  assert.equal(forwarded.length, 0);
  const daily = env.COUNTS.getByName('daily');
  const path = 'https://counts.internal/multiplayer/';
  for (const label of ['', 'flight', 'ski/2', 'joins/1', 'starts/0', 'starts/9', 'starts/02',
    'starts/-1', 'starts/1.5', 'starts/', 'starts/2/extra', 'rooms?name=private', 'rooms:again'])
    assert.equal((await daily.fetch(path + label, { method: 'POST' })).status, 400);
  assert.equal((await daily.fetch(path + 'joins')).status, 400);
  assert.equal((await daily.fetch(path + 'joins', { method: 'POST', body: 'private' })).status, 400);
  assert.deepEqual(await report(), { days: [] });
});

test('multiplayer breaks down by day without changing solo totals and expires after 30 days', async t => {
  const { env, post, report, expire, storage } = fixture(t);
  const daily = env.COUNTS.getByName('daily');
  const add = label => daily.fetch('https://counts.internal/multiplayer/' + label, { method: 'POST' });
  for (const label of ['rooms', 'joins', 'ski', 'board', 'starts/8', 'starts/1', 'starts',
    'finishes', 'finishes', 'rematches']) assert.equal((await add(label)).status, 204);
  const day = '2026-12-31';
  assert.deepEqual(await report(), {
    days: [{ day, ...zero }],
    breakdowns: Object.entries({ board:1, finishes:2, joins:1, rematches:1, rooms:1, ski:1, starts:10 })
      .map(([label, n]) => ({ day, kind: 'multiplayer', label, n }))
  });
  assert.equal(storage.getAlarm(), Date.parse('2027-01-30'));
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-01'));
  await post('ski');
  await add('ski');
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-30'));
  await expire();
  assert.deepEqual(await report(), {
    days: [{ day: '2027-01-01', ...zero, ski: 1 }],
    breakdowns: [{ day: '2027-01-01', kind: 'multiplayer', label: 'ski', n: 1 }]
  });
  assert.equal(storage.sql.exec('SELECT * FROM breakdown').length, 1);
});

test('one tab counts a new session after 30 minutes and sends only known source labels', async t => {
  const { count } = await import('../src/app/count.js');
  const tab = new Map(), bodies = [];
  const fake = {
    location: {origin:'https://www.openski.dev',search:'?utm_source=private'},
    document: {referrer:'https://github.com/example?email=private'},
    navigator: {onLine:true}, localStorage: {getItem:()=>null},
    sessionStorage: {getItem:k=>tab.get(k),setItem:(k,v)=>tab.set(k,v)},
    fetch: async (_,opts) => bodies.push(opts.body)
  };
  for (const [key,value] of Object.entries(fake)) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{ if(old) Object.defineProperty(globalThis,key,old); else delete globalThis[key] });
  }
  const clock = t.mock.method(Date,'now',()=>1000);
  await count('home');
  fake.location.search = '';
  fake.document.referrer = fake.location.origin;
  await count('play');
  await count('ski');
  clock.mock.mockImplementation(()=>1000 + 1799999);
  await count('ski');
  clock.mock.mockImplementation(()=>1000 + 1799999 + 1800000);
  await count('board');
  assert.deepEqual(bodies,['home','play','ski:github','ski:again','board:direct']);
  assert.doesNotMatch(JSON.stringify([...tab]),/private|example|https/);
});

test('sessions produce independent totals and expire with runs', async t => {
  const { post, report, forwarded, expire, storage } = fixture(t);
  for (const body of ['ski:', 'ski:test', 'home:github', 'ski:github:US', 'ski:github?email', 'play:again'])
    assert.equal((await post(body)).status, 400);
  const headers = {'User-Agent':'iPhone private', 'CF-IPCountry':'US', 'Cookie':'private',
    'Referer':origin+'/private', 'CF-Connecting-IP':'192.0.2.1'};
  for (const body of ['ski:github','ski:github','board:again','speed'])
    assert.equal((await post(body,headers)).status,204);
  for (const { request } of forwarded) {
    assert.deepEqual([...request.headers], []);
    assert.doesNotMatch(request.url,/private|192\.0/);
  }
  assert.deepEqual(await report(), {
    days:[{day:'2026-12-31', ...zero, ski:2, board:1, speed:1}],
    breakdowns:[['country','CH',2],['device','iphone',2],['first','ski',2],['repeat','board',1],['source','github',2]]
      .map(([kind,label,n])=>({day:'2026-12-31',kind,label,n}))
  });
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-30'));
  await expire();
  assert.equal(storage.sql.exec('SELECT * FROM breakdown').length,0);
  assert.deepEqual(await report(),{days:[]});
});

test('performance buckets are independent, respect privacy and expire without runs', async t => {
  const { post, report, forwarded, expire, storage } = fixture(t);
  for (const body of ['perf:load:5','perf:load:01','perf:frames:3:4','perf:fps:0','perf:lost:x','perf:failed\n'])
    assert.equal((await post(body)).status,400);
  assert.equal((await post('perf:failed',{origin:'null'})).status,403);
  for (const header of ['DNT','Sec-GPC'])
    assert.equal((await post('perf:lost',{[header]:'1'})).status,204);
  assert.equal(forwarded.length,0);
  const events = ['perf:lost','perf:failed','perf:load:2','perf:frames:4:0','perf:frames:4:2'];
  for (const body of events)
    assert.equal((await post(body,{'User-Agent':'iPhone',Cookie:'private',Referer:origin+'/private'})).status,204);
  assert.deepEqual(forwarded.map(({request}) => {
    assert.deepEqual([...request.headers],[]);
    return new URL(request.url).pathname.slice(1);
  }),events);
  const day = '2026-12-31';
  assert.deepEqual(await report(),{
    days:[{day,...zero}],
    performance:[['error','failed',1],['error','lost',1],['fps','4',2],['load','2',1],['stalls','0',1],['stalls','2',1]]
      .map(([kind,label,n]) => ({day,kind:'perf:'+kind,label,n}))
  });
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-30'));
  await expire();
  assert.equal(storage.sql.exec('SELECT * FROM breakdown').length,0);
  assert.deepEqual(await report(),{days:[]});
});

test('a counter with an older alarm adopts the shorter window on first use', async t => {
  const { storage, report } = fixture(t);
  storage.sql.exec("INSERT INTO daily (day, ski) VALUES ('2026-12-01', 1), ('2026-12-02', 2)");
  storage.setAlarm(Date.parse('2027-03-01'));
  assert.deepEqual((await report()).days, [{ day:'2026-12-02', ...zero, ski:2 }]);
  assert.equal(storage.sql.exec('SELECT * FROM daily').length, 1);
  assert.equal(storage.getAlarm(), Date.parse('2027-01-01'));
});

test('a new count replaces a stale alarm after all old rows expire', async t => {
  const { storage, post, expire } = fixture(t);
  storage.sql.exec("INSERT INTO daily (day, play) VALUES ('2026-11-30', 1)");
  storage.setAlarm(Date.parse('2027-02-28'));
  assert.equal((await post('home')).status, 204);
  assert.equal(storage.sql.exec('SELECT * FROM daily').length, 1);
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-30'));
  await expire();
  assert.equal(storage.sql.exec('SELECT * FROM daily').length, 0);
});

test('expires each UTC day after 30 days even without new traffic', async t => {
  const { post, report, expire, storage } = fixture(t);
  await post('play');
  const first = { day: '2026-12-31', ...zero, play: 1 };
  const second = { day: '2027-01-01', ...zero, copy: 1 };
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-01'));
  await post('copy');
  assert.deepEqual(await report(), { days: [first, second] });
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-29T23:59:59Z'));
  assert.deepEqual(await report(), { days: [first, second] });
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-30'));
  assert.deepEqual(await report(), { days: [second] });
  await expire();
  assert.equal(storage.sql.exec('SELECT * FROM daily').length, 1);
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-31'));
  await expire();
  assert.equal(storage.sql.exec('SELECT * FROM daily').length, 0);
  assert.equal(storage.getAlarm(), null);
});

test('private report totals only the approved fields and refuses redirects', async t => {
  const { send, post } = fixture(t);
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(url, 'https://www.openski.dev/_counts');
    assert.equal(options.redirect, 'error');
    return send(options);
  });
  await assert.rejects(loadReport(''), /Set COUNTS_TOKEN/);
  await assert.rejects(loadReport('0'.repeat(32)), /401/);
  await post('ski');
  await post('flight');
  t.mock.method(Date, 'now', () => Date.parse('2027-01-01T00:01:00Z'));
  await post('ski');
  const rows = await loadReport(token);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.at(-1), {UTC:'Total', Home:0, Game:0, Copies:0, Ski:2, Snowboard:0, Paraglide:1, 'Speed Flyer':0});
});

test('concurrent hosts reserve capacity and only their own UTC day can release it', async t => {
  const { report, env, post } = fixture(t, { RACE_DAILY_BUDGET: '3000' });
  const write = async path => (await env.COUNTS.getByName('daily').fetch(
    'https://counts.internal/capacity/' + path, { method: 'POST' })).status;
  assert.deepEqual(await Promise.all([write('open'), write('open')]), [204, 429]);
  assert.equal((await report()).budget.rooms, 1);
  assert.equal(await write('100/2026-12-31'), 204);
  assert.equal(await write('open'), 204);
  assert.equal(await write('100/2026-12-31'), 204);
  assert.equal(await write('open'), 429);
  assert.equal((await post('capacity/open')).status, 400);
  assert.equal((await post('ski')).status, 204);
  Date.now.mock.mockImplementation(() => Date.parse('2027-01-01T00:00:01Z'));
  assert.equal(await write('open'), 204);
  assert.equal(await write('3/2026-12-31'), 204);
  assert.equal((await report()).budget.rooms, 1);
});
