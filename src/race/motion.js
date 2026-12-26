// Only opponents use this delayed clock. Hold enough history to interpolate
// between 100 ms broadcasts even when the riders send at different times.
const delay = 205;
const prediction = 80;

export function riderMotion(initial) {
  const samples = [{ at: 0, pose: initial }];
  let cursor, lastFrame, shown;
  function push(at, pose) {
    const last = samples.at(-1);
    if (!Number.isFinite(at) || at <= last.at) return;
    const gap = at - last.at;
    const distance = Math.hypot(pose.x - last.pose.x, pose.z - last.pose.z);
    // Don't animate a course reset or a long disconnect as a downhill sprint.
    if (gap > 500 || distance > 3 + .065 * gap) {
      samples.length = 0;
      shown = cursor = undefined;
    }
    samples.push({ at, pose });
    if (samples.length > 16) samples.shift();
  }

  function sample(elapsed) {
    // If a backlog arrives together, catch up over several frames rather
    // than crossing every queued position in one frame.
    const desired = Math.min(elapsed - delay, samples.at(-1).at + prediction);
    const dt = elapsed - lastFrame;
    lastFrame = elapsed;
    if (cursor == null || cursor < samples[0].at || dt > 500) cursor = desired;
    else cursor = Math.max(cursor, Math.min(desired, cursor + dt * 1.45));
    const pose = atTime(cursor);
    // A late turn can contradict a predicted straight line. Bound the
    // correction too, except when deliberately resetting the rider.
    if (shown && dt > 0 && dt < 500 && samples.length > 1) {
      const dx = pose.x - shown.x, dz = pose.z - shown.z;
      const limit = Math.max(2, shown.v, pose.v) * 1.45 * dt / 1000;
      const distance = Math.hypot(dx, dz);
      if (distance > limit) {
        shown = { ...pose, x: shown.x + dx * limit / distance, z: shown.z + dz * limit / distance };
        return shown;
      }
    }
    shown = pose;
    return pose;
  }

  function atTime(time) {
    if (samples.length === 1 || time <= samples[0].at) return samples[0].pose;
    let i = 1;
    while (i < samples.length - 1 && samples[i].at < time) i++;
    const a = samples[i - 1], b = samples[i];
    const from = a.pose, to = b.pose;
    const span = b.at - a.at;
    // Coast briefly through a late packet. Never predict a turn or a jump.
    const extra = Math.min(prediction, Math.max(0, time - b.at));
    const t = Math.min(1, (time - a.at) / span);
    const dx = to.x - from.x, dz = to.z - from.z;
    const distance = Math.hypot(dx, dz);
    const travel = distance ? t + Math.min(extra / span, extra * to.v / (1000 * distance)) : t;
    const angle = to.heading - from.heading;
    const blend = key => (from[key] ?? 0) * (1 - t) + (to[key] ?? 0) * t;
    // Pole strokes loop. Cross zero without playing the whole stroke backwards.
    const phase = from.stroke ?? 0;
    const delta = (to.stroke ?? 0) - phase;
    return {
      x: from.x + dx * travel, z: from.z + dz * travel,
      heading: from.heading + Math.atan2(Math.sin(angle), Math.cos(angle)) * t,
      air: from.air + (to.air - from.air) * t,
      v: from.v + (to.v - from.v) * t,
      edge: from.edge + (to.edge - from.edge) * t,
      tuck: blend('tuck'), pole: blend('pole'), brake: blend('brake'),
      stroke: (1 + phase + (delta - Math.round(delta)) * t) % 1
    };
  }
  return { push, sample };
}
