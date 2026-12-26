import { reserve } from './admission.js';
import { DurableObject } from 'cloudflare:workers';
import pistes from '../mountains/schwarzsee/pistes.json';
import routes from '../mountains/schwarzsee/races.json';
import { courses } from '../src/race/course.js';
import { grace } from '../src/race/rules.js';
import { Race } from './race.js';

const runs = courses(pistes.runs, routes);

// At 10 frames/sec and a ping every 3 seconds, two intervals of frames
// can be awaiting confirmation. Reserve space for controls beyond that.
const frameLimit = 90, messageLimit = 128;
const joinWindow = 5000, receiptWindow = 18000;

// A room lasts for one play session. No identities or position history
// survive a server restart. Keep a timer only while connections exist.
export class RaceRoom extends DurableObject {
  clients = new Map();

  // Send only fixed categories and small totals. Reporting never blocks play.
  async count(label) {
    try {
      await this.env.COUNTS?.getByName('daily').fetch('https://counts.internal/multiplayer/' + label, { method: 'POST' });
    } catch { /* A missing or unavailable counter must not interrupt the race. */ }
  }

  // Batch metering off the movement path. Round up every 20 inbound messages,
  // allow one request for reporting and one unit per three active seconds.
  meter(now, release = false) {
    const units = 1 + Math.ceil(this.messages / 20) + Math.ceil((now - this.reported) / 3000);
    this.messages = 0;
    this.reported = now;
    const suffix = release && this.reserved ? '/' + this.reserved : '';
    if (release) this.reserved = null;
    this.env.COUNTS.getByName('daily').fetch('https://counts.internal/capacity/' + units + suffix,
      { method: 'POST' }).then(res => { if (!res.ok) this.unavailable = true; }, () => { this.unavailable = true; });
  }

