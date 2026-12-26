import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Race } from '../worker/race.js';
import { courses, pointAt, project, crossing, finishHalfWidth } from '../src/race/course.js';
import { Color, Scene } from 'three';
import { jackets } from '../src/athletes/outfit.js';
import { raceView } from '../src/race/view.js';
import { paintPath } from '../src/race/line.js';
import { rank, colors, grace, inviteLife, inviteHash, parseInvite, raceKey, roomForInvite, raceLimit, finishWindow } from '../src/race/rules.js';
import { terrain, full } from '../src/world/terrain.js';
import { features, pisteLayer } from '../src/world/region.js';
import { start } from '../src/physics/physics.js';
import { stepRun } from '../src/physics/run.js';
import routes from '../mountains/schwarzsee/races.json' with { type: 'json' };

const runs = courses(pisteLayer.runs, routes);
const host = { route: 0, sport: 'ski', hour: 13, name: 'Sam' };
const race = new Race(runs, 0);
for (const sport of ['flight', 'speed']) {
  assert.equal(race.join({ ...host, sport }, true, 0), 'Invalid race');
}
const owner = race.join(host, true, 0);
const join = { code: race.code, name: 'Sam' };
const startRace = { type: 'start', round: 0 };
assert.equal(race.join({}, false, 0), 'Invite expired');
assert.equal(race.join(join, false, inviteLife), 'Invite expired');
assert.equal(race.action(owner, startRace, 1), false);
for (let i = 1; i < 8; i++) race.join(join, false, 1);
assert.equal(race.join(join, false, 1), 'Race full');
assert.equal(new Set(race.players.map(p => p.name)).size, 8);
assert.deepEqual(race.players.map(p => p.id), colors);
assert(!JSON.stringify(race.snapshot()).includes(owner.secret));
assert(!JSON.stringify(race.snapshot()).includes(race.code));
const guest = race.players[1];
assert.equal(race.action(owner, startRace, 1), false);
for (const p of race.players) race.action(p, { type: 'ready', ready: true, round: 0 }, 1);
assert.equal(race.action(guest, startRace, 2), false);
owner.until = grace;
assert.equal(race.action(owner, startRace, 3), false);
const original = owner.secret;
assert.equal(race.join({ resume: original }, false, 4), owner);
assert.equal(race.join({ resume: original }, false, 5), 'Seat expired');
assert.equal(race.action(owner, startRace, 5), true);
assert.equal(race.join(join, false, 6), 'Race already started');
assert.equal(race.phase, 'loading');
for (const p of race.players) race.action(p, { type: 'loaded', round: 0 }, 10);
assert.equal(race.phase, 'running');
for (const invalid of [{ tuck: 2 }, { brake: -1 }, { pole: '1' }, { stroke: NaN }]) {
  race.move(owner, { ...owner.pose, ...invalid, seq: 0, round: 0 }, race.go + 100);
  assert.equal(owner.seq, -1);
}
const warp = { ...owner.pose, ...pointAt(runs[0], runs[0].finish), seq: 1, round: 0 };
race.move(owner, warp, race.go - 1);
assert.equal(owner.seq, -1);
assert(race.move(owner, warp, race.go + 500));
assert.equal(owner.time, null);
owner.until = 18000;
race.tick(18001);
assert(guest.host && owner.out);
race.tick(race.go + raceLimit + 1000);
assert.equal(race.phase, 'results');
assert(race.action(guest, { type: 'again', round: 0, route: 1 }, race.go + raceLimit + 2000));
assert.equal(race.players.length, 7);
assert(!race.players.some(p => p.ready));
assert.equal(race.join(join, false, race.go + raceLimit + 2001), 'Invite expired');
assert.deepEqual(rank([5000, 5050, 5140].map(time => ({ time }))).map(p => p.place), [1, 1, 3]);

