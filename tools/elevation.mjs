import {constants, gunzipSync, gzipSync} from 'node:zlib';

// Only the browser bundle changes. The source grids and their hashes stay intact.
export function compactGrid(source, side, absolute) {
  const count = side * side;
  const raw = gunzipSync(source, {maxOutputLength: count * 2});
  if (raw.length !== count * 2) throw Error('Unexpected elevation grid size');
  const grid = new Int16Array(raw.buffer, raw.byteOffset, count);
  const bytes = new Uint8Array(count * 3);
  let end = 0;
  // Near heights already contain horizontal differences. Apply that step
  // to the absolute horizon first, then difference both grids vertically.
  if (absolute) {
    for (let i = count - 1; i > 0; i--) {
      if (i % side) grid[i] -= grid[i - 1];
    }
  }
  for (let i = 0; i < count; i++) {
    const delta = grid[i] - (i < side ? 0 : grid[i - side]);
    if (delta >= -127 && delta <= 127) {
      bytes[end++] = delta;
    } else {
      // -128 escapes to a full 16-bit difference, modulo 65536.
      bytes[end++] = 128;
      bytes[end++] = delta;
      bytes[end++] = delta >> 8;
    }
  }
  const encoded = gzipSync(bytes.subarray(0, end), {strategy: constants.Z_RLE, memLevel: 9});
  // Raw gzip starts with 0x1f. Prefix the compact stream with version 1.
  const plain = encoded.length + 1 < source.length ? Buffer.concat([Buffer.from([1]), encoded]) : source;
  if (side < 512) return plain;
  const grouped = groupTiles(grid, side, end);
  return grouped.length + 1 < plain.length ? Buffer.concat([Buffer.from([2]), grouped]) : plain;
}

// Put tiles of similar roughness in the same deflate blocks. Smooth snow
// has very different delta frequencies from buildings and cliff faces.
// The original signed deltas are preserved, including the escape byte.
function groupTiles(grid, side, length) {
  const tiles = Math.ceil(side / 8) ** 2;
  const data = Buffer.alloc(64 + tiles + length);
  const sizes = new Uint32Array(16);
  const delta = i => grid[i] - (i < side ? 0 : grid[i - side]);
  let tile = 64;
  for (let y = 0; y < side; y += 8) for (let x = 0; x < side; x += 8) {
    const bottom = Math.min(side, y + 8), right = Math.min(side, x + 8);
    let sum = 0, size = 0;
    for (let j = y; j < bottom; j++) for (let k = x; k < right; k++) {
      const d = Math.abs(delta(j * side + k));
      sum += Math.min(80, d);
      size += d > 127 ? 3 : 1;
    }
    const average = sum / ((bottom - y) * (right - x));
    const group = Math.max(0, Math.min(15, Math.floor(3 * Math.log2(.5 + average))));
    data[tile++] = group;
    sizes[group] += size;
  }
  const positions = new Uint32Array(16);
  let start = tile;
  for (let i = 0; i < sizes.length; i++) {
    positions[i] = start;
    start += sizes[i];
    data.writeUInt32LE(start, 4 * i);
  }
  tile = 64;
  for (let y = 0; y < side; y += 8) for (let x = 0; x < side; x += 8) {
    const group = data[tile++];
    let at = positions[group];
    for (let j = y; j < Math.min(y + 8, side); j++) for (let k = x; k < Math.min(x + 8, side); k++) {
      const d = delta(j * side + k);
      if (Math.abs(d) <= 127) data[at++] = d;
      else {
        data[at++] = 128;
        data[at++] = d;
        data[at++] = d >> 8;
      }
    }
    positions[group] = at;
  }
  return gzipSync(data, {strategy: constants.Z_RLE, memLevel: 9});
}
