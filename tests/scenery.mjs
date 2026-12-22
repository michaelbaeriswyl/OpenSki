import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {setSpruce,winterCrown,winterTexture} from '../src/rendering/winter-spruce.js';
import {setFabric,reliefMap} from '../src/rendering/scan-fit.mjs';
import {forestFill} from '../src/rendering/forest-fill.js';
import {settings} from '../src/rendering/look.js';
import {terrain} from '../src/world/terrain.js';
import {features} from '../src/world/region.js';

const bytes=path=>new Uint8Array(gunzipSync(readFileSync(path)));
const atlas=bytes('src/rendering/assets/spruce.gz');
const cloth=bytes('src/rendering/assets/fabric.gz');
assert.throws(()=>setFabric(cloth.subarray(1)),/fabric size/);
assert.throws(()=>setSpruce(atlas.subarray(0,atlas.length-1)),/atlas size/);
const invalid=atlas.slice();
invalid[invalid.length-1]=64;
assert.throws(()=>setSpruce(invalid),/palette index/);
setSpruce(atlas);
setFabric(cloth);
assert.equal(reliefMap().image.data.length,6*128*128);
const pixels=winterTexture().image.data;
assert.equal(pixels.length,2400*2400*2);
for(let i=0;i<pixels.length;i+=2){
  const index=atlas[atlas.length-2400*2400+i/2];
  if(pixels[i+1]!==Number(index!==0)*255)assert.fail('Spruce coverage changed');
}
for(const detail of [true,false]){
  const g=winterCrown(detail);
  assert(g.attributes.position.array.every(Number.isFinite));
  assert(g.index.count>0&&g.index.count%3===0);
  g.dispose();
}

// Extra stems and collision detection must use the same survey cells.
const layers=['height','horizon','water','trees'].map((name,i)=>{
  const data=bytes('mountains/schwarzsee/'+name+'.gz');
  return i<2?new Int16Array(data.buffer):data;
});
const land=terrain(...layers,features,world=>forestFill(world,settings.forestFill));
let count=0;
for(const tree of land.scatter){
  if(!tree.supplemental)continue;
  const {x,z}=tree;
  assert.equal(land.trees[Math.floor(x/12)+500*Math.floor(z/12)],tree);
  assert.equal(land.obstacle(x,z),'Tree');
  assert.equal(land.packed(x,z),0);
  assert(!land.lake(x,z));
  count++;
}
assert(count>0);
console.log('Verified both spruce meshes, atlas coverage, garment detail and',count,'extra tree contacts.');
