// Run in its own Node process. Replace only in-memory source arrays
// before loading the field builders, leaving the reference pack intact.
import assert from 'node:assert/strict';
import {features,mountain,pisteLayer,roadsLayer} from '../src/world/region.js';

features.lifts=[];features.roofs=[];features.buildings=[];
mountain.starts=[{name:'Corner',x:100,z:10,heading:90}];
pisteLayer.runs=[];
roadsLayer.roads=[];
const empty=await import('../src/world/pistes.js');
const blank=await import('../src/world/roads.js');
assert.deepEqual(empty.topLift,{name:'Corner',x:100,z:10,heading:Math.PI/2});
assert.equal(empty.pisteField().length,1);
assert.equal(empty.packedAt(empty.pisteField(),0,0),0);
assert.equal(blank.roadField([]).sample(0,0),-4);
assert.deepEqual(empty.starts({}),[]);
const {lifts}=await import('../src/world/lifts.js');
const {chalets}=await import('../src/rendering/chalets.js');
const {markers}=await import('../src/rendering/markers.js');
const {courseGuides}=await import('../src/world/guides.js');
features.guides=courseGuides(features);
assert.equal(features.guides.poles.length,0);
for(const make of [lifts,chalets,markers])make({},features)(100,10);

// Two short ways at opposite corners require full-width raster coverage.
const segments=[[[0,10],[200,10]],[[5800,5990],[6000,5990]]];
pisteLayer.runs=segments.map(points=>({points,grade:'easy'}));
roadsLayer.roads=segments.map(points=>({points,kind:'service'}));
const runs=await import('../src/world/pistes.js?corners');
const streets=await import('../src/world/roads.js?corners');
const groom=runs.pisteField(),roads=streets.roadField([]);
assert.equal(groom.length,runs.pisteGrid.width*runs.pisteGrid.height);
for(const grid of [roads,runs.pisteGrid])assert.ok(grid.width<=4096&&grid.height<=4096);
for(const [[x,z],[u,v]] of segments){
  for(const a of [x,(x+u)/2,u]){
    assert.equal(runs.packedAt(groom,a,z),1);
    assert.ok(roads.sample(a,v)>.65);
  }
}
for(const [x,z] of [[3000,3000],[0,5900],[5900,0],[100,-500],[5900,6200]]){
  assert.equal(runs.packedAt(groom,x,z),0);
  assert.equal(roads.sample(x,z),-4);
}
console.log('Empty vector layers, default heading and full-tile field coverage passed');
