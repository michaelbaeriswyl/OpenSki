import assert from 'node:assert/strict';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {collider} from '../../src/physics/collision.js';
import {full} from '../../src/world/terrain.js';
import {makeStance} from '../../src/athletes/stance.js';
import {makeRider} from '../../src/athletes/rider.js';
import {makeBoard} from '../../src/athletes/board.js';
import {equipmentPose} from '../../src/athletes/equipment.js';
import {Group,Vector3} from 'three';

function impact(sport,type,turn,apply,h,lateral=0,speed=18,crashes=1){
  const tree=type==='Tree',pole=type==='Lift tower',board=sport==='board';
  const trees=[],height=()=>1200,points=pole?[[3006,3006]]:[];
  if(tree)trees[250*500+250]={x:3006,y:1200,z:3006,h};
  const walls=tree||pole?[]:[{x:3006,z:3001,w:18,d:10,c:1,s:0,y:1206}];
  const land={trees,height,slope:()=>({gx:0,gz:0,bearing:0,degrees:0}),lifts:[{points}],
    sweep:collider(walls,points,trees,()=>false,height)};
  const chassis=new Group(),stanceFor=makeStance(land);
  const pose=board?makeBoard(chassis,null,null,land):makeRider(chassis);
  const gear=board?[chassis.getObjectByName('deck')]:
    chassis.getObjectsByProperty('name','ski-boot').map(m=>m.children[0]);
  assert.equal(gear.length,board?1:2);
  assert.ok(gear.every(m=>m.geometry.attributes.position.count>0),'empty equipment mesh');
  const knees=chassis.getObjectsByProperty('name','thigh');
  assert.equal(knees.length,2,'missing knee probes');
  const s={...start(land,{x:3006+lateral,z:3009,heading:0}),sport,v:speed,edge:turn};
  assert.equal(equipmentPose(land,s),s);
  const dt=1/120,p=new Vector3();
  let min=Infinity,knee=Infinity,step=0,last,shift=0,jump=0,previous=0;
  const correction=new Vector3(),lastCorrection=new Vector3(),lastPosition=new Vector3().copy(s);
  let vectorStep=0,renderStep=0;
  function gap(){
    const x=p.x-3006,z=p.z-3006;
    return tree||pole?Math.hypot(x,z)-(tree?.015*h:.66):z;
  }
  for(let i=0;i<240;i++){
    stepRun(land,full,s,{turn,tuck:false,brake:false},dt);
    const render=apply?equipmentPose(land,s):s;
    correction.subVectors(render,s);
    vectorStep=Math.max(vectorStep,correction.distanceTo(lastCorrection));
    renderStep=Math.max(renderStep,lastPosition.distanceTo(render));
    lastCorrection.copy(correction);lastPosition.copy(render);
    const offset=Math.hypot(render.x-s.x,render.z-s.z);
    jump=Math.max(jump,Math.abs(offset-previous));
    previous=offset;
    shift=Math.max(shift,offset);
    chassis.position.set(render.x,render.y,render.z);chassis.rotation.y=-render.heading;
    if(board)pose(render,dt);
    else{
      const stance=stanceFor(render,dt);
      pose(new Vector3(),0,stance.pitch,stance.roll,{...render,stance});
    }
    chassis.updateMatrixWorld();
    for(const m of knees){
      m.getWorldPosition(p);
      knee=Math.min(knee,gap()-.11);
    }
    for(const mesh of gear){
      const points=mesh.geometry.attributes.position;
      for(let j=0;j<points.count;j++){
        p.fromBufferAttribute(points,j).applyMatrix4(mesh.matrixWorld);
        min=Math.min(min,gap());
      }
    }
    if(s.fall){
      if(last)step=Math.max(step,last.distanceTo(chassis.position));
      last=chassis.position.clone();
    }
    if(s.crashes&&!s.fall)break;
    if(!crashes&&i>=71)break; // A pass without a fall clears the post within 0.6 s.
  }
  if(!crashes)assert.ok(s.z<3006,'pass never reached the post');
  assert.equal(s.crashes,crashes,[sport,type,lateral,speed,turn].join(' '));
  assert.ok(!s.end&&!s.fall&&s.v>0);
  return {min,knee,step,shift,jump,vectorStep,renderStep,trajectory:[s.x,s.z,s.v,s.travel,s.heading]};
}
// In both cases the heading ray catches the edge of a collider for a
// fraction of a second while the actual curved path just clears it.
function checkNearMiss(tower){
  const height=()=>1200,h=Math.SQRT1_2;
  const rings=[[[3006,3006],[3003,3003],[3000,3006],[3003,3009]]];
  const walls=tower?[]:[{x:3003,z:3006,w:3*Math.SQRT2,d:3*Math.SQRT2,c:h,s:h,y:1206,rings}];
  const points=tower?[[3006,3006]]:[];
  const land={height,slope:()=>({gx:0,gz:0,bearing:0,degrees:0}),lifts:[{points}],
    sweep:collider(walls,points,[],()=>false,height)};
  const s={...start(land,{x:tower?3007:3006.776,z:3009,heading:0}),sport:'ski',v:18,edge:-1};
  let x=s.x,z=s.z,peak=0,caught=false,cleared=false;
  for(let tick=1;tick<=32;tick++){
    stepRun(land,full,s,{turn:-1,tuck:false,brake:false},1/120);
    assert.ok(!s.end&&!s.crashes);
    if(land.sweep(s.x,s.z,1.1*Math.sin(s.heading),-1.1*Math.cos(s.heading),0,0,true))caught=true;
    else if(caught)cleared=true;
    const pose=equipmentPose(land,s);
    peak=Math.max(peak,Math.hypot(pose.x-x,pose.z-z));
    x=pose.x;z=pose.z;
  }
  console.log(tower?'Tower':'Wall corner','near-miss peak 120 Hz step',peak,'m');
  assert.ok(cleared&&peak<.17,'near miss moved the rider abruptly');
}
// At this lift the rider passes between two nearby posts. A change in
// direction can be invisible when checking only the length of the offset.
function checkCrowdedTower(land){
  const s={...start(land,{x:3364.35,z:3391.35,heading:0}),sport:'ski',v:18};
  const lastPosition=new Vector3(),lastCorrection=new Vector3(),correction=new Vector3();
  let vectorStep=0,renderStep=0;
  for(let tick=1;tick<=7;tick++){
    stepRun(land,full,s,{turn:0,tuck:false,brake:false},1/120);
    assert.ok(!s.end&&!s.crashes);
    const render=equipmentPose(land,s);
    correction.subVectors(render,s);
    if(tick===1)assert.ok(correction.x>.3,'missing correction from trailing post');
    else{
      vectorStep=Math.max(vectorStep,lastCorrection.distanceTo(correction));
      renderStep=Math.max(renderStep,lastPosition.distanceTo(render));
    }
    lastPosition.copy(render);lastCorrection.copy(correction);
  }
  assert.ok(correction.x<-.5,'missing correction from approaching post');
  console.log('Crowded lift, peak 120 Hz correction and rider steps',vectorStep,renderStep,'m');
  assert.ok(vectorStep<.24&&renderStep<.26,'abrupt change between lift posts');
}

