import {sceneryClock} from '../../src/rendering/objects.js';
import {alpineAir} from '../../src/physics/air.js';
import {checkCables} from './cable-test.mjs';
import assert from 'node:assert/strict';
import * as T from 'three';
import {topLift} from '../../src/world/pistes.js';
import {full,rad} from '../../src/world/terrain.js';
import {collider} from '../../src/physics/collision.js';
import {startFlight,stepFlight,wingOffset,wingPitch} from '../../src/physics/flight.js';
import {stepLanding} from '../../src/physics/landing.js';
import {makeWing} from '../../src/athletes/wing.js';
import {grip} from '../../src/athletes/canopy.js';
import {sunGLSL,shadowRig} from '../../src/rendering/sun.js';

const dt=1/120;
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' differs from '+b);
const origin={x:3000,z:3000,heading:0};
const plane={height:()=>1500,slope:()=>({gx:0,gz:0})};
function run(land,s,seconds,input={},area=full){
  for(let i=0;i<seconds/dt&&!s.end;i++)stepFlight(land,area,s,input,dt);
  assert.ok(Number.isFinite(s.x+s.y+s.z+s.heading+s.air+s.top+s.travel+s.flat+s.vy));
  return s;
}

export function checkFlight(land){
  descentTests(land);turnTests();landingTests();checkCables(land);checkAir(land);
  const begin=()=>startFlight(plane,origin);
  const straight=run(plane,begin(),5);
  near(straight.air,40.5);near(straight.x,3000);near(straight.z,2950);
  near(straight.travel,Math.hypot(50,6.5));near(straight.descent,6.5);
  // Verify the 47 m launch through contact at constant trim on level ground.
  // The sink change must not reduce forward speed or shorten the launch.
  for(const hz of [30,60,120]){
    const pilot=begin();
    near(pilot.air,47);
    for(let i=0;i<hz*40&&!pilot.end;i++)stepFlight(plane,full,pilot,{},1/hz);
    assert.equal(pilot.end,'Landed');
    near(pilot.t,47/1.30);
    near(origin.z-pilot.z,10*47/1.30,1e-5);
    near(pilot.touchdownSpeed,10);
    near(pilot.impact,1.30);
  }
  const left=run(plane,begin(),5,{turn:-1});
  const right=run(plane,begin(),5,{turn:1});
  near(left.x+right.x,6000);near(left.z,right.z);
  assert.ok(right.x>3020&&right.bank>.42&&right.air<straight.air);
  const pulse=run(plane,begin(),1,{turn:1}),atRelease=pulse.heading;
  run(plane,pulse,2);
  const overshoot=(pulse.heading-atRelease)/rad;
  assert.ok(atRelease>16*rad&&atRelease<19*rad&&overshoot<8&&pulse.bank<.001);
  const low={...begin(),air:.95};
  assert.equal(run(plane,low,2,{turn:1}).end,'Hard landing');
  const bar=run(plane,begin(),5,{tuck:true});
  assert.ok(bar.flat>15&&bar.air<straight.air);
  const brake=run(plane,begin(),.5,{brake:true,tuck:true});
  assert.ok(brake.flat<9&&brake.vy>-.3&&brake.tuck===0);
  const flare=run(plane,begin(),.5,{brake:true});
  assert.ok(flare.vy>-.3);
  run(plane,flare,7);
  near(flare.vy,-1.30,.01);
  assert.equal(run(plane,flare,50).end,'Landed');near(flare.air,0);
  const limited=run(plane,begin(),2,{},[2990,2991,3010,3010]);
  assert.equal(limited.end,'Area boundary');near(limited.z,2991);near(limited.t,9/10);
  const rising={height:(x,z)=>1500+.45*(3000-z),slope:()=>({gx:0,gz:-.45})};
  const hit=run(rising,startFlight(rising,origin),15);
  assert.equal(hit.end,'Hard landing');near(hit.air,0);
  near(hit.t,47/(.45*10+1.30));
  // Intersect a lift support at low altitude but clear it at normal launch.
  const poles={...plane,sweep:collider([],[[3000,2991]],[],()=>false,plane.height)};
  assert.equal(run(poles,begin(),2).end,'');
  assert.equal(run(poles,{...begin(),air:7},2).end,'Lift tower');
  assert.equal(run(poles,{...begin(),air:3,x:3005},2).end,'Lift tower');
  const summit=startFlight(land,{x:4855,z:4186,heading:289*rad});
  run(land,summit,60);
  assert.equal(summit.end,'');near(summit.descent,78);near(summit.air,377.64,.1);
  const lakeStart=startFlight(land,{x:1960,z:2780,heading:0});
  const lakeTouch=run(land,{...lakeStart,air:.27},1);
  assert.equal(lakeTouch.end,'Landed');
  for(let i=0;i<800;i++)stepLanding(land,full,lakeTouch,dt,{tuck:i>600});
  assert.ok(lakeTouch.walk.onFoot&&lakeTouch.walk.travel>1&&land.lake(lakeTouch.x,lakeTouch.z));
  assert.ok(lakeTouch.air>=0&&lakeTouch.air<.1);
  // Feet must sample the same plane the pilot actually flew over.
  let surface=plane;
  const rig=shadowRig(),mount=new T.Group();
  const pose=makeWing(mount,rig.bind,sunGLSL,{height:(x,z)=>surface.height(x,z)});
  for(const state of [straight,right,left,brake,hit]){
    surface=state===hit?rising:plane;
    pose(state,dt);rig.update(mount);
    const box=new T.Box3().setFromObject(mount,true);
    assert.ok(box.max.y>6&&box.max.y<9&&box.min.y>-.25);
    if(state===straight)near(box.max.x-box.min.x,10.68,.02);
    mount.traverse(m=>{
      if(m.isLineSegments){
        const g=m.geometry;
        assert.equal(g.drawRange.count,g.attributes.position.count);
        assert.ok(g.attributes.position.array.every(Number.isFinite));
      }
    });
  }
  surface=plane;
  const motion=checkSuspension(mount,pose,rig);
  console.log('Flight steering: 1 s heading', (atRelease/rad).toFixed(2),'deg, coast',overshoot.toFixed(2),
    'deg, peak roll',motion.roll.toFixed(1),'deg/s, reversal offset',motion.offset.toFixed(3),'m');
  console.log('Flight controls, contact, glide, launch and rig passed. Summit at 60 s:',summit.travel.toFixed(1),'m flown,',summit.air.toFixed(1),'m above ground');
}

