import * as T from 'three';
import { raceTracks } from './tracks.js';
import { runningBases } from '../rendering/track-front.js';
import { riderPack } from './pack.js';
import { finishFlags, ribbon } from './line.js';
import { start } from '../physics/physics.js';
import { makeRider } from '../athletes/rider.js';
import { makeBoard } from '../athletes/board.js';
import { makeStance } from '../athletes/stance.js';
import { paintJacket } from '../athletes/outfit.js';

function opponent(land, sport, player, mark) {
  const group = new T.Group(), origin = new T.Vector3();
  const board = sport === 'board';
  const animate = board ? makeBoard(group, null, null, land, true)
    : makeRider(group, null, null, land, null, true);
  const deck = board && runningBases(group)[0];
  const stanceFor = makeStance(land);
  const s = { ...start(land, player.pose), sport };
  paintJacket(group, player.id);
  const parts = [];
  group.traverse(o => { if (o.isMesh) parts.push(o); });

  const jacket = parts.find(part => part.material.name === 'jacket').material.color;

  function update(pose, dt) {
    Object.assign(s, pose);
    s.y = land.height(s.x, s.z);
    s.t += dt;
    s.course = s.heading;
    s.compress = Math.min(1, .45 * Math.abs(s.edge) + .4 * s.brake);
    group.position.set(s.x, s.y + s.air, s.z);
    group.rotation.y = -s.heading;
    let halfTrack;
    if (board) animate(s, dt);
    else {
      const stance = stanceFor(s, dt, s.v < 2.8);
      halfTrack = stance.halfTrack;
      animate(origin, 0, stance.pitch, stance.roll, { ...s, stance });
    }
    group.updateMatrixWorld();
    mark(pose, halfTrack, deck);
  }
  return { parts, jacket, update, stop: () => mark(null) };
}

export function raceView(scene, land, race, contact) {
  const root = new T.Group();
  root.add(ribbon(land, race.course), finishFlags(land, race.course));
  // Keep animation history attached to each rider through every overtake.
  const others = new Map();
  const tracks = raceTracks(root, land.height, contact, race.sport === 'board', race.players.length - 1);
  for (const p of race.players) {
    if (p.id !== race.id) others.set(p.id, opponent(land, race.sport, p, tracks(others.size)));
  }
  const pack = riderPack(root, others.values().next().value?.parts ?? [], others.size);
  scene.add(root);
  return {
    race,
    update(local, dt) {
      for (const p of race.players) {
        const actor = others.get(p.id);
        if (!actor) continue;
        if (p.out || p.offline || p.time != null) { actor.stop(); continue; }
        const { x, z, air } = p.pose;
        const gap = Math.hypot(x - local.x, z - local.z, air - local.air);
        if (gap >= 130) { actor.stop(); continue; }
        actor.update(p.pose, dt);
        if (gap <= .25) continue;
        const coverage = T.MathUtils.smoothstep(gap, .25, .85) * (1 - T.MathUtils.smoothstep(gap, 105, 130));
        pack.add(actor.parts, coverage, actor.jacket);
      }
      pack.flush();
    },
    dispose() {
      scene.remove(root);
      const resources = new Set();
      root.traverse(o => {
        if (o.isInstancedMesh) o.dispose();
        if (o.isMesh) { resources.add(o.material); resources.add(o.geometry); }
      });
      for (const resource of resources) resource.dispose();
    }
  };
}