function checkGlances(){
  let min=Infinity,knee=Infinity,step=0,vector=0,rider=0,count=0,falls=0;
  for(const sport of ['ski','board'])for(const type of ['Tree','Lift tower'])for(const sign of [-1,1]){
    // Lateral separation, initial speed, steering relative to the post,
    // expected crashes. At 0.69 m a tree brush releases but a tower catches.
    for(const [x,v,turn,crashes] of [
      [.50,18,0,1],[.55,18,0,1],[.65,18,0,1],[.69,18,0,Number(type==='Lift tower')],[.75,18,0,0],
      [.35,18,-1,1],[.50,18,-1,1],[.55,18,-1,1],
      [.30,28,-1,1],[.30,28,1,1],[.75,28,-1,1],[.65,28,1,0],
      [.85,9,-1,1],[1,9,-1,1]
    ]){
      const r=impact(sport,type,sign*turn,true,32,sign*x,v,crashes);
      const label=[sport,type,sign*x,v,sign*turn].join(' ');
      assert.ok(r.min>0&&r.knee>.04,'glancing mesh contact '+label+' '+JSON.stringify(r));
      assert.ok(r.step<.08&&r.shift<=1.14&&r.vectorStep<.24&&r.renderStep<v/120+.08,
        'glancing position snap '+label+' '+JSON.stringify(r));
      min=Math.min(min,r.min);knee=Math.min(knee,r.knee);
      step=Math.max(step,r.step);vector=Math.max(vector,r.vectorStep);rider=Math.max(rider,r.renderStep);
      count++;falls+=crashes;
    }
  }
  console.log(count,'glances,',falls,'falls, minimum equipment and knee gaps',min,knee,
    'm, peak falling, correction and rider steps',step,vector,rider,'m');
}
export function checkEquipment(land){
  checkCrowdedTower(land);checkCompound(land);
  checkGlances();
  checkNearMiss(true);checkNearMiss(false);
  let old=Infinity,now=Infinity,knee=Infinity,jump=0;
  for(const sport of ['ski','board'])for(const [type,h] of [['Tree',12],['Tree',32],['Lift tower'],['Building']])for(const turn of [-1,0,1]){
    const before=impact(sport,type,turn,false,h),after=impact(sport,type,turn,true,h);
    assert.deepEqual(after.trajectory,before.trajectory,'render changed the physics');
    old=Math.min(old,before.min);now=Math.min(now,after.min);
    knee=Math.min(knee,after.knee);jump=Math.max(jump,after.jump);
    assert.ok(after.min>.02&&after.knee>.02,'mesh contact '+sport+' '+type+' '+turn);
    assert.ok(after.step<.08&&after.shift<=1.14&&after.jump<.24,'position snap '+JSON.stringify(after));
  }
  console.log('24 approaches, worst deck or ski gap',old,'→',now,'m, knee gap',knee,'m, peak correction step',jump,'m');
}