// The first link needs only the invitation. Renewals keep the original room.
const first = raceKey();
const roomKey = await roomForInvite(first);
const lobby = new Race(runs, 0, first);
const creator = lobby.join(host, true, 0);
const link = () => inviteHash(roomKey, lobby.code, lobby.compact);
const hash = link();
assert.equal(hash.length, 17);
assert.notEqual(first, roomKey);
assert.deepEqual(await parseInvite(hash), { room: roomKey, code: first });
assert.equal(lobby.join({ code: roomKey }, false, 1), 'Invite expired');
assert.equal(lobby.action(creator, { type: 'renew', round: 0 }, inviteLife), true);
assert.equal(lobby.join({ code: first }, false, inviteLife), 'Invite expired');
const replacement = await parseInvite(link());
assert.deepEqual(replacement, { room: roomKey, code: lobby.code });
assert.deepEqual(await parseInvite('#race=' + roomKey + '.' + lobby.code), replacement);
assert.equal(lobby.join(replacement, false, inviteLife).host, false);
for (const bad of [hash + '.', hash.slice(0, -1), hash.slice(1), link().replace('.', '/'), '#race=', '#race=' + first]) {
  assert.equal(await parseInvite(bad), undefined);
}

// Host controls apply only in the lobby. Revoking a link leaves current seats intact.
{
  const code = raceKey(), room = new Race(runs, 0, code);
  const hostSeat = room.join(host, true, 0);
  const sam = room.join({ code }, false, 1);
  const kim = room.join({ code }, false, 1);
  const remove = { type: 'remove', rider: sam.rider, round: 0 };
  const revoke = { type: 'revoke', round: 0 };
  const renew = { type: 'renew', round: 0 };
  assert.equal(room.snapshot().players[1].rider, sam.rider);
  for (const action of [remove, revoke]) {
    assert(!room.action(kim, action, 2));
    assert(!room.action(hostSeat, { ...action, round: 1 }, 2));
  }
  for (const rider of [hostSeat.rider, 999, undefined]) {
    assert(!room.action(hostSeat, { ...remove, rider }, 2));
  }
  assert.equal(room.code, code);
  assert(room.action(hostSeat, revoke, 3));
  assert.equal(room.join({ code }, false, 4), 'Invite expired');
  assert.equal(room.join({ code: null }, false, 4), 'Invite expired');
  assert.equal(room.join({ resume: kim.secret }, false, 4), kim);
  assert(!room.action(kim, renew, 4));
  assert(room.action(hostSeat, renew, 5));
  assert.notEqual(room.code, code);
  assert.equal(room.compact, false);
  assert.equal(room.expires, 5 + inviteLife);
  const second = room.code;
  assert.equal(room.join({ code }, false, 6), 'Invite expired');
  assert(room.action(hostSeat, remove, 7));
  assert.deepEqual(room.players, [hostSeat, kim]);
  assert.equal(room.join({ resume: sam.secret }, false, 8), 'Seat expired');
  assert.equal(room.join({ code: second }, false, 8), 'Invite expired');
  assert(!room.action(sam, { type: 'ready', ready: true, round: 0 }, 8));
  assert(room.action(hostSeat, renew, 9));
  const next = room.join({ code: room.code, color: sam.id }, false, 10);
  assert.equal(next.id, sam.id);
  assert(!room.action(hostSeat, remove, 11), 'Old removal must not affect a new rider');
  next.until = 12 + grace;
  assert(room.action(hostSeat, { ...remove, rider: next.rider }, 12));
  assert.equal(room.join({ resume: next.secret }, false, 13), 'Seat expired');
  assert(room.action(hostSeat, renew, 14));
  for (const p of room.players) room.action(p, { type: 'ready', ready: true, round: 0 }, 15);
  assert(room.action(hostSeat, startRace, 16));
  assert(!room.action(hostSeat, { ...remove, rider: kim.rider }, 17));
  assert(!room.action(hostSeat, revoke, 17));
}

