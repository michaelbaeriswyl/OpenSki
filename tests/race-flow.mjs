import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Exercise the room and race together. Supply only the Workers interfaces
// missing from Node, including the upgrade response and paired socket.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers')
      return { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { type: 'json' } });
    return next(url, context);
  }
});
const { RaceRoom } = await import('../worker/room.js');
hooks.deregister();

class Socket {
  sent = [];
  handlers = {};
  accept() { this.readyState = WebSocket.OPEN; }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  receive(message) { this.handlers.message({ data: JSON.stringify(message) }); }
  send(raw) { this.sent.push(JSON.parse(raw)); }
  close(code, reason) { this.readyState = WebSocket.CLOSING; this.code = code; this.reason = reason; }
  ping(receipt) {
    this.receive({ type: 'ping', stamp: Date.now(), receipt });
    return this.sent.at(-1)?.receipt;
  }
  frames() { return this.sent.filter(m => m.type === 'frame').length; }
}

const join = { type: 'join', route: 0, hour: 11, sport: 'ski', count: true };
function fixture(t) {
  const { Response } = globalThis;
  globalThis.Response = class { constructor(body, init) { Object.assign(this, init); } };
  globalThis.WebSocketPair = class { constructor() { this[0] = this[1] = new Socket(); } };
  t.after(() => {
    globalThis.Response = Response;
    delete globalThis.WebSocketPair;
  });
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const room = new RaceRoom();
  const counts = [];
  room.env = { COUNTS: { getByName: () => ({ fetch: async () => ({ ok: true }) }) } };
  room.count = label => counts.push(label);
  function open(path = 'join', headers) {
    return room.fetch(new Request('https://race.internal/' + path, { headers })).webSocket;
  }
  function advance(ms) {
    for (let i = 0; i < ms; i += 100) t.mock.timers.tick(Math.min(100, ms - i));
  }
  function pair() {
    const host = open('new/test');
    host.receive(join);
    const guest = open();
    guest.receive({ ...join, code: room.race.code });
    return { host, guest };
  }
  return { room, open, advance, pair, counts };
}

function start(host, guest) {
  for (const socket of [host, guest]) socket.receive({ type: 'ready', round: 0, ready: true });
  host.receive({ type: 'start', round: 0 });
  for (const socket of [host, guest]) socket.receive({ type: 'loaded', round: 0 });
}

test('the join window starts on accept, even between room ticks', t => {
  const { open, room, advance } = fixture(t);
  const host = open('new/test');
  for (let i = 0; i < 5; i++) { host.ping(); advance(1000); }
  assert.equal(room.clients.size, 0);
  assert.equal(room.race, null);
  const owner = open('new/second');
  owner.receive(join);
  advance(100);
  const late = open();
  advance(4900);
  late.ping();
  advance(100);
  late.receive({ ...join, code: room.race.code });
  assert.equal(room.clients.has(late), false);
  assert.equal(room.race.players.length, 1);
});

test('a slow rider misses replaceable frames while controls and other riders continue', t => {
  const { pair, advance, room, open } = fixture(t);
  const { host, guest } = pair();
  start(host, guest);
  let receipt = host.ping();
  const first = guest.ping();
  assert.ok(first && first !== receipt);
  for (let i = 0; i < 6; i++) {
    advance(3000);
    receipt = host.ping(receipt);
    guest.ping(first);
    if (i === 3) {
      guest.receive({ type: 'recover', round: 0 });
      assert.equal(guest.sent.at(-1).type, 'reset');
    }
  }
  assert.equal(host.frames(), 148);
  assert.ok(guest.frames() > 60 && guest.frames() <= 90);
  assert.equal(room.clients.has(guest), true);
  advance(3000);
  assert.equal(room.clients.has(guest), false);
  assert.equal(room.clients.has(host), true);
  const fresh = open();
  fresh.receive({ type: 'join', resume: guest.sent[0].resume });
  assert.deepEqual(fresh.sent.map(m => m.type), ['seat', 'room']);
  advance(100);
  assert.equal(fresh.frames(), 1);
});

