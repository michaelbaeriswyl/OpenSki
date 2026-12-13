import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {makeRider} from '../../src/athletes/rider.js';
import {makeStance} from '../../src/athletes/stance.js';
import {makeBoard} from '../../src/athletes/board.js';
import {start,advance} from '../../src/physics/physics.js';
import {full} from '../../src/world/terrain.js';

// Measure the centre line inside the upturned ends, in the actual
// rendered frame. Subtract the height of the snow at each endpoint.
export function checkJumpPitch(){
  for(const sport of ['ski','board'])for(const grade of [0,.28,.55]){
    const land={height:(x,z)=>1000+(z-3000)*grade,
      slope:()=>({gx:0,gz:grade,bearing:0}),sweep:()=>null};
    const s={...start(land,{x:3000,z:3000,heading:0}),sport,v:13};
    const mount=new Group(),stanceFor=makeStance(land);
    const ski=sport==='ski',draw=ski?makeRider(mount):makeBoard(mount,null,null,land);
    const gear=mount.getObjectsByProperty('name',ski?'ski-boot':'deck');
    assert.equal(gear.length,ski?2:1);
    let lo=Infinity,hi=-Infinity,peak=0,apex,rest,grounded,step=0,previous;
    for(let i=0;i<120;i++){
      if(i>0)advance(land,full,s,{turn:0,tuck:false,brake:false,jump:i===1},1/120);
      mount.position.set(s.x,s.y+s.air,s.z);mount.rotation.y=-s.heading;
      if(ski){
        const stance=stanceFor(s,1/120);
        draw(new Vector3(),0,stance.pitch,stance.roll,{...s,stance});
      }else draw(s,1/120);
      mount.updateMatrixWorld();
      const gaps=gear.map(mesh=>{
        const gap=z=>{
          const p=mesh.localToWorld(new Vector3(0,0,z));
          return p.y-land.height(p.x,p.z);
        };
        return gap(-.58)-gap(.58);
      });
      const mean=gaps.reduce((a,b)=>a+b,0)/gaps.length;
      if(previous!==undefined)step=Math.max(step,Math.abs(mean-previous));
      previous=mean;
      if(!i)rest=mean;
      if(s.air>peak){peak=s.air;apex=mean}
      if(s.air>.16){lo=Math.min(lo,...gaps);hi=Math.max(hi,...gaps)}
      if(i&&!s.air){grounded=mean;break}
    }
    console.log('Nose lead in mm',sport,grade,...[lo,apex,hi,step,grounded].map(n=>Math.round(n*1000)));
    assert.ok(lo>.022&&apex>.065&&hi<.165,'jump needs slight tip lead');
    assert.ok(step<.028&&Math.abs(grounded-rest)<.007,'pitch snapped or persisted after landing');
  }
}