// Take a shortcut at 20 m/s, rejoin much farther down and cross the stripe.
// The server still rejects a teleport and recovers a missed finish.
for (const [route, course] of runs.entries()) {
  for (const sport of ['ski', 'board']) {
    const r = new Race(runs, 0);
    const p = r.join({ ...host, sport, route }, true, 0);
    r.join({ code: r.code }, false, 0);
    for (const rider of r.players) r.action(rider, { type: 'ready', ready: true, round: 0 }, 1);
    assert(r.action(p, startRace, 2));
    for (const rider of r.players) r.action(rider, { type: 'loaded', round: 0 }, 3);
    let seq = 0;
    function rideTo(target) {
      const from = p.pose;
      const steps = Math.ceil(Math.hypot(target.x - from.x, target.z - from.z) / 2);
      for (let step = 1; step <= steps; step++) {
        const x = from.x + (target.x - from.x) * step / steps;
        const z = from.z + (target.z - from.z) * step / steps;
        const reset = r.move(p, { ...from, x, z, v: 20, seq: ++seq, round: 0 }, r.go + seq * 100);
        if (reset) return reset;
        assert.equal(p.seq, seq);
      }
    }
    const side = sport === 'ski' ? -1 : 1;
    assert(!rideTo(pointAt(course, course.start, side * 65)), course.name + ' detour');
    assert(!rideTo(pointAt(course, course.finish - 90)), course.name + ' shortcut');
    assert(p.progress > course.finish - 95);
    assert.equal(p.time, null);
    assert(r.move(p, { ...p.pose, ...pointAt(course, course.finish + 1), seq: ++seq, round: 0 }, r.go + seq * 100));
    assert.equal(p.time, null);
    assert(rideTo(pointAt(course, course.finish + 6, side * 14)));
    assert.equal(p.time, null);
    assert(!rideTo(pointAt(course, course.finish + 1)));
    assert(p.time > 0);
  }
}

// Use the real crossing logic and server clock, including the gap between ticks.
for (const first of [12_000, raceLimit - 31_000]) {
  const run = runs[0], r = new Race(runs, 0);
  const racers = [0, 1, 2].map(i => r.join({ ...host, code: r.code }, !i, 0));
  for (const p of racers) r.action(p, { type: 'ready', ready: true, round: 0 }, 1);
  r.action(racers[0], startRace, 2);
  for (const p of racers) r.action(p, { type: 'loaded', round: 0 }, 3);
  assert.equal(r.ends, r.go + raceLimit);
  function finish(p, now) {
    p.progress = run.finish - 1;
    p.pose = pointAt(run, p.progress);
    p.stamp = now - 100;
    r.move(p, { ...pointAt(run, run.finish + 1), v: 20, air: 0, edge: 0, round: 0, seq: 2 }, now);
  }
  finish(racers[0], r.go + first + 50);
  assert.equal(racers[0].time, first);
  const deadline = r.go + Math.min(first + finishWindow, raceLimit);
  assert.equal(r.snapshot().ends, deadline);
  finish(racers[1], deadline - 1);
  assert(racers[1].time);
  assert.equal(r.ends, deadline);
  assert.equal(r.phase, 'running');
  finish(racers[2], deadline);
  assert(racers[2].out && racers[2].time == null);
  assert.equal(r.phase, 'results');
  assert(r.action(racers[0], { type: 'again', round: 0, route: 0 }, deadline + 1));
  assert(r.players.every(p => !p.out && p.time == null));
}

const data = ['height','horizon','water','trees'].map((key,i) => {
  const b = gunzipSync(readFileSync('mountains/schwarzsee/' + key + '.gz'));
  return i < 2 ? new Int16Array(b.buffer, b.byteOffset, b.length / 2) : b;
});
const land = terrain(...data, features);