test('receipts confirm only earlier sends, and resumed delivery skips old frames', t => {
  const { pair, advance } = fixture(t);
  const { host, guest } = pair();
  start(host, guest);
  const receipt = guest.ping();
  advance(13000);
  const before = guest.frames();
  const next = guest.ping(receipt);
  assert.notEqual(next, receipt);
  advance(3000);
  assert.ok(guest.frames() - before < 15);
  guest.ping(next);
  const resumed = guest.frames();
  advance(100);
  assert.equal(guest.frames(), resumed + 1);
});

test('unconfirmed controls are bounded even if the rider keeps writing', t => {
  const { pair, advance, room } = fixture(t);
  const { guest } = pair();
  for (let i = 0; i < 130; i++) { advance(50); guest.ping('invalid'); }
  assert.equal(guest.sent.length, 128);
  assert.equal(room.clients.has(guest), false);
});

test('a failed send isolates the connection and leaves the latest snapshot visible', t => {
  const { pair, room } = fixture(t);
  const { host, guest } = pair();
  host.send = () => { throw new Error('socket closed'); };
  guest.receive({ type: 'ready', round: 0, ready: true });
  assert.equal(room.clients.has(host), false);
  assert.equal(guest.sent.at(-1).players[0].offline, true);
});

test('a removed rider receives no more updates and cannot resume', t => {
  const { pair, room, open } = fixture(t);
  const { host, guest } = pair();
  const before = guest.sent.length;
  host.receive({ type: 'remove', rider: room.race.players[1].rider, round: 0 });
  assert.equal(guest.code, 4001);
  assert.equal(guest.sent.length, before);
  assert.equal(room.clients.has(guest), false);
  const fresh = open();
  fresh.receive({ type: 'join', resume: guest.sent[0].resume });
  assert.equal(fresh.reason, 'Seat expired');
});

test('withdrawal and browser preferences persist when a seat is recovered', t => {
  const { pair, open, room, counts } = fixture(t);
  const { host, guest } = pair();
  guest.receive({ type: 'exclude' });
  const fresh = open();
  fresh.receive({ ...join, resume: guest.sent[0].resume });
  start(host, fresh);
  assert.deepEqual(counts, ['rooms', 'joins', 'ski', 'starts/1']);
  const excluded = open('join', { 'X-No-Counts': '1' });
  excluded.receive({ ...join, resume: host.sent[0].resume });
  open().receive({ ...join, resume: excluded.sent[0].resume });
  assert.ok(room.race.players.every(p => p.counted === false));
});

test('heartbeats do not keep an idle lobby open', t => {
  const { pair, room, advance } = fixture(t);
  const { host, guest } = pair();
  let a, b;
  for (let i = 0; i < 200; i++) {
    a = host.ping(a);
    b = guest.ping(b);
    advance(3000);
  }
  assert.equal(room.race, null);
  assert.equal(host.reason, 'Race ended');
});

test('an unfinished rider can recover results and a rematch needs fresh capacity', async t => {
  const { pair, room, advance, open } = fixture(t);
  const { host, guest } = pair();
  start(host, guest);
  const resume = host.sent[0].resume;
  room.race.ends = Date.now() + 1000;
  room.drop(host);
  advance(2000);
  const fresh = open();
  fresh.receive({ type: 'join', resume });
  assert.equal(fresh.sent.at(-1).phase, 'results');
  assert.equal(fresh.sent.at(-1).players[0].out, true);
  let status = 429;
  room.env.COUNTS.getByName = () => ({ fetch: async () => ({
    ok: status === 204, status, headers: new Headers({ 'X-Budget-Day': '2026-12-31' })
  }) });
  const again = { type: 'again', round: 0, route: 0 };
  fresh.receive(again);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fresh.sent.at(-1).text, 'Daily race limit reached');
  status = 204;
  fresh.receive(again);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fresh.sent.at(-1).phase, 'lobby');
  assert.equal(room.race.round, 1);
});
