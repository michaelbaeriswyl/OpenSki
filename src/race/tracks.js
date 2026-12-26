import * as T from 'three';
import { boardSweep } from '../rendering/track-front.js';

// Each rider owns a ring of cross sections. The whole field shares one draw.
// Use the same snow mask as the local tracks without deforming the player's terrain.
const rows = 128;
const shades = [0xd4e1ef, 0xf9fcff, 0x7792b8, 0x91a9ca, 0xf6fbff, 0xd4e1ef];
const ski = [-.105, -.067, -.038, .035, .068, .105];

export function raceTracks(root, height, contact, board, count, light) {
  const width = board ? 6 : 12;
  const stride = board ? 30 : 60;
  const geometry = new T.BufferGeometry();
  const position = new T.BufferAttribute(new Float32Array(count * rows * width * 3), 3);
  const color = new T.BufferAttribute(new Float32Array(count * rows * width * 4), 4);
  const index = new T.BufferAttribute(new Uint16Array(count * rows * stride), 1);
  const palette = shades.map(hex => new T.Color(hex));
  for (let i = 0; i < color.count; i++) {
    const j = i % 6, c = palette[j];
    color.setXYZW(i, c.r, c.g, c.b, j === 0 || j === 5 ? 0 : .27);
  }
  geometry.setAttribute('position', position.setUsage(T.DynamicDrawUsage));
  geometry.setAttribute('color', color);
  geometry.setIndex(index.setUsage(T.DynamicDrawUsage));
  const material = new T.MeshBasicMaterial({
    vertexColors: true, side: T.DoubleSide, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
  });
  material.forceSinglePass = true;
  if (contact) material.onBeforeCompile = contact.clip;
  const mesh = new T.Mesh(geometry, material);
  if (contact && light) {
    const pressed = new Uint8Array(color.count);
    for (let i = 0; i < pressed.length; i++) pressed[i] = i % 6 === 2 || i % 6 === 3 ? 1 : 0;
    geometry.setAttribute('pressed', new T.BufferAttribute(pressed, 1));
    light(mesh);
  }
  mesh.name = 'Race tracks';
  mesh.frustumCulled = false;
  root.add(mesh);

  return function rider(slot) {
    let cursor = 0, previous = null;
    return function mark(pose, halfTrack, deck) {
      if (!pose || pose.air > 0 || pose.v < .1) {
        previous = null;
        return;
      }
      const { x, z, heading } = pose;
      const gap = previous ? Math.hypot(x - previous.x, z - previous.z) : Infinity;
      if (gap < .42) return;
      if (contact && !contact.snow(x, z)) { previous = null; return; }
      const c = Math.cos(heading), d = Math.sin(heading);
      const waist = board ? Math.max(.145, boardSweep(deck, c, d)) : 0;
      const row = slot * rows + cursor;
      const next = slot * rows + (cursor + 1) % rows;
      const start = row * width;
      for (let i = 0; i < width; i++) {
        const j = i % 6;
        const w = board ? (j < 3 ? -1 : 1) * (waist + Math.max(0, Math.abs(j - 2.5) - .5) * .045)
          : (i < 6 ? -halfTrack : halfTrack) + ski[j];
        const u = x + c * w, v = z + d * w;
        position.setXYZ(start + i, u, height(u, v) + (j === 1 || j === 4 ? .032 : .021), v);
      }
      // Indices belong to the incoming segment. Sever the old tail before
      // recycling a row, and never bridge resets, jumps or a lost connection.
      const offset = row * stride;
      index.array.fill(0, next * stride, (next + 1) * stride);
      if (gap <= 4 && (!contact || contact.snow((x + previous.x) / 2, (z + previous.z) / 2))) {
        let k = offset;
        for (let i = 1; i < width; i++) {
          if (i === 6) continue;
          const a = previous.start + i, b = start + i;
          index.array[k++] = a - 1; index.array[k++] = a; index.array[k++] = b;
          index.array[k++] = b; index.array[k++] = b - 1; index.array[k++] = a - 1;
        }
      } else index.array.fill(0, offset, offset + stride);
      position.addUpdateRange(start * 3, width * 3);
      index.addUpdateRange(offset, stride);
      index.addUpdateRange(next * stride, stride);
      position.needsUpdate = index.needsUpdate = true;
      previous = { x, z, start };
      cursor = (cursor + 1) % rows;
    };
  };
}