function compound(land,points,x,z,heading,sport,edge){
  const s={...start(land,{x,z,heading}),sport,edge,v:18};
  const mount=new Group(), stance=makeStance(land), draw=sport==='ski'?makeRider(mount):makeBoard(mount,null,null,land);
  const knees=mount.getObjectsByProperty('name','thigh'),shins=mount.getObjectsByProperty('name','shin');
  const gear=sport==='ski'?mount.getObjectsByProperty('name','ski-boot').map(t=>t.children[0]):[mount.getObjectByName('deck')];
  const p=new Vector3(),dt=1/120;
  let core=Infinity,knee=Infinity,base=Infinity,angleStep=0,change=0,residual=0,last;
  const hinge=[];
  assert.ok(knees.length===2&&shins.length===2&&gear.length===(sport==='ski'?2:1));
  function gap(r){
    let d=Infinity;
    for(const [x,z] of points){
      const above=p.y-land.height(x,z)-r;
      // Bottom of each joint sphere against footing, padded lower post and shaft.
      const radius=above<.545?.66:above<2.375?.535:.423;
      d=Math.min(d,Math.hypot(p.x-x,p.z-z)-radius-r);
    }
    return d;
  }
  for(let i=0;i<225;i++){
    stepRun(land,full,s,{turn:edge,tuck:false,brake:false},dt);
    if(s.fall){
      assert.equal(s.fall.kind,'Lift tower');
      for(const j of s.fall.doll.joints){p.copy(j.p);core=Math.min(core,gap(j.r))}
      for(const l of s.fall.doll.links){
        const d=l.a.p.distanceTo(l.b.p);
        residual=Math.max(residual,d-l.hi,l.lo-d)
      }
    }
    const r=equipmentPose(land,s);
    mount.position.set(r.x,r.y+r.air,r.z);mount.rotation.y=-r.heading;
    if(sport==='ski'){
      const a=stance(r,dt);
      draw(new Vector3(),0,a.pitch,a.roll,{...r,stance:a});
    }else draw(r,dt);
    mount.updateMatrixWorld();
    if(last&&s.fall){
      const u=mount.position.distanceTo(last);
      change=Math.max(change,u);
    }
    last=mount.position.clone();
    for(const [j,k] of knees.entries()){
      k.getWorldPosition(p);knee=Math.min(knee,gap(.11));
      const a=new Vector3(0,1,0).applyMatrix4(k.matrixWorld).sub(p);
      const b=p.clone().sub(shins[j].getWorldPosition(new Vector3()));
      const bend=a.angleTo(b)*180/Math.PI;
      if(hinge[j]!==undefined)angleStep=Math.max(angleStep,Math.abs(bend-hinge[j]));
      hinge[j]=bend;
    }
    for(const mesh of gear){
      const q=mesh.geometry.attributes.position;
      for(let j=0;j<q.count;j++){
        p.fromBufferAttribute(q,j).applyMatrix4(mesh.matrixWorld);
        base=Math.min(base,gap(0));
      }
    }
    if(s.end||s.crashes&&!s.fall)break;
  }
  assert.ok(!s.end&&!s.fall&&s.v>0&&s.crashes===1,'compound recovery');
  return {core,knee,base,angleStep,change,residual};
}

