import assert from 'node:assert/strict';
import * as T from 'three';
import {makeRider} from '../../src/athletes/rider.js';
import {advance,start} from '../../src/physics/physics.js';
import {makeStance} from '../../src/athletes/stance.js';
import {full,rad} from '../../src/world/terrain.js';

// Exercise the rendered skis in the instantaneous heading frame. A change
// to braking force or stance metadata alone must not satisfy this test.
export function checkBrake(land){
  const mount=new T.Group(),pose=makeRider(mount),skis=[],legs=[];
  mount.traverse(m=>{
    if(m.geometry?.attributes.position.count===324)skis.push(m);
    if(m.geometry?.attributes.position.count===612&&m.material.color.getHex()===0x192831)legs.push(m);
  });
  assert.equal(skis.length,2);assert.equal(legs.length,4);
  const dt=1/120,origin=new T.Vector3(),point=new T.Vector3();
  const flat={height:()=>1250,slope:()=>({gx:0,gz:0,bearing:0}),obstacle:()=>''};
  const tick=(terrain,s,brake,turn=0,jump=false)=>advance(terrain,full,s,{turn,brake,tuck:false,jump},dt);
  function capture(terrain){
    const stanceFor=makeStance(terrain);
    return s=>{
      const stance=stanceFor(s,dt);
      mount.position.set(s.x,s.y+s.air,s.z);mount.rotation.y=-s.heading;
      pose(origin,0,stance.pitch,stance.roll,{...s,stance});
      mount.updateMatrixWorld();
      for(const leg of legs)assert.ok(Math.abs(leg.scale.y-.42)<1e-6,'leg length changed under braking');
      const c=Math.cos(s.heading),d=Math.sin(s.heading);
      const edges=skis.map((m,i)=>{
        const pos=m.geometry.attributes.position;
        const xs=[];
        let gap=Infinity;
        for(let k=0;k<pos.count;k+=4){
          for(const e of [0,3]){
            point.fromBufferAttribute(pos,k+e).applyMatrix4(m.matrixWorld);
            gap=Math.min(gap,point.y-terrain.height(point.x,point.z));
            if(e===(i?0:3))xs.push((point.x-s.x)*c+(point.z-s.z)*d);
          }
        }
        const axis=point.set(0,0,-1).transformDirection(m.matrixWorld);
        return {xs,gap,yaw:Math.atan2(axis.x*c+axis.z*d,-axis.z*c+axis.x*d)/rad};
      });
      const [a,b]=edges;
      const width=k=>b.xs[k]-a.xs[k];
      return {angle:a.yaw-b.yaw,bias:a.yaw+b.yaw,tail:width(4),tip:width(75),gap:Math.max(Math.abs(a.gap),Math.abs(b.gap)),clearance:Math.min(...b.xs.map((x,k)=>x-a.xs[k]))};
    };
  }
  function trial(duration){
    const s={...start(flat,{x:3000,z:3000,heading:0}),v:24};
    const draw=capture(flat),poses=[draw(s)];
    for(let i=0;i<duration+90;i++){
      tick(flat,s,i<duration);
      const p=draw(s);
      assert.ok(p.gap<.012&&p.clearance>.035,'contact or tip overlap');
      assert.ok(Math.abs(p.bias)<1e-6,'asymmetric wedge');
      poses.push(p);
    }
    assert.ok(Math.abs(s.x-3000)<1e-7&&Math.abs(s.heading)<1e-7,'brake steered skier');
    return {poses,speed:s.v,peak:poses[duration],visible:poses.filter(p=>p.angle>3).length/120};
  }
  const tap=trial(12),hold=trial(150);
  console.log('Brake tap / hold',tap.peak.angle.toFixed(1),hold.peak.angle.toFixed(1),'degrees,',tap.visible.toFixed(2),hold.visible.toFixed(2),'s visible');
  assert.ok(tap.peak.angle>5&&tap.peak.angle<14&&tap.visible<.45);
  assert.ok(hold.peak.angle>15&&hold.peak.angle<24&&hold.visible>1.2);
  assert.ok(hold.peak.tail>.62&&hold.peak.tip<.17,'missing pizza silhouette');
  assert.ok(hold.poses.slice(60,151).every(p=>p.angle>15),'holding brake lost the wedge');
  assert.ok(hold.speed<tap.speed-5,'longer brake did not slow skier');
  for(const {poses} of [tap,hold]){
    assert.ok(poses.at(-1).angle<.4,'did not release');
    assert.ok(poses.slice(1).every((p,i)=>Math.abs(p.angle-poses[i].angle)<1.6),'brake popped');
  }
  const stopped={...start(flat,{x:3000,z:3000,heading:0}),v:6};
  const stopPose=capture(flat);
  for(let i=0;i<180;i++)tick(flat,stopped,true);
  assert.equal(stopped.v,0);
  assert.ok(stopPose(stopped).angle>15,'held wedge collapsed at rest');
  for(let i=0;i<90;i++)tick(flat,stopped,false);
  assert.ok(stopPose(stopped).angle<.4,'wedge stuck at rest');
  const air={...start(flat,{x:3000,z:3000,heading:0}),v:10};
  const draw=capture(flat);
  for(let i=0;i<48;i++)tick(flat,air,true,0,i===0);
  assert.ok(air.air>.22&&air.air<.25&&Math.abs(draw(air).angle)<7,'braking posed a wedge in flight');

  let worst=0,tips=Infinity,frames=0,flying=0;
  for(const [x,z,heading] of [[4500,3540,295],[2750,3760,302],[4360,3590,280],[4855,4186,289]]){
    for(const turn of [0,-.8,.8]){
      const s={...start(land,{x,z,heading:heading*rad}),v:18},draw=capture(land);
      for(let i=0;i<180;i++){
        tick(land,s,i<120,turn);
        assert.equal(s.end,'');
        const p=draw(s);
        if(s.air)flying++;
        else worst=Math.max(worst,p.gap);
        tips=Math.min(tips,p.clearance);frames++;
      }
    }
  }
  console.log('Brake terrain frames',frames,'worst gap',Math.round(worst*1000),'mm, closest tips',Math.round(tips*1000),'mm');
  assert.ok(frames-flying>1600,'insufficient grounded braking coverage');
  assert.ok(worst<.025&&tips>.018,'contact lost or skis crossed under braking');
}
