export async function unpack(bytes, Type) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Type(await new Response(stream).arrayBuffer());
}

export async function elevation(bytes, side, absolute) {
  const count = side * side;
  if (bytes[0] !== 1) {
    const raw = await unpack(bytes, Int16Array);
    if (raw.length !== count) throw Error('Unexpected elevation grid size');
    return raw;
  }
  const delta = await unpack(bytes.subarray(1), Int8Array);
  const grid = new Int16Array(count);
  let pos = 0;
  for (let i = 0; i < count; i++) {
    let value = delta[pos++];
    if (value === -128) value = (delta[pos++] & 255) | (delta[pos++] << 8);
    grid[i] = value + (i < side ? 0 : grid[i - side]);
  }
  if (pos !== delta.length) throw Error('Invalid elevation differences');
  // The terrain loader expects horizontal differences for near heights
  // and absolute heights for the horizon.
  if (absolute) {
    for (let row = 0; row < count; row += side) {
      for (let i = row + 1; i < row + side; i++) grid[i] += grid[i - 1];
    }
  }
  return grid;
}