// Every course ends at the same clear gate, with the flags outside the timed strip.
const gate = pointAt(runs[0], runs[0].finish);
for (const course of runs) {
  const end = pointAt(course, course.finish);
  assert(Math.hypot(end.x - gate.x, end.z - gate.z) < .001);
  for (const sign of [-1, 1]) {
    for (const offset of [-.05, .05]) {
      const side = sign * (finishHalfWidth + offset);
      const a = pointAt(course, course.finish - 1, side);
      const b = pointAt(course, course.finish + 1, side);
      assert.equal(crossing(course, a, b) != null, offset < 0);
    }
  }
  for (let side = -finishHalfWidth; side <= finishHalfWidth; side += .25) {
    const p = pointAt(course, course.finish, side);
    assert(!land.obstacle(p.x, p.z), course.name + ' finish');
  }
}

// Pass through the pack repeatedly. A change in distance rank must never
// replace a rider's body, lose a part, or change the jacket colour.
for (const sport of ['ski', 'board']) {
  const scene = new Scene(), course = runs[0];
  const players = colors.map((id, i) => ({
    id, pose: { ...pointAt(course, course.start + i * 4), v: 10, air: 0, edge: 0 }
  }));
  const view = raceView(scene, land, { sport, players, course, id: colors[0] });
  const flags = scene.getObjectByName('Finish flags');
  assert(flags?.isMesh);
  const posts = flags.geometry.getAttribute('position');
  const sides = new Set();
  for (let i = 0; i < posts.count; i++) {
    const side = (posts.getX(i) - gate.x) * Math.cos(gate.heading)
      + (posts.getZ(i) - gate.z) * Math.sin(gate.heading);
    assert(Math.abs(side) > finishHalfWidth);
    sides.add(Math.sign(side));
  }
  assert.equal(sides.size, 2);
  const parts = [];
  scene.traverse(o => { if (o.isInstancedMesh) parts.push(o); });
  assert(parts.length && parts.length < 110);
  const decks = parts.filter(mesh => mesh.geometry.attributes.deckAccent);
  assert.equal(decks.length, sport === 'ski' ? 2 : 1);
  const step = () => {
    view.update(players[0].pose, 1/60);
    return parts.flatMap(o => Array.from(o.instanceMatrix.array.slice(0, 16)));
  };
  for (let i = 0; i < 30; i++) {
    Object.assign(players[1].pose, pointAt(course, course.start + 4 + i % 3 * 10));
    step();
    for (const mesh of parts) {
      assert.equal(mesh.count, 7);
      assert(mesh.visible && !mesh.material.transparent && !mesh.frustumCulled);
      assert(mesh.instanceMatrix.array.every(Number.isFinite));
      assert(mesh.geometry.attributes.riderCoverage.array.every(v => v === 1));
      if (!i) mesh.userData.colors = mesh.instanceColor.array.slice();
      else assert.deepEqual(mesh.instanceColor.array, mesh.userData.colors);
    }
  }
  for (const deck of decks) {
    for (const [index, id] of colors.slice(1).entries()) {
      const tip = new Color();
      deck.getColorAt(index, tip);
      assert.equal(tip.getHex(), jackets[id][0]);
    }
  }
  // Reset-sized steps above must not draw a line. Advance a metre on snow.
  const tracks = scene.getObjectByName('Race tracks').geometry;
  const indices = tracks.index.array;
  assert(!indices.some(Boolean));
  const rider = players[1];
  const advance = () => { rider.pose.z -= 1; step(); };
  advance();
  const drawn = () => indices.filter(Boolean).length;
  const segment = drawn();
  assert.equal(segment, sport === 'board' ? 30 : 60);
  assert(tracks.attributes.position.array.every(Number.isFinite));
  rider.pose.air = 1;
  advance();
  rider.pose.air = 0;
  advance();
  assert.equal(drawn(), segment);
  rider.offline = true;
  advance();
  rider.offline = false;
  advance();
  assert.equal(drawn(), segment);
  advance();
  assert.equal(drawn(), 2 * segment);

  const upright = step();
  Object.assign(players[1].pose, { pole: 1, stroke: .35 });
  const push = step();
  Object.assign(players[1].pose, { pole: 0, tuck: 1 });
  const tuck = step();
  for (const pose of [push, tuck]) {
    assert(pose.every(Number.isFinite));
    assert(pose.some((n, i) => Math.abs(n - upright[i]) > .02), sport + ' pose unchanged');
  }
  players[1].offline = true;
  step();
  assert(parts.every(o => o.count === 6));
  view.dispose();
  assert.equal(scene.children.length, 0);
}

