import assert from 'node:assert/strict';
import * as T from 'three';
import {makeBoard} from '../../src/athletes/board.js';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {full,rad} from '../../src/world/terrain.js';
import {shadowRig} from '../../src/rendering/sun.js';
import {trail} from '../../src/rendering/trail.js';

export function checkBoard(land){
  const flat={height:()=>1200,slope:()=>({gx:0,gz:0,bearing:0}),sweep:()=>null};
  const spawn=(terrain,v,x=3000,z=3000,heading=0)=>({...start(terrain,{x,z,heading}),v,sport:'board'});
  const dt=1/120;
  function tick(terrain,s,controls={}){
    stepRun(terrain,full,s,{turn:0,tuck:false,brake:false,...controls},dt);
    assert.equal(s.end,'');
  }
  function model(terrain){
    const mount=new T.Group(),rig=shadowRig(),draw=makeBoard(mount,rig.bind,null,terrain);
    const base=mount.getObjectByName('deck'),parts=[],boots=[];
    mount.traverse(m=>{
      if(m.name==='binding')boots.push(m);
      if(['shin','thigh','upper','forearm'].includes(m.name))parts.push(m);
    });
    assert.equal(parts.length,8);assert.equal(boots.length,2);
    assert.ok(boots[1].position.z-boots[0].position.z>.5&&boots.every(b=>Math.abs(b.rotation.y)>1.1));
    // The first strip is the underside, with two vertices per station.
    const pos=base.geometry.attributes.position,point=new T.Vector3();
    assert.ok(Math.abs(pos.getZ(200)-pos.getZ(0)-1.68)<1e-5,'deck length');
    assert.ok(Math.abs(pos.getX(100)-pos.getX(101)-.288)<1e-5,'waist width');
    return s=>{
      mount.position.set(s.x,s.y+s.air,s.z);mount.rotation.y=-s.heading;
      draw(s,dt);rig.update(mount);
      for(const p of parts){
        const length=['shin','thigh'].includes(p.name)?.425:.315;
        assert.ok(Math.abs(p.scale.y-length)<.0001,'limb stretched');
      }
      let gap=Infinity;
      for(let i=0;i<202;i++){
        point.fromBufferAttribute(pos,i).applyMatrix4(base.matrixWorld);
        gap=Math.min(gap,point.y-terrain.height(point.x,point.z));
      }
      const deck=base.parent;
      return {gap,bank:deck.rotation.z,yaw:deck.rotation.y,hips:mount.getObjectByName('shell').position.y};
    };
  }
  const draw=model(flat),s=spawn(flat,0);
  checkLean(flat);
  let low=1,high=0;
  for(let i=0;i<300;i++){
    tick(flat,s,{tuck:true});
    const {hips}=draw(s);
    if(i<86){low=Math.min(low,hips);high=Math.max(high,hips)}
  }
  const speed=s.v;
  assert.ok(high-low>.075&&speed>4&&s.x===3000,'pump or launch failed');
  const left=spawn(flat,13),right=spawn(flat,13);
  for(let i=0;i<78;i++){
    tick(flat,left,{turn:-1});tick(flat,right,{turn:1});
  }
  assert.ok(draw(left).bank>.39&&draw(right).bank<-.39);
  assert.ok(right.x>3001&&Math.abs(right.x+left.x-6000)<.00001,'turns do not mirror');
  const stop=spawn(flat,14);
  for(let i=0;i<168;i++)tick(flat,stop,{brake:true});
  const slide=draw(stop);
  assert.ok(stop.v===0&&slide.yaw>1&&slide.bank>.25,'heel slide failed');
  for(let i=0;i<100;i++)tick(flat,stop);
  assert.ok(Math.abs(draw(stop).yaw)<.03,'slide did not release');
  const air=spawn(flat,15);
  let apex=0;
  for(let i=0;i<120;i++){
    tick(flat,air,{jump:!i});
    const p=draw(air);apex=Math.max(apex,p.gap);
  }
  assert.ok(apex>.21&&apex<.37&&air.air===0&&Math.abs(air.impact-2.4)<.001,'jump or touchdown failed');
  const scene=new T.Scene(),snow=trail(scene,flat.height,()=>.5);
  for(let i=0;i<20;i++){
    snow({...air,t:i/60,yaw:0,d:i*.2,travel:i*.2});
  }
  const strips=scene.children.filter(m=>m.geometry.attributes.color);
  assert.equal(strips.filter(m=>m.geometry.drawRange.count>0).length,1,'board should leave one groove');
  let contact=0,frames=0,groundFrames=0;
  const hill=model(land);
  for(const [x,z,heading] of [[4500,3540,295],[2750,3760,302],[4360,3590,280],[4855,4186,289]]){
    for(const turn of [-.85,0,.85]){
      const rider=spawn(land,16,x,z,heading*rad);
      for(let i=0;i<180;i++){
        tick(land,rider,{turn,brake:i>42&&i<110});
        assert.ok(!rider.fall);
        const p=hill(rider);frames++;
        if(!rider.air){
          contact=Math.max(contact,Math.abs(p.gap));groundFrames++;
        }else assert.ok(p.gap>=0,'airborne board penetrated the snow');
      }
    }
  }
  // Sample both transitions to flight on real slopes. The edge can dig
  // during touchdown even if the seated and fully airborne poses pass.
  let clearance=Infinity;
  for(const turn of [-1,0,1]){
    const rider=spawn(land,16,4500,3540,295*rad);
    let landed=false;
    for(let i=0;i<210;i++){
      const flying=rider.air>0;
      tick(land,rider,{turn,jump:i===10});
      if(i===10)assert.ok(rider.air&&!rider.fromCrest,'missed commanded board jump');
      if(flying&&!rider.air){assert.ok(rider.impact>0);landed=true}
      const p=hill(rider);
      if(rider.air)clearance=Math.min(clearance,p.gap);
    }
    assert.ok(landed);
  }
  assert.ok(clearance>0&&clearance<.1,'board penetrated the slope in flight');
  const crash=spawn(land,12,4500,3540,295*rad);
  crash.end='Tree';
  for(let i=0;i<220;i++){
    tick(land,crash);
    const pose=hill(crash);
    if(i===60)assert.ok(crash.fall&&pose.hips<.5&&Math.abs(pose.gap)<.012,'board must stay on snow during the fall');
  }
  assert.ok(!crash.fall&&crash.v>0&&crash.crashes===1,'recovery failed');
  console.log('Board',frames,'terrain frames, worst contact',Math.round(contact*1000),'mm, landing clearance',Math.round(clearance*1000),'mm, pump',speed.toFixed(1),'m/s, heel slide',Math.round(slide.yaw/rad),'degrees, jump clearance',apex.toFixed(2),'m');
  assert.ok(groundFrames>1600&&contact<.012,'board contact');
}

