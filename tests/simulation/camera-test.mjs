import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from 'three';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {full,rad} from '../../src/world/terrain.js';
import {equipmentPose} from '../../src/athletes/equipment.js';
import {chaseCamera,flightDrop} from '../../src/rendering/chase.js';
import {frameClock} from '../../src/app/controls.js';

function replay(land,sport,hz,posts=false,turning=false){
  const camera=new PerspectiveCamera(53,16/9,.22,48000),follow=chaseCamera(land,camera);
  const drop=posts?{x:3364.35,z:3391.35,heading:0}:{x:4500,z:3540,heading:295*rad};
  const s={...start(land,drop),sport,v:18};
  const clock=frameClock();
  clock.reset(0);
  const startPos=new Vector3(),startDir=new Vector3();
  const travel=[],pitch=[],speed=[];
  let last=0,direction,shift=0,drift=0,time=-1;
  for(let i=0;i<=(posts?7:hz*3);i++){
    // Submillisecond presentation jitter straddles the physics tick boundary.
    const now=i*1000/hz+(posts||!i?0:i%2?.35:-.35);
    const turn=turning?.65*Math.sin(now*.004):0;
    const dt=clock.advance(now,()=>stepRun(land,full,s,{turn,brake:false,tuck:false},1/120),s);
    const state=clock.present(s,land),actor=equipmentPose(land,state);
    assert.ok(state.t>=time&&state.t<=s.t+1e-8&&s.t-state.t<=1/120+1e-8);
    time=state.t;
    follow(state,actor,dt);camera.updateMatrixWorld();
    const dir=camera.getWorldDirection(new Vector3()),a=camera.position;
    const center=new Vector3(actor.x,actor.y+1,actor.z).project(camera);
    assert.ok(Math.abs(center.y)<.86&&Math.abs(center.x)<.3&&a.y-land.height(a.x,a.z)>=1.44);
    if(i===0){startPos.copy(a);startDir.copy(dir)}
    if(i>0){
      shift=Math.max(shift,a.distanceTo(last));
      if(i>3||posts){
        speed.push(Math.hypot(a.x-last.x,a.z-last.z)/dt);
        pitch.push((Math.asin(dir.y)-Math.asin(direction.y))/dt/rad);
        travel.push(Math.hypot(actor.x-drop.x,actor.z-drop.z));
      }
    }
    last=a.clone();direction=dir;
    const delta=Math.atan2(dir.x,-dir.z)-s.course;
    drift=Math.max(drift,Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta))));
    assert.ok(!s.end&&!s.fall);
  }
  follow(s,s,1/30);
  const reset={...start(land,drop),sport,v:18};
  follow(reset,equipmentPose(land,reset),0);
  assert.ok(startPos.distanceTo(camera.position)<1e-6&&startDir.distanceTo(camera.getWorldDirection(new Vector3()))<1e-6);
  const rms=a=>Math.sqrt(a.slice(1).reduce((t,v,i)=>t+(v-a[i])**2,0)/(a.length-1));
  const repeats=travel.slice(1).filter((v,i)=>v===travel[i]).length;
  return {shift,surge:rms(speed),wobble:rms(pitch),repeats,drift};
}
export function checkCamera(land){
  for(const hz of [30,60,120]){
    let drop=flightDrop(undefined,-1.3,0);
    for(let frame=1;frame<=hz;frame++){
      const next=flightDrop(drop,-6.5,1/hz);
      assert.ok(next>drop&&next<.95);
      if(frame===hz/5)assert.ok(next>.55&&next<.65,'abrupt flight camera drop');
      drop=next;
    }
    assert.ok(drop>.94);
    assert.equal(flightDrop(drop,-1.3,0),0,'restart inherited the previous dive');
  }
  const clock=frameClock(),s={...start(land,{x:4500,z:3540,heading:Math.PI-.1})};
  clock.advance(12.5,()=>{s.heading=s.course=.1-Math.PI},s);
  const midway=clock.present(s,land);
  assert.ok(Math.abs(midway.heading-Math.PI)<1e-8&&Math.abs(midway.course-Math.PI)<1e-8);
  clock.reset(20);
  assert.equal(clock.present(s,land),s);
  for(const sport of ['ski','board']){
    for(const hz of [60,90,120,144]){
      const r=replay(land,sport,hz);
      assert.ok(r.surge<.35&&r.wobble<1.5&&r.repeats===0&&r.drift<1e-6,JSON.stringify(r));
      console.log('Chase',sport,hz,r.surge,r.wobble,r.repeats,r.drift);
    }
    const turn=replay(land,sport,90,false,true);
    console.log('Turning',sport,turn);
    assert.ok(turn.drift<.15&&turn.repeats===0&&turn.surge<.8&&turn.wobble<2);
    const peak=replay(land,sport,120,true).shift;
    assert.ok(peak<.16,'camera copied post correction');
    console.log('Posts',sport,peak);
  }
}