// Separate air-relative sink from altitude above changing terrain.
function descentTests(land){
  for(const hz of [30,60,120]){
    const pilot=startFlight(plane,origin);
    stepFlight(plane,full,pilot,{jump:true},1/hz);
    near(pilot.vy,-1.30);near(pilot.flat,10);
    for(const descend of [true,false]){
      const before=pilot.air;
      for(let i=0;i<2*hz;i++){
        const last=pilot.vy;
        stepFlight(plane,full,pilot,{descend},1/hz);
        assert.ok((descend?last-pilot.vy:pilot.vy-last)>=-1e-6,'sink overshoot');
        assert.ok(Math.abs(pilot.vy-last)*hz<9.82,'abrupt vertical acceleration');
        if(i+1===hz/2)assert.ok(descend?pilot.vy<-4:pilot.vy>-3,'sluggish descent control');
        if(descend&&i+1===hz/5){
          // Compare the grip with an unpulled hand at the same phase of its sway.
          const rest=grip(new T.Vector3(),{...pilot,descend:0},1);
          const hand=grip(new T.Vector3(),pilot,1);
          assert.ok(rest.y-hand.y>.13,'cord pull should lead the wing');
          assert.ok(pilot.pitch<-.015&&pilot.pitch>-.03,'canopy should just be tipping at 200 ms');
        }
        if(descend&&i+1===hz/2)near(pilot.pitch,-.072,.006);
      }
      near(pilot.vy,descend?-6.5:-1.30,.001);
      near(wingPitch(pilot),descend?-.13:0,.014);
      near(before-pilot.air,descend?11.39:4.21,.02);
      near(pilot.flat,10);
    }

    // Terrain drops away at launch. Check actual clearance with afternoon wind.
    const launch=descend=>{
      const s=startFlight(land,topLift);
      s.wind=alpineAir(13);
      for(let i=0;i<2*hz;i++)stepFlight(land,full,s,{descend},1/hz);
      assert.equal(s.end,'');
      return s.air;
    };
    const cruise=launch(false),dive=launch(true);
    assert.ok(dive<46&&cruise-dive>8,'held descent must close the gap to the snow');

    // Fly through the approach, then compare holding with a late brake.
    const fast=startFlight(plane,origin);
    let soft;
    for(let i=0;i<20*hz&&!fast.end;i++){
      if(!soft&&fast.air<=.85)soft={...fast};
      const last=fast.vy;
      stepFlight(plane,full,fast,{descend:true},1/hz);
      if(!fast.end&&fast.air<18)assert.ok(Math.abs(fast.vy-last)*hz<2.1,'approach snapped');
    }
    assert.equal(fast.end,'Landed');near(fast.impact,3,.001);near(fast.t,9.08,.02);
    assert.ok(soft);
    for(let i=0;i<2*hz&&!soft.end;i++)stepFlight(plane,full,soft,{descend:true,brake:true},1/hz);
    assert.equal(soft.end,'Landed');assert.ok(soft.impact<1,'brake did not arrest descent');
    console.log('Descent',hz,'Hz, clearance at 2 s (normal/held)',cruise,dive,'m, braked impact',soft.impact,'m/s');
  }
  const wind=()=>({east:2,south:0,up:1.5});
  const still=run(plane,startFlight(plane,origin),2,{descend:true,turn:1});
  const drift=run(plane,{...startFlight(plane,origin),wind},2,{descend:true,turn:1});
  near(drift.air-still.air,3);near(drift.x-still.x,4);
  near(still.heading,run(plane,startFlight(plane,origin),2,{turn:1}).heading);
}

