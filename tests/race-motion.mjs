import assert from 'node:assert/strict';
import { riderMotion } from '../src/race/motion.js';

const pose = ms => ({ x: ms * .012, z: 0, heading: 0, edge: 0, v: 12, air: 0 });

const push = riderMotion({ ...pose(0), stroke: .94, pole: 1 });
push.push(100, { ...pose(100), stroke: .06, tuck: .8, brake: .2 });
const middle = push.sample(255);
assert(Math.min(middle.stroke, 1 - middle.stroke) < .001);
assert.equal(middle.pole, .5);
assert.equal(middle.brake, .1);
assert.equal(middle.tuck, .4);

// At a steady 12 m/s no rider should visibly pulse at the room's 10 Hz rate.
// Include an out-of-phase sender, stale broadcasts and a missed packet.
for (const hz of [30, 60, 90, 120]) {
  const rider = riderMotion(pose(0));
  let next = 100, previous;
  for (let frame = 0; frame < hz * 5; frame++) {
    const now = frame * 1000 / hz;
    while (next + 20 + (next / 100 % 3) * 7 <= now) {
      if (next !== 1100) {
        rider.push(next, pose(next));
        rider.push(next, pose(0));
        rider.push(next - 1, pose(0));
      }
      next += 100;
    }
    const { x } = rider.sample(now);
    if (now > 350) {
      const speed = (x - previous) * hz;
      assert(Math.abs(speed - 12) < .01, 'Uneven remote speed at ' + hz + ' Hz');
    }
    previous = x;
  }
}

// The server can send the previous position just before a new one arrives.
// A turn in the next update must not cause a one-frame sideways jump.
const turn = riderMotion(pose(0));
turn.push(100, pose(100));
let last = turn.sample(300);
for (let ms = 305; ms <= 705; ms += 5) {
  if (ms === 395) turn.push(300, { ...pose(300), x: 1.2, z: 2.4 });
  if (ms === 495 || ms === 595) {
    const at = ms - 95;
    turn.push(at, { ...pose(at), x: 1.2, z: (at - 100) * .012 });
  }
  const current = turn.sample(ms);
  assert(Math.hypot(current.x - last.x, current.z - last.z) <= 12 * 1.45 * .005 + 1e-9);
  last = current;
}

assert(Math.hypot(last.x - 1.2, last.z - 4.8) < .01);

// A second of queued packets arriving all at once must not teleport a rider.
const burst = riderMotion(pose(0));
let previous = 0;
for (let ms = 0; ms <= 5000; ms += 10) {
  if (ms === 2000) for (let at = 1000; at < 2000; at += 100) burst.push(at, pose(at));
  if (ms % 100 === 0 && (ms < 1000 || ms >= 2000)) burst.push(ms, pose(ms));
  const { x } = burst.sample(ms);
  assert(x >= previous && x - previous < .18);
  previous = x;
}
assert(Math.abs(previous - pose(5000 - 205).x) < .01);

const track = riderMotion({ ...pose(0), heading: Math.PI - .1 });
track.push(100, { ...pose(100), heading: -Math.PI + .1, air: 1 });
const mid = track.sample(255);
assert(Math.abs(Math.abs(mid.heading) - Math.PI) < .01);
assert.equal(mid.air, .5);
const stalled = track.sample(1000);
assert(stalled.x >= 1.2 && stalled.x <= 2.17);
assert.equal(stalled.air, 1);
assert.deepEqual(stalled, track.sample(5000));
track.push(5100, pose(5100));
assert.equal(track.sample(5100).x, pose(5100).x);
track.push(5200, pose(0));
assert.equal(track.sample(5200).x, 0);
track.push(5300, { ...pose(100), v: 0 });
assert.equal(track.sample(6000).x, 1.2);
console.log('Remote motion passed at 30, 60, 90 and 120 Hz.');
