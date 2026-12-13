import assert from 'node:assert/strict';
import * as T from 'three';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {makeBoard} from '../../src/athletes/board.js';
import {makeStance} from '../../src/athletes/stance.js';
import {makeRider} from '../../src/athletes/rider.js';
import {collider} from '../../src/physics/collision.js';
import {full} from '../../src/world/terrain.js';

export function checkImpact(){
  const t={x:3006,z:3006,h:26,y:1200};
  const trees=[];trees[250*500+250]=t;
  const land={trees,height:()=>1200,slope:()=>({gx:0,gz:0,degrees:0,bearing:0})};
  land.sweep=collider([],[],trees,()=>false,land.height);
  for(const sport of ['ski','board'])for(const offset of [-.32,.32]){
    const mount=new T.Group(),pose=sport==='ski'?makeRider(mount):makeBoard(mount,null,null,land);
    const stanceFor=makeStance(land);
    const s={...start(land,{x:t.x+offset,z:t.z+1.7,heading:0}),sport,v:18};
    const minima={},time={};
    for(let i=0;i<240;i++){
      stepRun(land,full,s,{turn:0,tuck:false,brake:false},1/120);
      mount.position.set(s.x,s.y+s.air,s.z);mount.rotation.y=-s.heading;
      if(sport==='board')pose(s,1/120);
      else{
        const stance=stanceFor(s,1/120);
        pose(new T.Vector3(),0,stance.pitch,stance.roll,{...s,stance});
      }
      mount.updateMatrixWorld();
      const sample=(key,value)=>{
        if(value<(minima[key]??Infinity)){minima[key]=+value.toFixed(3);time[key]=i}
      };
      mount.traverse(m=>{
        const r={glove:.07,thigh:.11,forearm:.09,upper:.10,shell:.18,helmet:.155}[m.name];
        if(!r)return;
        const p=m.getWorldPosition(new T.Vector3());
        sample(m.name,p.y-t.y);sample(m.name+'Gap',Math.hypot(p.x-t.x,p.z-t.z)-.015*t.h-r);
      });
    }
    const gaps=Object.entries(minima).filter(([k])=>k.endsWith('Gap'));
    for(const [k,v] of gaps)assert.ok(v>0,sport+' '+k+' at tick '+time[k]);
    assert.ok(minima.helmet>.28&&minima.thigh>.11&&minima.shell>.17);
    assert.ok(minima.glove>.045&&minima.glove<.17);
    console.log(sport,offset,'minimum joint clearance',Math.min(...gaps.map(([,v])=>v)),'m');
    assert.ok(s.crashes===1&&!s.fall&&!s.end);
  }
}