// Mirror the same one-second bank, reversal and two-second release.
// Compare sweeps against independent points transformed by the live rig.
function checkSuspension(mount,pose,rig){
  const right=startFlight(plane,origin),left={...right};
  const paths=[];
  const observed={...plane,sweep:(...args)=>{paths.push(args)}};
  let roll=0,offset=0;
  for(let i=0;i<480;i++){
    const turn=i<120?1:i<240?-1:0;
    const lastBank=right.bank,x=right.x,z=right.z;
    paths.length=0;
    stepFlight(observed,full,right,{turn},dt);
    stepFlight(plane,full,left,{turn:-turn},dt);
    roll=Math.max(roll,Math.abs(right.bank-lastBank)/dt/rad);
    const a=wingOffset(right),b=wingOffset(left);
    near(a.x,-b.x);near(a.y,b.y);
    near(left.x+right.x,6000);near(left.z,right.z);
    near(left.heading,-right.heading);near(left.swingRate,-right.swingRate);
    if(i>=120&&i<240)offset=Math.max(offset,Math.abs(a.x));
    // The steering direction has reversed while the suspended mass is
    // still swinging through. Its motion must not shift the flight path.
    if(i===179){
      assert.ok(right.bank<0&&right.swing>.2&&a.x>.85);
      assert.equal(paths.length,9);
      near(paths[0][0],x);near(paths[0][1],z);
      mount.rotation.y=-right.heading;
      pose(right,dt);rig.update(mount);
      for(let j=0;j<8;j++){
        const [X,Z,dx,dz,Y,dy]=paths[j+1];
        for(let end=0;end<=1;end++){
          const p=rig.uniforms.bones.value[j*2+end];
          near(X+end*dx,right.x+p.x);
          near(Y+end*dy,right.y+right.air+p.y-.22);
          near(Z+end*dz,right.z+p.z);
        }
      }
    }
  }
  assert.ok(roll>45&&roll<58);
  assert.ok(offset>.85&&offset<1.1);
  assert.ok(Math.abs(wingOffset(right).x)<.005&&Math.abs(right.swingRate)<.01);
  return {roll,offset};
}

