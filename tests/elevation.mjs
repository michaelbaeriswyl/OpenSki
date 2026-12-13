import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync, gzipSync} from 'node:zlib';
import {elevation} from '../src/world/elevation.js';
import {compactGrid} from '../tools/elevation.mjs';

async function check(source, side, absolute) {
  const packed = compactGrid(source, side, absolute);
  assert.ok(packed.length <= source.length);
  const actual = await elevation(packed, side, absolute);
  assert.ok(Buffer.from(actual.buffer).equals(gunzipSync(source)), 'Elevation values changed');
  return packed;
}

{
  const id = 'schwarzsee';
  const {layers} = JSON.parse(readFileSync('mountains/' + id + '/manifest.json'));
  for (const key of ['height', 'horizon']) {
    const {path, side} = layers[key];
    const source = readFileSync(path);
    const packed = await check(source, side, key === 'horizon');
    console.log(id, key, source.length, '→', packed.length, 'bytes');
    assert.ok(packed.length < source.length * 0.75, 'Check compression of surveyed terrain');
  }
}

// Include wraparound, both escape boundaries, a row join and the last cell.
const side = 256;
const samples = new Int16Array(side ** 2);
let seed = 42;
for (let i = 0; i < samples.length; i++) {
  seed = Math.imul(seed, 1664525) + 1013904223;
  samples[i] = (seed >>> 28) + (i >= side ? samples[i - side] : 0);
}
samples.set([-128, -127, 127, 128, 32767, -32768], side - 2);
samples[samples.length - 1] = -32768;
for (const absolute of [true, false]) {
  const packed = await check(gzipSync(samples), side, absolute);
  assert.equal(packed[0], 1);
  const delta = gunzipSync(packed.subarray(1));
  const corrupt = data => Buffer.concat([Buffer.from([1]), gzipSync(data)]);
  await assert.rejects(elevation(corrupt(delta.subarray(0, -1)), side, absolute), /Invalid elevation/);
  await assert.rejects(elevation(corrupt(Buffer.concat([delta, Buffer.of(0)])), side, absolute), /Invalid elevation/);
}
const flat = gzipSync(Buffer.alloc(2));
assert.equal(await check(flat, 1, false), flat);
await assert.rejects(elevation(flat, side + 1, true), /grid size/);
console.log('Both grids round-trip exactly. Raw fallback and invalid streams checked.');
