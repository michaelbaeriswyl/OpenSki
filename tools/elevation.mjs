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
  return encoded.length + 1 < source.length ? Buffer.concat([Buffer.from([1]), encoded]) : source;
}