// In still air a coordinated steady turn follows a circle of known radius.
// Check both directions over more than half a revolution.
function turnTests(){
  let error=0;
  for(const turn of [-1,1]){
    const s={...startFlight(plane,origin),edge:turn,bank:.43*turn,swing:.43*turn};
    const radius=10**2/(9.81*Math.tan(.43));
    for(let i=0;i<960;i++){
      stepFlight(plane,full,s,{turn},dt);
      error=Math.max(error,Math.abs(Math.hypot(s.x-origin.x-turn*radius,s.z-origin.z)-radius));
    }
    assert.ok(!s.end&&turn*s.heading>Math.PI);
  }
  const a=startFlight(plane,origin),b={...a};
  let gap=0,yaw=0,swing=0;
  for(let i=0;i<480;i++){
    const input={turn:i<120?1:i<300?-1:0,tuck:i<180,brake:i>=240&&i<360};
    stepFlight(plane,full,a,input,1/60);
    for(let j=0;j<4;j++)stepFlight(plane,full,b,input,1/240);
    gap=Math.max(gap,Math.hypot(a.x-b.x,a.z-b.z,a.air-b.air));
    yaw=Math.max(yaw,Math.abs(a.heading-b.heading)/rad);
    swing=Math.max(swing,Math.abs(a.swing-b.swing)/rad);
  }
  console.log('Wing peak radius error',error,'m, 60 vs 240 Hz deviation',gap,'m',yaw,'deg, swing',swing,'deg');
  assert.ok(!a.end&&!b.end&&a.travel>80&&b.travel>80);
  assert.ok(error<.0001&&gap<.01&&yaw<.02&&swing<.05);
}

function landingTests(){
  const hill={height:(x,z)=>1500+.1*(3000-z),slope:()=>({gx:0,gz:-.1})};
  const s=run(hill,{...startFlight(hill,origin),air:.27},1);
  assert.equal(s.end,'Landed');
  const tower={...hill,sweep:collider([],[[s.x,s.z-2]],[],()=>false,hill.height)};
  const cliff={...hill,height:(x,z)=>hill.height(x,z)-(z<s.z-1.5?3:0)};
  const boundary=[s.x-1,s.z-.8,s.x+1,s.z+1];
  const stopped=[s.x-1,s.z,s.x+1,s.z+1];
  for(const [land,area,range] of [[hill,full,3.6],[tower,full,1.13],[hill,boundary,.8],[hill,stopped,0],[cliff,full,1.4]]){
    const pilot={...s},scenery=sceneryClock();
    stepLanding(land,area,pilot,dt);
    assert.equal(pilot.end,'');near(pilot.walk.age,0);near(pilot.walk.distance,0);
    stepFlight(land,area,pilot,{turn:1,tuck:true},dt);
    near(pilot.t,s.t);near(pilot.heading,s.heading);
    near(scenery(pilot,0),s.t);
    for(let i=1;i<=480;i++){
      near(scenery(pilot,dt),s.t+i*dt);
      const speed=pilot.v,prev=pilot.z;
      stepLanding(land,area,pilot,dt,{tuck:true,descend:true,turn:1});
      assert.equal(pilot.end,'');assert.equal(!!pilot.walk.anchor,i===480);
      near(pilot.walk.age,i*dt);near(pilot.walk.distance,s.z-pilot.z);
      near(pilot.y,land.height(pilot.x,pilot.z));near(pilot.air,0);
      assert.ok(pilot.z<=prev&&pilot.z>=area[1]&&pilot.v<=speed+1e-8&&pilot.v>=0);
      assert.ok(!land.sweep?.(pilot.x,pilot.z,0,0,0,0,true));
      if(i>=288){near(pilot.walk.distance,range);near(pilot.v,0)}
      for(const key of ['travel','descent','t','top'])near(pilot[key],s[key]);
    }
    const final=structuredClone(pilot);
    function hold(input,ticks){
      for(let i=0;i<ticks;i++){
        stepLanding(land,area,pilot,dt,input);
        scenery(pilot,dt);
      }
    }
    hold({},1800);assert.deepEqual(pilot,final);
    const w=pilot.walk;
    hold({tuck:true},240);
    near(scenery(pilot,0),s.t+21);
    near(scenery(pilot,0),s.t+21);
    near(scenery({t:0},0),0);
    if(land===hill&&area===full){
      assert.ok(w.travel>2.9&&w.travel<3);assert.ok(Math.abs(w.speed-1.6)<2e-5);
    }else{
      assert.ok(w.travel<.21&&pilot.z>=area[1]&&pilot.y>=hill.height(pilot.x,pilot.z)-.01);
      assert.ok(!land.sweep?.(pilot.x,pilot.z,0,0,0,0,true));near(w.speed,0);
    }
    hold({},120);
    near(pilot.v,0);near(w.moving,0);
    const before=pilot.z,forward=w.travel;
    hold({brake:true},120);hold({},120);
    assert.ok(pilot.z>before+.7&&w.travel>forward+.7);
    near(w.stride,w.anchor.z-pilot.z);
    const angle=pilot.heading;
    hold({turn:1},60);near(pilot.heading,angle+.95);near(pilot.course,pilot.heading);
    hold({turn:-1},60);near(pilot.heading,angle);
    assert.deepEqual(w.anchor,final.walk.anchor);
    near(w.distance,range);near(pilot.y,land.height(pilot.x,pilot.z));
    for(const key of ['travel','descent','t','top'])near(pilot[key],s[key]);
    assert.equal(pilot.end,'');
    hold({jump:true},1);assert.equal(pilot.end,'Landed');
    const ended=structuredClone(pilot);
    hold({tuck:true},60);assert.deepEqual(pilot,ended);
  }
  // A hard approach must stay playable through recovery, even with
  // the descent control or accelerator held at the moment of contact.
  const steep={height:(x,z)=>1500+.45*(3000-z),slope:()=>({gx:0,gz:-.45})};
  for(const [terrain,speed,turn] of [[steep,10,0],[plane,15,0],[plane,10,1]]){
    const pilot=run(terrain,{...startFlight(terrain,origin),air:1.4,flat:speed},3,
      {turn,tuck:speed>13,descend:terrain===steep});
    assert.equal(pilot.end,'Hard landing');
    const flown=pilot.travel;
    for(let i=0;i<=480;i++){
      stepLanding(terrain,full,pilot,dt,{tuck:true,descend:true,turn:1});
      assert.equal(pilot.end,'');near(pilot.air,0);
      near(pilot.y,terrain.height(pilot.x,pilot.z));
      assert.equal(!!pilot.walk.anchor,i===480);
    }
    for(let i=0;i<360;i++)stepLanding(terrain,full,pilot,dt,{tuck:i>=120,descend:i<120});
    assert.ok(pilot.walk.travel>2.8&&!pilot.end);
    near(pilot.travel,flown);
    stepLanding(terrain,full,pilot,dt,{jump:true});
    assert.equal(pilot.end,'Hard landing');
  }
  for(const end of ['Lake','Tree','Wing contact','Lift cable','Area boundary','']){
    const pilot={...s,end};
    stepLanding(hill,full,pilot,dt);
    assert.equal(pilot.end,end);assert.ok(!pilot.walk);
  }
  console.log('Walkout on grade, tower clearance, boundary, ledge and preserved flight statistics passed');
}