  fetch(request) {
    const path = new URL(request.url).pathname;
    const host = path.startsWith('/new/');
    if (host && !this.race) {
      this.countedRound = -1;
      this.reported = this.lastAction = Date.now();
      this.messages = 0;
      this.unavailable = false;
      this.reserved = request.headers.get('X-Budget-Day');
      this.name = path.slice(5);
      this.race = new Race(runs, Date.now(), request.headers.get('X-Race-Invite'));
    }
    const pair = new WebSocketPair();
    const socket = pair[1];
    socket.accept();
    if (!this.race || this.clients.size >= 12) {
      socket.close(4001, this.race ? 'Race full' : 'Invite expired');
    } else {
      const now = Date.now();
      const peer = { host, exclude: request.headers.has('X-No-Counts'), seen: now, budget: 25,
        deadline: now + joinWindow, pending: 0 };
      this.clients.set(socket, peer);
      socket.addEventListener('message', e => this.message(socket, peer, e.data));
      socket.addEventListener('close', () => this.drop(socket));
      socket.addEventListener('error', () => this.drop(socket));
      this.schedule();
    }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  send(socket, peer, data) {
    if (socket.readyState === WebSocket.OPEN && peer.pending < messageLimit) {
      try {
        socket.send(typeof data === 'string' ? data : JSON.stringify(data));
        peer.pending++;
        return true;
      } catch { /* A closed connection must not interrupt the other riders. */ }
    }
    this.drop(socket);
    return false;
  }

  message(socket, peer, data) {
    if (!this.clients.has(socket)) return;
    this.messages++;
    const now = Date.now(), race = this.race;
    if (now >= peer.deadline) return this.drop(socket);
    peer.budget = Math.min(25, peer.budget + (now - peer.seen) * .02) - 1;
    peer.seen = now;
    if (peer.budget < 0 || typeof data !== 'string' || data.length > 512)
      return this.drop(socket, false, 'Connection closed');
    let m;
    try { m = JSON.parse(data); } catch { return this.drop(socket, false, 'Invalid message'); }
    if (!m || typeof m.type !== 'string') return;
    if (!peer.player) {
      if (m.type !== 'join') return;
      const p = race.join(m, peer.host, now);
      if (typeof p === 'string') return this.drop(socket, false, p);
      // A mobile connection can go half-open during a network switch.
      // Retire it before handing control to the reconnected tab.
      for (const [old, other] of this.clients) {
        if (other.player !== p) continue;
        this.clients.delete(old);
        old.close(4001, 'Seat recovered');
      }
      if (!m.resume) this.lastAction = now;
      peer.player = p;
      peer.deadline = now + receiptWindow;
      p.counted = p.counted !== false && !peer.exclude && m.count === true;
      if (!m.resume && p.counted) this.count(peer.host ? 'rooms' : 'joins');
      if (!this.send(socket, peer, { type: 'seat', id: p.id, resume: p.secret, room: this.name, now })) return;
      this.publish();
      return;
    }
    const p = peer.player;
    if (m.type === 'exclude') { p.counted = false; return; }
    if (m.type === 'ping') {
      // WebSocket delivery is ordered. An echo confirms only the messages
      // through the first pong carrying this receipt, never subsequent sends.
      if (peer.receipt && m.receipt === peer.receipt) {
        peer.pending -= peer.checkpoint;
        peer.deadline = now + receiptWindow;
        peer.receipt = null;
      }
      if (!peer.receipt) {
        peer.receipt = crypto.randomUUID();
        peer.checkpoint = peer.pending + 1;
      }
      return this.send(socket, peer, { type: 'pong', stamp: m.stamp, now, receipt: peer.receipt });
    }
    if (m.type === 'leave') return this.drop(socket, true);
    if (m.type === 'ack' && m.generation === peer.reset) peer.reset = null;
    if (m.type === 'move' || m.type === 'recover') {
      if (peer.reset || p.time != null || race.phase !== 'running' || m.round !== race.round) return;
      if (now < race.go) return;
      const reset = m.type === 'recover' ? race.reset(p, now) : race.move(p, m, now);
      if (reset) {
        peer.reset = crypto.randomUUID();
        this.send(socket, peer, { type: 'reset', pose: reset, generation: peer.reset });
      }
      if (race.phase === 'results' || p.time != null && !peer.finished) {
        if (p.time != null && p.counted) this.count('finishes');
        peer.finished = true;
        this.publish();
      }
    } else if (m.type === 'again') {
      if (!p.host || race.phase !== 'results' || m.round !== race.round || this.renewing ||
          !Number.isInteger(m.route) || !runs[m.route]) return;
      this.renewing = true;
      reserve(this.env).then(({ day, reason }) => {
        this.renewing = false;
        if (day) this.reserved = day;
        if (race !== this.race || !this.clients.has(socket) || this.unavailable) {
          if (day) this.meter(Date.now(), true);
          if (!this.clients.has(socket)) return;
        }
        if (reason || this.unavailable) {
          this.send(socket, peer, { type: 'notice', text: reason || 'Racing temporarily unavailable' });
        } else if (race.action(p, m, Date.now())) {
          this.lastAction = Date.now();
          this.publish();
        }
      });
    } else if (race.action(p, m, now)) {
      this.lastAction = now;
      this.publish();
    }
  }

  publish() {
    const state = this.race.snapshot();
    if (state.phase !== this.lastPhase) {
      this.lastAction = Date.now();
      this.lastPhase = state.phase;
      if (state.phase === 'results') this.meter(this.lastAction, true);
    }
    // Running begins with the countdown. Failed loads and reconnects are not starts.
    if (state.phase === 'running' && state.round !== this.countedRound) {
      this.countedRound = state.round;
      const riders = this.race.players.filter(p => p.counted && !p.out).length;
      if (riders) {
        this.count(state.sport);
        this.count('starts/' + riders);
        if (state.round > 0) this.count('rematches');
      }
    }
    for (const [socket, peer] of this.clients) {
      if (!peer.player) continue;
      if (!this.race.players.includes(peer.player)) {
        this.clients.delete(socket);
        socket.close(4001, 'Removed by host');
        continue;
      }
      if (state.phase === 'lobby') { peer.finished = false; peer.reset = null; }
      const invite = peer.player.host ? { code: this.race.code, compact: this.race.compact } : {};
      // A failed send drops the peer and publishes a new snapshot.
      if (!this.send(socket, peer, { ...state, now: Date.now(), ...invite })) return;
    }
  }

  drop(socket, leave = false, reason) {
    const peer = this.clients.get(socket);
    if (!peer) return;
    this.clients.delete(socket);
    socket.close(reason ? 4001 : 1000, reason);
    if (!peer.player) return;
    if (leave) this.race.leave(peer.player, Date.now());
    else peer.player.until = Date.now() + grace;
    this.publish();
  }

  schedule() {
    if (this.timer) return;
    const run = () => {
      this.timer = null;
      const now = Date.now(), race = this.race;
      const idle = now - this.lastAction;
      if (now - race.created >= 3600000 || (race.phase === 'lobby' && idle >= 600000) ||
          (race.phase === 'results' && idle >= 180000)) {
        this.meter(now, true);
        for (const socket of this.clients.keys()) socket.close(4001, 'Race ended');
        this.clients.clear();
        this.race = null;
        return;
      }
      for (const [socket, peer] of this.clients) {
        if (now >= peer.deadline) this.drop(socket);
      }
      const changed = race.players.some(p => p.until && p.until <= now);
      const phase = race.phase;
      race.tick(now);
      if (changed || phase !== race.phase) this.publish();
      if (race.phase === 'running' && now >= race.go) {
        const frame = { type: 'frame', riders: race.players.map(p =>
          [p.id, Math.round(p.progress), +p.pose.x.toFixed(2), +p.pose.z.toFixed(2),
            +p.pose.heading.toFixed(3), +p.pose.air.toFixed(2), +p.pose.v.toFixed(1), +p.pose.edge.toFixed(2),
            p.stamp - race.go, +(p.pose.tuck ?? 0).toFixed(2), +(p.pose.pole ?? 0).toFixed(2),
            +(p.pose.stroke ?? 0).toFixed(2), +(p.pose.brake ?? 0).toFixed(2)]) };
        const raw = JSON.stringify(frame);
        for (const [socket, peer] of this.clients)
          if (peer.player && peer.pending < frameLimit) this.send(socket, peer, raw);
      }
      const keep = this.clients.size || race.players.some(p => p.until && p.until < Infinity);
      if (!keep || now - this.reported >= 30000) this.meter(now, !keep);
      if (keep) this.schedule();
      else this.race = null;
    };
    this.timer = setTimeout(run, this.race.phase === 'running' ? 100 : 1000);
  }
}