// Check the painted center against the official route, including hairpins.
for (const course of runs) {
  const rows = paintPath(course, land.height);
  const step = (course.finish - course.start) / (rows.length - 1);
  let previous, heading;
  for (const [i, { left, right, grade }] of rows.entries()) {
    const [x, y, z] = left.map((v, j) => (v + right[j]) / 2);
    const p = pointAt(course, course.start + step * i);
    const endpoint = i === 0 || i === rows.length - 1;
    assert(Math.hypot(x - p.x, z - p.z) < (endpoint ? 1e-6 : 1.5), course.name);
    assert.equal(grade, p.grade);
    assert(y > land.height(x, z), course.name + ' line below snow');
    if (previous) {
      const yaw = Math.atan2(z - previous.z, x - previous.x);
      if (heading != null) {
        const angle = yaw - heading;
        assert(Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) < .13, course.name + ' sharp turn');
      }
      heading = yaw;
    }
    previous = { x, z };
  }
}

// Drive both sports from all eight grid slots with real controls. The room
// sees ten samples per second, never a special finish command.
for (const [route, course] of runs.entries()) {
  const end = course.finish;
  const before = pointAt(course, end - 1), after = pointAt(course, end + 1);
  assert(crossing(course, before, after) > 0);
  assert.equal(crossing(course, after, before), undefined);
  for (const sport of ['ski', 'board']) {
    const room = new Race(runs, 0);
    for (let i = 0; i < 8; i++) {
      const p = room.join({ ...host, code: room.code, route, sport }, i === 0, 0);
      room.action(p, { type: 'ready', ready: true, round: 0 }, 0);
    }
    room.action(room.players[0], startRace, 0);
    for (const p of room.players) room.action(p, { type: 'loaded', round: 0 }, 1);
    for (const p of room.players) {
      const s = { ...start(land, p.pose), sport };
      assert(!land.obstacle(s.x, s.z), course.name + ' start');
      let progress = course.start;
      for (let tick = 1; tick <= raceLimit * 120 / 1000 && !s.end && p.time == null; tick++) {
        const { along } = project(course, s.x, s.z, progress, 12);
        progress = Math.max(progress, along);
        const aim = pointAt(course, Math.min(end + 6, progress + Math.max(6, 1.25 * s.v)));
        const a = Math.atan2(aim.x - s.x, s.z - aim.z) - s.course;
        const turn = Math.max(-1, Math.min(1, Math.atan2(Math.sin(a), Math.cos(a)) * 2.4));
        const ahead = pointAt(course, Math.min(end, progress + 26));
        const bend = Math.abs(Math.sin(ahead.heading - s.course));
        const limit = 17 - Math.min(10, bend * 18);
        stepRun(land, full, s, { turn, tuck: s.v < limit - .6, brake: s.v > limit, jump: false }, 1/120);
        if (tick % 12 === 0) {
          const reset = room.move(p, { ...s, round: 0, seq: tick }, room.go + tick * 1000 / 120);
          assert(!reset, course.name + ' unexpected recovery at ' + progress);
        }
      }
      assert(p.time && !s.crashes, course.name + ' ' + p.id + ' ' + progress + ' ' + s.end);
    }
    assert.equal(room.phase, 'results');
    console.log(course.name, sport, '8/8 finished');
  }
}
