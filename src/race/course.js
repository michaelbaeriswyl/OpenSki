// A race follows an ordered chain of mapped ways. Keep both ends clear
// of lift stations and leave room to glide past the finish.
export function courses(runs, routes) {
  const ways = new Map(runs.map(run => [run.id, run]));
  return routes.map(({ name, start, ids }) => {
    const segments = [];
    let length = 0, last;
    for (const id of ids) {
      const { points, grade } = ways.get(id);
      if (last && (last[0] !== points[0][0] || last[1] !== points[0][1]))
        throw Error('Disconnected race course');
      for (let i = 1; i < points.length; i++) {
        const [x, z] = points[i - 1], [u, v] = points[i];
        const size = Math.hypot(u - x, v - z);
        if (!size) continue;
        segments.push({ x, z, dx: (u - x) / size, dz: (v - z) / size, at: length, size, grade });
        length += size;
      }
      last = points.at(-1);
    }
    const finish = length - 25;
    if (!Number.isFinite(start) || start < 0 || finish - start < 100) throw Error('Invalid race start');
    return { name, segments, start, finish };
  });
}

export function pointAt(course, distance, side = 0) {
  const b = course.segments.find(s => s.at + s.size >= distance) ?? course.segments.at(-1);
  return {
    x: b.x + b.dx * (distance - b.at) - b.dz * side,
    z: b.z + b.dz * (distance - b.at) + b.dx * side,
    heading: Math.atan2(b.dx, -b.dz), grade: b.grade
  };
}

// Only consider nearby sections in course order, even at a hairpin.
export function project(course, x, z, progress, ahead) {
  let distance = Infinity, along = progress;
  for (const b of course.segments) {
    if (b.at > progress + ahead || b.at + b.size < progress - 20) continue;
    const u = x - b.x, v = z - b.z;
    const t = Math.max(0, Math.min(b.size, progress + ahead - b.at, u * b.dx + v * b.dz));
    const d = Math.hypot(u - t * b.dx, v - t * b.dz);
    if (d < distance) { distance = d; along = b.at + t; }
  }
  return { distance, along };
}

export const finishHalfWidth = 10;

// Intersect the swept path with the actual stripe, even between packets.
export function crossing(course, from, to) {
  const end = pointAt(course, course.finish);
  const dx = Math.sin(end.heading), dz = -Math.cos(end.heading);
  const signed = p => (p.x - end.x) * dx + (p.z - end.z) * dz;
  const a = signed(from), b = signed(to);
  if (a >= 0 || b < 0) return;
  const t = -a / (b - a);
  const x = from.x + t * (to.x - from.x), z = from.z + t * (to.z - from.z);
  if (Math.hypot(x - end.x, z - end.z) <= finishHalfWidth) return t;
}
