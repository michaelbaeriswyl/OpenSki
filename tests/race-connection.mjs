import assert from 'node:assert/strict';
import test from 'node:test';
import { connect } from '../src/race/connection.js';

function race(t) {
  const sockets = [], events = [];
  const { WebSocket, location } = globalThis;
  let time = 0;
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  t.mock.method(performance, 'now', () => time);
  globalThis.location = new URL('https://example.org/play');
  globalThis.WebSocket = class {
    static OPEN = 1;
    bufferedAmount = 0;
    sent = [];
    constructor() { sockets.push(this); }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    receive(data) { this.onmessage?.({ data: JSON.stringify(data) }); }
    open() {
      this.readyState = 1;
      this.onopen();
      this.receive({ type: 'seat', room: 'room', resume: 'seat', now: time });
    }
    close() { this.readyState = 2; }
  };
  const link = connect({ sport: 'ski' }, {
    reconnecting: () => events.push('reconnecting'),
    error: assert.fail,
    message: m => events.push(m.type)
  });
  t.after(() => {
    link.close();
    globalThis.WebSocket = WebSocket;
    if (location) globalThis.location = location;
    else delete globalThis.location;
  });
  sockets[0].open();
  return { sockets, events, link, advance(ms) { time += ms; t.mock.timers.tick(ms); } };
}

test('congestion drops stale movement and preserves race controls in order', t => {
  const { sockets: [socket], link } = race(t);
  socket.bufferedAmount = 8192;
  const loaded = { type: 'loaded', round: 0 };
  const recover = { type: 'recover', round: 0 };
  const ack = { type: 'ack', round: 0, generation: 'first' };
  const move = { type: 'move', round: 0, seq: 2 };
  assert(link.send(loaded));
  assert.equal(link.send({ ...move, seq: 1 }), false);
  assert(link.send(recover));
  assert(link.send(ack));
  socket.bufferedAmount = 0;
  assert(link.send(move));
  assert.deepEqual(socket.sent.slice(2), [loaded, recover, ack, move]);
});

test('a blocked socket resumes the seat without replaying the previous round', t => {
  const { sockets, events, link, advance } = race(t);
  const old = sockets[0];
  old.bufferedAmount = 16384;
  assert.equal(link.send({ type: 'recover', round: 0 }), false);
  assert.equal(old.readyState, 2);
  advance(650);
  const fresh = sockets[1];
  fresh.open();
  fresh.receive({ type: 'room', round: 1 });
  old.receive({ type: 'reset', generation: 'old' });
  assert.deepEqual(events, ['reconnecting', 'room']);
  assert.equal(fresh.sent[0].resume, 'seat');
  assert.deepEqual(fresh.sent.map(m => m.type), ['join', 'ping']);
});

test('live incoming frames cannot mask a stalled outgoing connection', t => {
  const { sockets: [socket], events, advance } = race(t);
  for (let i = 0; i < 4; i++) {
    socket.receive({ type: 'frame' });
    advance(3000);
  }
  assert.equal(events.at(-1), 'reconnecting');
});

test('heartbeat confirms the latest delivery only on the current socket', t => {
  const { sockets, advance } = race(t);
  const first = sockets[0];
  first.receive({ type: 'pong', stamp: 0, receipt: 'one' });
  advance(3000);
  assert.equal(first.sent.at(-1).receipt, 'one');
  first.onclose();
  advance(650);
  sockets[1].open();
  advance(3000);
  assert.equal(sockets[1].sent.at(-1).type, 'ping');
  assert.equal(sockets[1].sent.at(-1).receipt, undefined);
});

test('an opt-out from a second tab follows the rider through a reconnect', t => {
  const page = new EventTarget();
  const storage = new Map();
  const patch = {
    addEventListener: page.addEventListener.bind(page),
    removeEventListener: page.removeEventListener.bind(page),
    localStorage: { getItem: key => storage.get(key) },
    navigator: { onLine: true }
  };
  for (const [name, value] of Object.entries(patch)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  const { sockets, advance } = race(t);
  const first = sockets[0];
  assert.equal(first.sent[0].count, true);
  storage.set('openski.exclude', '1');
  page.dispatchEvent(new Event('storage'));
  page.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(first.sent.slice(2), [{ type: 'exclude' }]);
  storage.clear();
  first.onclose();
  advance(650);
  sockets[1].open();
  assert.equal(sockets[1].sent[0].count, false);
});
