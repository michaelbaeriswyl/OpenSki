import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {makeRider} from '../../src/athletes/rider.js';
import {makeStance} from '../../src/athletes/stance.js';
import {advance,start} from '../../src/physics/physics.js';
import {full,rad} from '../../src/world/terrain.js';

export function checkStance(land){
  const mount=new Group(),pose=makeRider(mount),origin=new Vector3(),point=new Vector3(),left=new Vector3(),right=new Vector3();
  const boots=mount.getObjectsByProperty('name','ski-boot');
  assert.equal(boots.length,2);
  let error=0,gap=0,baseGap=0,clearance=Infinity,frames=0;
  function draw(s,stance,terrain){
    mount.position.set(s.x,s.y+s.air,s.z);mount.rotation.y=-s.heading;
    pose(origin,0,stance.pitch,stance.roll,{...s,stance});
    mount.updateMatrixWorld();
    const lateral=p=>(p.x-s.x)*Math.cos(s.heading)+(p.z-s.z)*Math.sin(s.heading);
    const width=lateral(boots[1].getWorldPosition(point))-lateral(boots[0].getWorldPosition(point));
    if(terrain&&!s.air){
      frames++;
      error=Math.max(error,Math.abs(width-2*stance.halfTrack));
      const edges=boots.map((boot,i)=>{
        const ski=boot.children[0],p=ski.geometry.attributes.position;
        let low=Infinity,base=Infinity,inner=Infinity;
        // A seam can support the middle of the base with both edges clear.
        for(let j=0;j<p.count;j+=4){
          left.fromBufferAttribute(p,j).applyMatrix4(ski.matrixWorld);
          right.fromBufferAttribute(p,j+3).applyMatrix4(ski.matrixWorld);
          for(let k=0;k<=4;k++){
            point.lerpVectors(left,right,k/4);
            const d=point.y-terrain.height(point.x,point.z);
            base=Math.min(base,d);
            if(k===0||k===4){
              low=Math.min(low,d);
              inner=Math.min(inner,(i?1:-1)*lateral(point));
            }
          }
        }
        baseGap=Math.max(baseGap,Math.abs(base));
        gap=Math.max(gap,Math.abs(low));
        return inner;
      });
      clearance=Math.min(clearance,edges[0]+edges[1]);
    }
    return width;
  }
  function sample(edge=0,tuck=0,gx=0,v=16,brake=0){
    const plane={height:x=>1200+gx*(x-3000),slope:()=>({gx,gz:0})};
    const s={...start(plane,{x:3000,z:3000,heading:0}),v,edge,tuck,brake,compress:.45*Math.abs(edge)};
    const stance=makeStance(plane)(s,0);
    return draw(s,stance)/Math.cos(stance.roll);
  }
  const glide=sample(),turn=sample(1),tuck=sample(0,1),bank=sample(0,0,.5);
  let step=0;
  for(const [x,z,heading] of [[4500,3540,295],[4855,4186,289],[2750,3760,302]]){
    const s={...start(land,{x,z,heading:heading*rad}),v:16},stanceFor=makeStance(land);
    let previous;
    for(let i=0;i<180;i++){
      const turn=i<30?0:i<85?1:i<140?-1:0;
      advance(land,full,s,{turn,brake:false,tuck:i<30},1/120);
      assert.equal(s.end,'');
      const stance=stanceFor(s,1/120);
      const width=draw(s,stance,land)/Math.cos(stance.roll);
      if(!s.air&&previous!=null)step=Math.max(step,Math.abs(previous-width));
      previous=s.air?null:width;
    }
  }
  const mm=x=>+(1000*x).toFixed(2);
  console.log('Ski spacing (mm) glide, turn, tuck, traverse',...[glide,turn,tuck,bank].map(mm));
  console.log('Grounded frames',frames,'peak step, track error, edge gap, base gap, minimum clearance (mm)',
    ...[step,error,gap,baseGap,clearance].map(mm));
  assert.ok(Math.abs(glide-.308)<1e-6&&turn-glide>.025&&turn-glide<.05);
  assert.ok(Math.abs(turn-sample(-1))<1e-6&&sample(1,0,0,0)===glide);
  assert.ok(glide-tuck>.008&&glide-tuck<.02&&bank-glide>.01&&bank-glide<.025);
  assert.ok(Math.abs(sample(1,0,0,16,1)-.56)<1e-6,'full wedge width');
  assert.ok(frames>450&&gap<.012&&baseGap<.005&&clearance>.06&&error<1e-6&&step<.006);
}