function checkAir(land){
  const seed=()=>startFlight(plane,origin);
  const wind=()=>({east:2,south:-1,up:2});
  const drift=run(plane,{...seed(),wind},4);
  near(drift.x,3008);near(drift.z,2956);near(drift.air,47+.70*4);
  near(drift.travel,4*Math.hypot(2,11,.70));
  near(drift.descent,0);near(drift.flat,10);near(drift.heading,0);
  const boundary=run(plane,{...seed(),wind},2,{},[2980,2880,3001,3050]);
  assert.equal(boundary.end,'Area boundary');near(boundary.x,3001);near(boundary.t,.5);
  const thermal=alpineAir(12);
  const core={x:2880,z:2880,heading:0};
  const a=run(plane,{...startFlight(plane,core),wind:thermal},3);
  assert.ok(a.climb>0&&a.air>48);
  assert.deepEqual(thermal(plane,0,0,0,30),{east:0,south:0,up:0});
  near(thermal(plane,2880,2880,701,0).up,0);
  assert.ok(thermal({...plane,lake:()=>true},2880,2880,45,0).up<=0);
  function cross(hz){
    const s=startFlight(land,{x:4855,z:4186,heading:289*rad});
    s.wind=alpineAir(15);
    for(let i=0;i<10*hz;i++)stepFlight(land,full,s,{turn:.12},1/hz);
    assert.equal(s.end,'');return s;
  }
  const b=cross(60),c=cross(240);
  const gap=Math.hypot(b.x-c.x,b.z-c.z,b.y+b.air-c.y-c.air);
  console.log('Thermal gain in three seconds',a.air-47,'m, mapped breeze 60 vs 240 Hz gap',gap);
  assert.ok(gap<.05);
}
