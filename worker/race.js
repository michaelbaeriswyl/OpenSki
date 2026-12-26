import { pointAt, project, crossing } from '../src/race/course.js';
import { capacity, colors, finishWindow, inviteLife, raceKey, raceLimit } from '../src/race/rules.js';

function uniqueName(input, players) {
  const clean = typeof input === 'string' ? input.normalize('NFC').replace(/[^\p{L}\p{N} .'-]/gu, '').trim() : '';
  const name = Array.from(clean).slice(0, 12).join('') || 'Rider ' + (players.length + 1);
  let candidate = name, suffix = 2;
  while (players.some(p => p.name.toLowerCase() === candidate.toLowerCase()))
    candidate = name + ' ' + suffix++;
  return candidate;
}

export class Race {
  constructor(routes, now, firstCode) {
    this.routes = routes;
    this.created = now;
    this.players = [];
    this.nextRider = 1;
    this.round = 0;
    this.phase = 'lobby';
    this.invite(now, firstCode);
  }

  invite(now, firstCode) {
    this.compact = !!firstCode;
    this.code = firstCode || raceKey();
    this.expires = now + inviteLife;
  }

  join(message, host, now) {
    if (message.resume) {
      const p = this.players.find(p => p.secret === message.resume);
      if (!p || (p.out && this.phase !== 'results') || p.until === Infinity || (p.until && now >= p.until)) return 'Seat expired';
      p.secret = crypto.randomUUID();
      p.until = 0;
      return p;
    }
    if (host) {
      if (this.players.length || !Number.isInteger(message.route) || !this.routes[message.route] ||
          !['ski', 'board'].includes(message.sport) || !Number.isFinite(message.hour) ||
          message.hour < 6 || message.hour > 18) return 'Invalid race';
      this.route = message.route;
      this.sport = message.sport;
      this.hour = message.hour;
    } else {
      if (!this.players.length || !this.code || message.code !== this.code || now >= this.expires) return 'Invite expired';
      if (this.phase !== 'lobby') return 'Race already started';
      if (this.players.length >= capacity) return 'Race full';
    }
    const free = id => colors.includes(id) && !this.players.some(p => p.id === id);
    const id = free(message.color) ? message.color : colors.find(free);
    // A new rider can reuse a jacket while the host is confirming a removal.
    const p = { id, rider: this.nextRider++, host, secret: crypto.randomUUID(), name: uniqueName(message.name, this.players),
      ready: false, until: 0, out: false, time: null, progress: 0 };
    this.players.push(p);
    return p;
  }

  leave(p, now, check = true) {
    if (this.phase === 'lobby') {
      this.players = this.players.filter(other => other !== p);
    } else {
      if (p.time == null) p.out = true;
      p.until = Infinity;
    }
    p.host = false;
    if (!this.players.some(other => other.host)) {
      const next = this.players.find(other => !other.until) ?? this.players.find(other => other.until < Infinity);
      if (next) next.host = true;
    }
    if (check) this.tick(now);
  }

  tick(now) {
    for (const p of this.players) {
      if (p.until && now >= p.until) {
        p.until = Infinity;
        this.leave(p, now, false);
      }
    }
    if (this.phase === 'loading') {
      const present = this.players.filter(p => !p.until);
      if (present.length < 2 || now >= this.loadDeadline) {
        this.phase = 'lobby';
        this.players = this.players.filter(p => !p.out);
        for (const p of this.players) p.ready = false;
      } else if (this.players.every(p => p.loaded || p.out)) {
        this.phase = 'running';
        this.go = now + 3300;
        this.ends = this.go + raceLimit;
        for (const p of this.players) p.stamp = this.go;
      }
    }
    if (this.phase === 'running') {
      if (now >= this.ends)
        for (const p of this.players) if (p.time == null) p.out = true;
      if (this.players.every(p => p.time != null || p.out)) this.phase = 'results';
    }
  }

  action(p, message, now) {
    if (p.until || message.round !== this.round || !this.players.includes(p)) return false;
    if (this.phase === 'lobby' && message.type === 'ready') {
      if (typeof message.ready !== 'boolean' || p.ready === message.ready) return false;
      p.ready = message.ready;
      return true;
    }
    if (this.phase === 'loading' && message.type === 'loaded') {
      p.loaded = true;
      this.tick(now);
      return this.phase !== 'loading';
    }
    if (!p.host) return false;
    if (this.phase === 'results' && message.type === 'again' &&
        Number.isInteger(message.route) && this.routes[message.route]) {
      this.route = message.route;
      this.round++;
      this.phase = 'lobby';
      this.players = this.players.filter(other => other.until !== Infinity);
      for (const other of this.players)
        Object.assign(other, { ready: false, time: null, out: false, progress: 0, pose: null });
      this.invite(now);
      return true;
    }
    if (this.phase !== 'lobby') return false;
    if (message.type === 'remove' || message.type === 'revoke') {
      if (message.type === 'remove') {
        const rider = this.players.find(other => other.rider === message.rider);
        if (!rider || rider === p) return false;
        this.leave(rider, now);
      } else if (!this.code) return false;
      this.code = null;
      this.compact = false;
      this.expires = 0;
      return true;
    }
    if (message.type === 'renew' && now >= this.expires) { this.invite(now); return true; }
    if (message.type !== 'start' || this.players.length < 2 ||
        !this.players.every(other => other.ready && !other.until)) return false;

    this.phase = 'loading';
    this.go = this.ends = null;
    this.loadDeadline = now + 25000;
    const course = this.routes[this.route];
    this.players.forEach((other, i) => {
      const start = pointAt(course, course.start, (i - (this.players.length - 1) / 2) * 1.45);
      Object.assign(other, { pose: { ...start, v: 0, air: 0, edge: 0 }, progress: course.start,
        loaded: false, stamp: null, seq: -1, allowance: 4 });
    });
    return true;
  }

  // Accept motion only. The room owns the clock, progress and finish.
  move(p, m, now) {
    if (this.phase !== 'running' || m.round !== this.round || now < this.go ||
        p.out || p.until || p.time != null || !Number.isSafeInteger(m.seq) || m.seq <= p.seq) return;
    // The room timer can run just after a movement packet at the cutoff.
    if (now >= this.ends) { this.tick(now); return; }
    const { x, z, v, air, heading, edge, tuck = 0, pole = 0, stroke = 0, brake = 0 } = m;
    if (![tuck, pole, stroke, brake].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return;
    if (![x, z, v, air, heading, edge].every(Number.isFinite) || v < 0 || v > 65 ||
        air < 0 || air > 80 || Math.abs(edge) > 2 || Math.abs(heading) > 1000) return;
    const course = this.routes[this.route], from = p.pose;
    const elapsed = now - p.stamp;
    // Bounded credit absorbs jitter without granting a fresh margin per packet.
    const credit = Math.min(28, p.allowance + elapsed * 0.055);
    const travel = Math.hypot(x - from.x, z - from.z);
    // A shortcut skips metres of piste. Check the distance actually ridden.
    if (travel > credit) return this.reset(p, now);
    const rejoinDistance = 18;
    let next = project(course, x, z, p.progress, 32);
    // Keep the last recovery point in powder. On rejoining, the rider may
    // be well beyond the next bend.
    if (next.distance > rejoinDistance) next = project(course, x, z, 0, Infinity);
    const onCourse = next.distance <= rejoinDistance;
    const progress = onCourse ? Math.max(p.progress, next.along) : p.progress;
    if (onCourse && progress >= course.finish - 12) {
      const fraction = crossing(course, from, m);
      if (fraction != null) p.time = Math.round(now - this.go - (1 - fraction) * Math.min(200, elapsed));
      else if (next.along > course.finish + 3) return this.reset(p, now);
    }
    Object.assign(p, { progress, seq: m.seq, pose: { x, z, v, air, heading, edge, tuck, pole, stroke, brake },
      allowance: credit - travel, stamp: now });
    if (p.time != null) {
      this.ends = Math.min(this.ends, this.go + p.time + finishWindow);
      this.tick(now);
    }
  }

  reset(p, now) {
    const course = this.routes[this.route];
    p.progress = Math.max(course.start, Math.min(p.progress, course.finish - 15) - 2);
    p.pose = { ...pointAt(course, p.progress), v: 3, air: 0, edge: 0 };
    p.stamp = now;
    p.allowance = 4;
    return p.pose;
  }

  snapshot() {
    const { phase, route, sport, hour, round, go, expires } = this;
    return { type: 'room', phase, route, sport, hour, round, go, ends: this.ends, expires,
      players: this.players.map(({ id, rider, name, host, ready, until, out, time, progress, pose }) =>
        ({ id, rider, name, host, ready, offline: !!until, out, time, progress, pose })) };
  }
}
