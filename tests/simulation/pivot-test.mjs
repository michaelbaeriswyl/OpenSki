import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {makeRider} from '../../src/athletes/rider.js';
import {start,advance} from '../../src/physics/physics.js';
import {makeStance} from '../../src/athletes/stance.js';
import {full,rad} from '../../src/world/terrain.js';

export function checkPivot(){
  const mount=new Group(),pose=makeRider(mount);
  const baskets=mount.getObjectsByProperty('name','basket'),hands=mount.getObjectsByProperty('name','glove');
  const flat={height:()=>1000,slope:()=>({gx:0,gz:0,bearing:0}),sweep:()=>null};
  const origin={x:3000,z:3000,heading:0};
  const input={turn:0,tuck:false,brake:false,jump:false};
  let worstSlip=0,worstDepth=0,step=0,loads=0,minimum=Infinity;
  for(const side of [-1,1])for(const speed of [0,1.5,2.1])for(const slope of [0,.12]){
    const land={...flat,height:(x,z)=>1000+slope*(x-3000),slope:()=>({gx:slope,gz:0,bearing:-Math.PI/2})};
    const stanceFor=makeStance(land),s={...start(land,origin),v:speed};
    const j=side>0?0:1; // Right turn loads the left arm and vice versa.
    let last,anchor,contacts=0,first=0;
    for(let i=0;i<210;i++){
      for(let k=0;k<2;k++)advance(land,full,s,{...input,turn:i<150?side:0},1/120);
      const stance=stanceFor(s,1/60);
      mount.position.set(s.x,s.y,s.z);mount.rotation.y=-s.heading;
      pose(new Vector3(),0,stance.pitch,stance.roll,{...s,stance});
      mount.updateMatrixWorld();
      const glove=hands[j].getWorldPosition(new Vector3());
      const tip=baskets[j].localToWorld(new Vector3(0,0,.069));
      assert.ok(Math.abs(tip.distanceTo(glove)-1.18)<1e-5,'shaft length changed');
      if(last)step=Math.max(step,last.distanceTo(glove));
      last=glove;
      const gap=tip.y-land.height(tip.x,tip.z);
      minimum=Math.min(minimum,gap);
      if(s.pivot?.weight>.9999&&s.pivot.side===side){
        const lateral=v=>((v.x-s.x)*Math.cos(s.heading)+(v.z-s.z)*Math.sin(s.heading))*side;
        assert.ok(lateral(glove)<0&&lateral(tip)<-.3,'turn must use the outside hand and pole');
        assert.ok(Math.hypot(tip.x-s.pivot.x,tip.z-s.pivot.z)<.004,'outside tip missed its anchor');
        const free=baskets[1-j].localToWorld(new Vector3(0,0,.069));
        assert.ok(free.y-land.height(free.x,free.z)>.10,'inside pole also planted');
        if(!anchor){anchor=tip;loads++}
        if(!first)first=i;
        worstSlip=Math.max(worstSlip,tip.distanceTo(anchor));
        worstDepth=Math.max(worstDepth,Math.abs(gap+.018));
        contacts++;
      }else anchor=null;
      if(i===59&&speed===0&&!slope){
        assert.ok(s.heading*side/rad>35&&s.heading*side/rad<65);
        assert.equal(s.travel,0);
      }
    }
    assert.ok(contacts>=15&&first<15,'missing early pole plant');
    assert.ok(!s.pivot,'plant stuck after release');
  }
  console.log('Outside pole turns',{loads,step,worstSlip,worstDepth,minimum});
  assert.ok(loads>=24&&step<.13&&worstSlip<.004&&worstDepth<.003&&minimum>-.04);
  // Combined forward and turn controls on cross slopes should not
  // collapse an elbow or drive the tip through a rising bank.
  let armMin=Infinity,armMax=0,depth=0;
  for(const slope of [-.45,.12,.45,.65])for(const tuck of [true,false])for(const side of [-1,1]){
    const land={...flat,height:(x,z)=>1000+slope*(x-3000),slope:()=>({gx:slope,gz:0,bearing:-Math.PI/2})};
    const stanceFor=makeStance(land),s={...start(land,origin),v:1.5};
    const j=side>0?0:1; // Right turn loads the left arm and vice versa.
    for(let i=0;i<160;i++){
      advance(land,full,s,{...input,turn:side,tuck},1/120);
      const stance=stanceFor(s,1/120);
      pose(new Vector3(),0,stance.pitch,stance.roll,{...s,stance});
      mount.position.set(s.x,s.y,s.z);mount.rotation.y=-s.heading;
      mount.updateMatrixWorld();
      if(!s.pivot?.weight)continue;
      for(const part of ['upper','forearm']){
        const arm=mount.getObjectsByProperty('name',part)[j];
        armMin=Math.min(armMin,arm.scale.y);armMax=Math.max(armMax,arm.scale.y);
      }
      for(const [index,basket] of baskets.entries()){
        const tip=basket.localToWorld(new Vector3(0,0,.069));
        if(index!==j&&s.pivot.load>0)assert.ok(tip.y>land.height(tip.x,tip.z),'dual contact during push');
        depth=Math.max(depth,land.height(tip.x,tip.z)-tip.y);
      }
    }
  }
  console.log('Traverse',armMin,armMax,depth);
  assert.ok(armMin>.30&&armMax<.33&&depth<.025);
  for(const hz of [60,120,240])for(const side of [-1,1]){
    const s=start(flat,origin);
    const turn=(n,sign)=>{for(let i=0;i<n;i++)advance(flat,full,s,{...input,turn:sign},1/hz)};
    turn(hz,side);
    const angle=s.heading*side/rad;
    console.log('Pivot',hz,side,angle);
    assert.ok(angle>35&&angle<65);
    assert.equal(s.pivot.poleSide,-side);
    turn(2*hz,-side);assert.ok(s.heading*side<0);
    assert.equal(s.pivot.poleSide,side,'pole did not switch on reversal');
    turn(hz,0);
    assert.ok(!s.pivot&&s.travel===0&&s.v===0);
    const heading=s.heading;turn(hz,0);assert.equal(s.heading,heading);
  }
  for(const spec of [{v:14},{sport:'board'},{sport:'board',v:2}]){
    const s={...start(flat,origin),...spec};
    for(let i=0;i<120;i++)advance(flat,full,s,{...input,turn:1},1/120);
    assert.ok(!s.pivot);
    if(!spec.v)assert.equal(s.heading,0);
  }
  const s=start(flat,origin);
  for(let i=0;i<30;i++)advance(flat,full,s,{...input,turn:1},1/120);
  assert.ok(s.pivot.load>.9);
  advance(flat,full,s,{...input,turn:1,jump:true},1/120);
  assert.ok(!s.pivot&&s.air>0);
}