// Actual close pairs, approached in both directions with full left,
// neutral and full right edge. Follow the rendered mesh through recovery.
function checkCompound(land){
  const all=land.lifts.flatMap(l=>l.points);
  const pairs=all.flatMap(([x,z],i)=>all.slice(i+1).filter(([u,v])=>Math.hypot(u-x,v-z)<4)
    .map(point=>[[x,z],point]));
  assert.equal(pairs.length,2);
  // On an oblique approach, measure from the initial pose. A rear
  // footing just outside the tails can otherwise cause a forward snap.
  const oblique={...start(land,{x:3163.84,z:4693.68,heading:200*Math.PI/180}),sport:'ski',v:18};
  const prev=new Vector3().copy(equipmentPose(land,oblique));
  for(let i=0;i<8;i++){
    stepRun(land,full,oblique,{turn:0,brake:false,tuck:false},1/120);
    const pose=equipmentPose(land,oblique);
    assert.ok(!oblique.fall&&prev.distanceTo(pose)<.18,'oblique rear-post snap');
    prev.copy(pose);
  }
  let minJoint=Infinity,minKnee=Infinity,minBase=Infinity,maxBend=0,maxStep=0;
  for(const points of pairs)for(const sport of ['ski','board'])for(const edge of [-1,0,1])for(const dir of [1,-1]){
    const [[x,z],[u,v]]=points;
    const r=compound(land,points,(x+u)/2,(z+v)/2+dir*.45,dir===1?0:Math.PI,sport,edge);
    assert.ok(r.core>.01&&r.knee>.24&&r.base>.004&&r.angleStep<6.2&&r.change<.13&&r.residual<.01,
      JSON.stringify({points,sport,edge,dir,...r}));
    minJoint=Math.min(minJoint,r.core);minKnee=Math.min(minKnee,r.knee);
    minBase=Math.min(minBase,r.base);maxBend=Math.max(maxBend,r.angleStep);maxStep=Math.max(maxStep,r.change);
  }
  console.log('24 paired tower impacts',{minJoint,minKnee,minBase,maxBend,maxStep});
}
