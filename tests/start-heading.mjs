import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {features} from '../src/world/region.js';
import {full,terrain} from '../src/world/terrain.js';
import {segments} from '../src/world/pistes.js';
import {startHeading} from '../src/world/start-heading.js';
import {start} from '../src/physics/physics.js';
import {stepRun} from '../src/physics/run.js';

const layers=['height','horizon','water','trees'].map((key,i)=>{
  const bytes=gunzipSync(readFileSync('mountains/schwarzsee/'+key+'.gz'));
  return i<2?new Int16Array(bytes.buffer,bytes.byteOffset,bytes.length/2):bytes;
});
const land=terrain(...layers,features);
// Sample the centre and both edges of runs, then a separate off-piste grid.
const runs=[],powder=[];
segments(([x,z],[u,v])=>{
  const length=Math.hypot(u-x,v-z);
  for(let d=8;d<length;d+=35){
    const a=x+(u-x)*d/length,b=z+(v-z)*d/length;
    for(const side of [-5,0,5]){
      const px=a+side*(v-z)/length,pz=b-side*(u-x)/length;
      if(!land.obstacle(px,pz))runs.push([px,pz]);
    }
  }
});
for(let x=75;x<6000;x+=225)for(let z=75;z<6000;z+=225){
  if(!land.packed(x,z)&&!land.obstacle(x,z)&&land.slope(x,z).degrees>5)powder.push([x,z]);
}

function evaluate(points,heading){
  let clear=0,downhill=0,completed=0,onRun=0,crashes=0;
  for(const [x,z] of points){
    const angle=heading(land,x,z),dx=24*Math.sin(angle),dz=-24*Math.cos(angle);
    assert(Number.isFinite(angle));
    if(!land.sweep(x,z,dx,dz,0,0,true))clear++;
    if(land.height(x,z)>land.height(x+dx,z+dz))downhill++;
    for(const sport of ['ski','board']){
      const s={...start(land,{x,z,heading:angle}),sport};
      let stayed=true;
      for(let i=0;i<8*120&&s.travel<20&&!s.end&&!s.crashes;i++){
        stepRun(land,full,s,{turn:0,tuck:true,brake:false,jump:false},1/120);
        if(land.packed(s.x,s.z)<.5)stayed=false;
      }
      if(s.crashes)crashes++;
      if(s.travel>=20&&!s.end&&!s.crashes){
        completed++;
        if(stayed)onRun++;
      }
    }
  }
  return {points:points.length,clear,downhill,completed,onRun,crashes};
}
for(const points of [runs,powder]){
  const direct=evaluate(points,(land,x,z)=>land.slope(x,z).bearing);
  const auto=evaluate(points,startHeading);
  console.log(points===runs?'Piste':'Powder',{direct,auto});
  assert(points.length>600);
  assert(auto.clear>=direct.clear&&auto.clear>=.99*auto.points);
  assert(auto.downhill>=direct.downhill);
  assert(auto.completed>=direct.completed&&auto.completed>=.99*2*auto.points);
  assert(auto.crashes<direct.crashes);
  if(points===runs)assert(auto.onRun>=.98*2*auto.points&&auto.onRun>direct.onRun);
}