// Measure the actual deck and lateral weight shift in the heading
// frame. Keeping the mount at the origin excludes translation and yaw.
function checkLean(flat){
  const mount=new T.Group(),pose=makeBoard(mount,null,null,flat);
  const deck=mount.getObjectByName('board'),hips=mount.getObjectByName('shell');
  const hipX=()=>hips.getWorldPosition(new T.Vector3()).x;
  function trace(speed,side,hz,tap){
    const s={...start(flat,{x:3000,z:3000,heading:0}),v:speed,sport:'board'};
    pose(s,0);
    const rest=hipX(),banks=[0];
    let shift=0,change=0;
    for(let i=1;i<=hz*1.2;i++){
      const turn=tap?(i<=hz*.1?side:0):(i<=hz*.6?side:-side);
      stepRun(flat,full,s,{turn,tuck:false,brake:false},1/hz);
      pose(s,1/hz);
      assert.ok(!s.air&&!s.fall&&!s.end);
      const bank=-side*deck.rotation.z/rad;
      change=Math.max(change,Math.abs(bank-banks.at(-1))*hz/60);
      banks.push(bank);
      if(i===hz*.1){
        shift=side*(hipX()-rest);
        if(speed>=10)assert.ok(side*s.course>.01,'steering lag');
      }
    }
    const at=ms=>banks[Math.round(ms*hz/1000)];
    return {early:at(50),press:at(100),shift,held:at(600),reverse:at(850),
      end:banks.at(-1),peak:Math.max(...banks),change};
  }
  for(const hz of [60,120,240])for(const side of [-1,1]){
    const idle=trace(0,side,hz,false),slow=trace(3,side,hz,false);
    assert.ok(idle.peak<5&&slow.peak>idle.peak&&slow.peak<15,'excess lean at low speed');
    for(const speed of [14,24]){
      const tap=trace(speed,side,hz,true),hold=trace(speed,side,hz,false);
      if(hz===120&&side===1&&speed===14)console.log('Board lean in degrees, hip shift in m',tap,hold);
      assert.ok(hold.early>0&&hold.early<2.5&&hold.press>4&&hold.press<6.5);
      assert.ok(hold.shift>.06&&hold.shift<.13,'hips snapped sideways');
      assert.ok(tap.peak<9&&tap.end<.15&&tap.peak>tap.press);
      assert.ok(hold.held>26&&hold.held<30&&hold.reverse<0&&hold.end< -24);
      assert.ok(hold.change<3,'abrupt reversal');
    }
  }
}
