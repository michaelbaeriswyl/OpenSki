export async function unpack(bytes, Type) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Type(await new Response(stream).arrayBuffer());
}

export async function elevation(bytes, side, absolute) {
  const count = side * side;
  if (bytes[0] !== 1 && bytes[0] !== 2) {
    const raw = await unpack(bytes, Int16Array);
    if (raw.length !== count) throw Error('Unexpected elevation grid size');
    return raw;
  }
  const delta = await unpack(bytes.subarray(1), Int8Array);
  const grid = new Int16Array(count);
  if (bytes[0] === 2) {
    await unpackTiles(delta, side, grid);
  } else {
    let pos = 0;
    for (let i = 0; i < count; i++) {
      let value = delta[pos++];
      if (value === -128) value = (delta[pos++] & 255) | (delta[pos++] << 8);
      grid[i] = value + (i < side ? 0 : grid[i - side]);
    }
    if (pos !== delta.length) throw Error('Invalid elevation differences');
  }
  // The terrain loader expects horizontal differences for near heights
  // and absolute heights for the horizon.
  if (absolute) {
    for (let row = 0; row < count; row += side) {
      for (let i = row + 1; i < row + side; i++) grid[i] += grid[i - 1];
    }
  }
  return grid;
}

async function unpackTiles(delta, side, grid) {
  // Each tile appears in survey order, so the row above is already
  // decoded even when the two tiles use different streams.
  const offsets = new Uint32Array(16);
  const header = new DataView(delta.buffer, delta.byteOffset, delta.byteLength);
  let tile = 64, end = tile + Math.ceil(side / 8) ** 2;
  const invalid = () => { throw Error('Invalid elevation tiles'); };
  if (end > delta.length) invalid();
  for (let i = 0; i < offsets.length; i++) {
    offsets[i] = end;
    end = header.getUint32(i * 4, true);
    if (end < offsets[i] || end > delta.length) invalid();
  }
  if (end !== delta.length) invalid();
  // Keep a large survey from monopolizing the menu. Complete whole rows
  // of tiles before yielding so the saved offsets never split a tile.
  let deadline = performance.now() + 6;
  for (let y = 0; y < side; y += 8) {
    if (y && performance.now() >= deadline) {
      if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
      else await new Promise(resolve => setTimeout(resolve, 0));
      deadline = performance.now() + 6;
    }
    for (let x = 0; x < side; x += 8) {
      const group = delta[tile++];
      if (group < 0 || group >= offsets.length) invalid();
      let at = offsets[group];
      const width = Math.min(8, side - x);
      for (let j = y; j < Math.min(y + 8, side); j++) {
        const start = j * side + x;
        for (let i = start; i < start + width; i++) {
          let d = delta[at++];
          if (d === -128) d = (delta[at++] & 255) | (delta[at++] << 8);
          grid[i] = d + (j ? grid[i - side] : 0);
        }
      }
      offsets[group] = at;
    }
  }
  for (let i = 0; i < offsets.length; i++) {
    if (offsets[i] !== header.getUint32(i * 4, true)) invalid();
  }
}
