import assert from 'node:assert/strict';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {collider} from '../../src/physics/collision.js';
import {full,rad} from '../../src/world/terrain.js';

const dt=1/120,neutral={turn:0,tuck:false,brake:false};
export function checkTrees(land){
  const tree={x:3006,z:3006,h:26,y:1200};
  const trees=[];trees[250*500+250]=tree;
  const flat={trees,height:()=>1200,slope:()=>({gx:0,gz:0,degrees:0,bearing:0})};
  flat.sweep=collider([],[],trees,()=>false,flat.height);
  function hit(offset,speed,sport='ski',heading=0){
    const c=Math.cos(heading),d=Math.sin(heading);
    const s={...start(flat,{x:tree.x+c*offset-d*1.7,z:tree.z+d*offset+c*1.7,heading}),v:speed,sport};
    let contact=null,time=0,depth=0,bodyGap=Infinity;
    for(let i=0;i<420;i++){
      stepRun(flat,full,s,neutral,dt);
      assert.ok(!s.end);
      if(!contact&&(s.fall||Math.abs(s.course-heading)>.01))contact={x:s.x,z:s.z,v:s.v,course:s.course};
      if(!contact)continue;
      assert.ok(!flat.sweep(s.x,s.z,0,0,0,0,true),'centre passed through the trunk');
      if(!s.fall)break;
      time+=dt;depth=Math.max(depth,s.tumble);
      // Sweep a conservative shoulder-width capsule from hips to head
      // using the legacy lean envelope. impact-test.mjs checks the live joints.
      const side=s.fall.side*Math.sin(1.29*s.tumble);
      for(let j=0;j<=16;j++){
        const x=s.x+Math.cos(s.heading)*side*j/10,z=s.z+Math.sin(s.heading)*side*j/10;
        bodyGap=Math.min(bodyGap,Math.hypot(x-tree.x,z-tree.z)-.015*tree.h-.25);
      }
    }
    assert.ok(contact&&!s.fall);
    const dx=s.x-contact.x,dz=s.z-contact.z;
    const distance=Math.hypot(dx,dz),lateral=dx*c+dz*d;
    const exit=flat.sweep(s.x,s.z,6*Math.sin(s.course),-6*Math.cos(s.course),0,0,true);
    const course=s.course;
    for(let i=0;i<90;i++)stepRun(flat,full,s,{...neutral,turn:i<24?.35:0},dt);
    return {time,depth,distance,lateral,contact,bodyGap,exit,crashes:s.crashes,control:s.course-course};
  }
  const slow=hit(0,4),fast=hit(0,23),left=hit(-.48,15),right=hit(.48,15),brush=hit(.72,15);
  console.log('Tree recoil slow / fast',slow.distance.toFixed(2),fast.distance.toFixed(2),'m, recovery',slow.time.toFixed(2),fast.time.toFixed(2),'s, lateral',left.lateral.toFixed(2),right.lateral.toFixed(2),'m, graze speed',brush.contact.v.toFixed(2),'m/s');
  assert.ok(fast.distance>slow.distance+.6&&fast.depth>.95&&fast.depth>slow.depth+.15);
  assert.ok(fast.time>slow.time+.25&&fast.time<1.8);
  assert.ok(left.lateral<-.35&&right.lateral>.35&&Math.abs(left.lateral+right.lateral)<.01);
  for(const sport of ['ski','board'])for(const bearing of [0,138*rad]){
    for(const side of [-1,1]){
      const direct=hit(side*.32,18,sport,bearing),graze=hit(side*.72,15,sport,bearing);
      assert.ok(direct.time>1&&direct.crashes===1&&direct.bodyGap>0);
      assert.ok(graze.crashes===0&&graze.contact.v>8&&graze.contact.v<14);
      assert.ok((graze.contact.course-bearing)*side>.15);
      for(const result of [direct,graze])assert.ok(!result.exit&&result.control>.01);
    }
  }
  // Existing Kaiseregg forest descent, including jump and landing.
  const s=start(land,{x:2750,z:3040,heading:300*rad});
  for(let i=0;i<1200;i++){
    stepRun(land,full,s,{...neutral,jump:i===240},dt);
    assert.ok(!s.end&&!land.obstacle(s.x,s.z));
  }
  assert.ok(s.crashes===1&&!s.fall&&s.v>1);
}
