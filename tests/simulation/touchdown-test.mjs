import assert from 'node:assert/strict';
import * as T from 'three';
import {full,rad} from '../../src/world/terrain.js';
import {startFlight} from '../../src/physics/flight.js';
import {stepLanding} from '../../src/physics/landing.js';
import {makeWing} from '../../src/athletes/wing.js';
import {sunGLSL,shadowRig} from '../../src/rendering/sun.js';

const flat={height:()=>1500};
const point=new T.Vector3();
function clearance(mesh,land){
  const {position}=mesh.geometry.attributes;
  let lo=Infinity,hi=-Infinity;
  for(let i=0;i<position.count;i++){
    point.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
    const gap=point.y-land.height(point.x,point.z);
    lo=Math.min(lo,gap);hi=Math.max(hi,gap);
  }
  return {lo,hi};
}

export function checkTouchdown(land){
  checkGait();checkTurningFeet();
  for(const terrain of [flat,land]){
    const origin={x:4500,z:3540,heading:295*rad};
    const mount=new T.Group(),rig=shadowRig(),pose=makeWing(mount,rig.bind,sunGLSL,terrain);
    function draw(state){
      mount.position.set(state.x,state.y+state.air,state.z);
      mount.rotation.y=-state.heading;
      pose(state,1/30);rig.update(mount);
    }
    const launch=startFlight(terrain,origin);
    draw(launch);
    const sail=mount.getObjectByName('canopy'),shoes=mount.getObjectsByProperty('name','shoe');
    assert.equal(shoes.length,2);
    for(const shoe of shoes)assert.ok(rig.parts.some(p=>p.node===shoe&&p.radius>0&&p.radius<.065),
      'boot missing from contact shadows');
    const {position}=sail.geometry.attributes;
    const deployed=position.array.slice(),deployedMatrix=sail.matrixWorld.clone();
    const lines=mount.children.find(m=>m.isLineSegments);
    const pilot={...launch,end:'Landed',air:0,v:0,vy:0,flat:0,touchdownSpeed:10};
    const lift=[0,0],contact=[],previous=[null,null];
    const legs=['thigh','shin'].flatMap(name=>mount.getObjectsByProperty('name',name));
    assert.equal(legs.length,4);
    let extension=0,short=1;
    let low=Infinity,support=-Infinity,slip=0,travel=0,high=0;
    const envelope=[];
    const shadow=()=>rig.parts.slice(0,8).map(p=>p.radius);
    const openShadow=shadow();
    function relaunch(){
      draw(launch);
      assert.ok(lines.visible&&lines.geometry.drawRange.count===192&&lines.material.opacity===.34,'missing suspension');
      assert.deepEqual(sail.matrixWorld,deployedMatrix,'cached wing retained anchor');
      assert.deepEqual(shadow(),openShadow,'cached shadow stayed collapsed');
      assert.deepEqual(position.array,deployed,'cached wing retained landing folds');
    }
    for(let tick=0;tick<=480;tick++){
      stepLanding(terrain,full,pilot,1/120);
      if(tick%4)continue;
      draw(pilot);
      for(const leg of legs){extension=Math.max(extension,leg.scale.y);short=Math.min(short,leg.scale.y)}
      const gap=shoes.map((shoe,i)=>{
        const above=clearance(shoe.children[1],terrain).lo;
        lift[i]=Math.max(lift[i],above);
        const p=shoe.getWorldPosition(new T.Vector3());
        const step=previous[i]?previous[i].p.distanceTo(p):0;
        travel=Math.max(travel,step);
        previous[i]={p,step};
        return above;
      });
      low=Math.min(low,...gap);
      support=Math.max(support,Math.min(...gap));
      // Test a planted sole only during single support. The two feet
      // deliberately come together as speed tapers at the end.
      if(Math.max(...gap)>.07){
        const planted=gap[0]<gap[1]?0:1;
        if(pilot.walk.distance<2.9)slip=Math.max(slip,previous[planted].step);
        if(contact.at(-1)!==planted)contact.push(planted);
      }
      if(tick%60===0)envelope.push(clearance(sail,terrain));
      if(tick===240)relaunch();
      if(tick===480)high=Math.max(...gap);
    }
    console.log(terrain===flat?'Flat':'Mapped','walkout min sole gap',low,'m, peak support gap',support,
      'm, support slip',slip,'m, lifts',lift,'m, final cloth gap',envelope.at(-1));
    assert.ok(low>-.005&&support<.012&&high<.012,'boot contact');
    assert.ok(slip<.01&&travel<.36&&short>.4&&extension<.43,'walk slip, pop or stretch');
    assert.ok(lift.every(v=>v>.085&&v<.18)&&contact.length>=5,'missing alternating steps');
    assert.ok(envelope[0].hi>7&&envelope[4].hi>1&&envelope[4].hi<5,'canopy did not descend');
    for(let i=1;i<envelope.length;i++){
      assert.ok(envelope[i].lo>-.005&&envelope[i].hi<=envelope[i-1].hi+.05,'wing clipped or rose');
    }
    assert.ok(envelope.at(-1).lo<.08&&envelope.at(-1).hi<.4,'cloth did not settle on snow');
    assert.ok(shadow().every((r,i)=>r<.5*openShadow[i]),'full-size shadow after collapse');
    assert.equal(pilot.walk.age,4);
    assert.equal(pilot.end,'');
    assert.deepEqual(pilot.walk.anchor,{x:pilot.x,y:pilot.y,z:pilot.z,heading:pilot.heading});
    checkWalking(pilot,terrain,draw,rig,sail,shoes,legs,lines);
    relaunch();
    // A boundary at touchdown leaves no room for steps.
    const blocked={...pilot,end:'Landed',walk:null};
    const edge=[pilot.x,pilot.z,pilot.x+1,pilot.z+1];
    for(let i=0;i<=480;i++){
      stepLanding(terrain,edge,blocked,1/120);
      if(i===0||i===480){
        draw(blocked);
        for(const shoe of shoes)assert.ok(Math.abs(clearance(shoe.children[1],terrain).lo)<.012);
      }
    }
    assert.equal(blocked.walk.distance,0);
    assert.equal(blocked.walk.age,4);
    assert.equal(blocked.end,'');
  }
}

// Replay the same controls as the game through the walking transition.
// Keep the settled wing fixed during translations, a turn and a full stop.
function checkWalking(pilot,terrain,draw,rig,sail,shoes,legs,lines){
  const {position}=sail.geometry.attributes;
  const cloth=position.array.slice(),matrix=sail.matrixWorld.clone();
  const shadows=()=>rig.parts.slice(0,8).flatMap(part=>
    [part.a,part.b].map(p=>p.clone().applyMatrix4(part.node.matrixWorld)));
  const fixed=shadows();
  const hands=shoes[0].parent.getObjectsByProperty('name','glove');
  assert.equal(hands.length,2);
  let drift=0,slip=0,support=0,low=1;
  for(const sign of [-1,1]){
    const s=structuredClone(pilot),w=s.walk;
    const contacts=[],last=[null,null],lift=[0,0];
    let swing=0;
    for(let i=1;i<=150;i++){
      const input=i<=105?{tuck:sign>0,brake:sign<0}:{turn:1};
      for(let tick=0;tick<4;tick++)stepLanding(terrain,full,s,1/120,input);
      draw(s);
      assert.ok(!lines.visible&&!lines.geometry.drawRange.count,'suspension still attached');
      const gaps=shoes.map(shoe=>clearance(shoe.children[1],terrain).lo);
      low=Math.min(low,...gaps);
      support=Math.max(support,Math.min(...gaps));
      const planted=gaps[0]<gaps[1]?0:1;
      const stride=i>20&&i<=105&&Math.max(...gaps)>.05;
      if(stride&&contacts.at(-1)!==planted)contacts.push(planted);
      shoes.forEach((shoe,j)=>{
        const p=shoe.getWorldPosition(new T.Vector3());
        if(stride&&j===planted)slip=Math.max(slip,p.distanceTo(last[j]));
        last[j]=p;
        lift[j]=Math.max(lift[j],gaps[j]);
        if(i>20&&i<=105)swing+=shoe.position.z*(hands[j].position.z+.083);
      });
      for(const leg of legs)assert.ok(Math.abs(leg.scale.y-.414)<.005,'walking leg stretched');
      if(i===150)assert.ok(Math.max(...gaps)<.012,'raised foot at rest');
      shadows().forEach((p,k)=>{drift=Math.max(drift,p.distanceTo(fixed[k]))});
      if(i%8===0)for(let k=0;k<position.count;k++){
        const before=point.fromArray(cloth,k*3).applyMatrix4(matrix);
        const after=new T.Vector3().fromBufferAttribute(position,k).applyMatrix4(sail.matrixWorld);
        drift=Math.max(drift,before.distanceTo(after));
      }
    }
    assert.ok(w.onFoot&&sign*w.stride>2.8&&s.heading-pilot.heading>2.8&&s.v===0,'walk, turn or stop');
    assert.ok(contacts.length>=4&&lift.every(y=>y>.06&&y<.12),'missing walking step');
    assert.ok(swing< -1,'arms should swing opposite the legs');
  }
  console.log('Walk in both directions, cloth/shadow drift',drift,'sole range',low,support,'support slip',slip,'m');
  assert.ok(drift<.001&&slip<.01&&support<.012&&low>-.005,'walking contact or anchor');
}

// Sample the actual rendered pilot, including the first and final steps.
// Count horizontal travel only if the boot stayed grounded across a tick.
function checkGait(){
  for(const sign of [1,-1]){
    const mount=new T.Group(),rig=shadowRig(),pose=makeWing(mount,rig.bind,sunGLSL,flat);
    const s={...startFlight(flat,{x:3000,z:3000,heading:0}),air:0,flat:0,v:0,vy:0,end:'Landed'};
    const pilot=mount.getObjectByName('pilot'),shell=mount.getObjectByName('shell');
    const shoes=mount.getObjectsByProperty('name','shoe');
    function draw(){
      mount.position.set(s.x,s.y,s.z);mount.rotation.y=-s.heading;
      pose(s,1/60);mount.updateMatrixWorld();
    }
    for(let i=0;i<=480;i++)stepLanding(flat,full,s,1/120);
    draw();
    const rest=pilot.position.y,last=[],slip=[0,0,0];
    let tilt=0,sway=0,yaw=0,roll=0,minimum=1,peakMotion=0;
    for(let i=0;i<390;i++){
      const input=i<170?{tuck:sign>0,brake:sign<0,turn:i>=60&&i<134?.65:0}:
        i>=235&&i<310?{turn:-1}:{};
      for(let k=0;k<2;k++)stepLanding(flat,full,s,1/120,input);
      draw();
      minimum=Math.min(minimum,pilot.position.y);
      sway=Math.max(sway,Math.abs(pilot.position.x));
      yaw=Math.max(yaw,Math.abs(shell.rotation.y));
      roll=Math.max(roll,Math.abs(shell.rotation.z));
      for(const [k,shoe] of shoes.entries()){
        const p=shoe.getWorldPosition(new T.Vector3());
        const planted=clearance(shoe.children[1],flat).lo<.009;
        if(last[k]){
          if(planted&&last[k].planted)slip[i<170?0:i<235?1:2]+=Math.hypot(p.x-last[k].p.x,p.z-last[k].p.z);
          peakMotion=Math.max(peakMotion,p.distanceTo(last[k].p));
        }
        last[k]={p,planted};
        tilt=Math.max(tilt,Math.abs(shoe.rotation.x));
      }
    }
    console.log('Walking gait',sign,{rest,minimum,slip,sway,yaw,roll,tilt,peakMotion});
    assert.ok(rest>.89&&rest<.9&&minimum>.83&&Math.abs(pilot.position.y-rest)<.002,'upright stance');
    assert.ok(slip[0]<.02&&slip[1]<.02&&slip[2]<.04,'dragged a planted boot');
    assert.ok(sway>.015&&sway<.045&&yaw>.07&&yaw<.19&&roll>.01&&roll<.05,'weight transfer');
    assert.ok(tilt>.075&&tilt<.27&&peakMotion<.12,'boot roll or abrupt swing');
    assert.ok(last.every(p=>p.planted)&&Math.abs(pilot.position.x)<.001,'settle after a turn');
  }
}

// Full steering from rest is the tightest turn. Project each rendered
// sole across the pilot's width as the moving foot passes the other.
function checkTurningFeet(){
  for(const sign of [1,-1])for(const turn of [-1,1]){
    const mount=new T.Group(),rig=shadowRig(),pose=makeWing(mount,rig.bind,sunGLSL,flat);
    const s={...startFlight(flat,{x:3000,z:3000,heading:0}),air:0,flat:0,v:0,vy:0,end:'Landed'};
    const shoes=mount.getObjectsByProperty('name','shoe');
    assert.equal(shoes.length,2);
    for(let i=0;i<=480;i++)stepLanding(flat,full,s,1/120);
    const last=[];
    let gap=Infinity,slide=0,travel=0;
    for(let i=0;i<240;i++){
      for(let k=0;k<2;k++)stepLanding(flat,full,s,1/120,{turn,tuck:sign>0,brake:sign<0});
      mount.position.set(s.x,s.y,s.z);mount.rotation.y=-s.heading;
      pose(s,1/60);mount.updateMatrixWorld();
      const edges=shoes.map((shoe,k)=>{
        const sole=shoe.children[1],p=shoe.getWorldPosition(new T.Vector3());
        const planted=clearance(sole,flat).lo<.009;
        if(last[k]){
          if(planted&&last[k].planted)slide+=Math.hypot(p.x-last[k].p.x,p.z-last[k].p.z);
          travel=Math.max(travel,p.distanceTo(last[k].p));
        }
        last[k]={p,planted};
        const vertices=sole.geometry.attributes.position;
        let inner=Infinity;
        for(let j=0;j<vertices.count;j++){
          point.fromBufferAttribute(vertices,j).applyMatrix4(sole.matrixWorld);
          const x=(point.x-s.x)*Math.cos(s.heading)+(point.z-s.z)*Math.sin(s.heading);
          inner=Math.min(inner,(k?1:-1)*x);
        }
        return inner;
      });
      gap=Math.min(gap,edges[0]+edges[1]);
    }
    console.log('Tight turn',sign,turn,{gap,slide,travel});
    assert.ok(gap>.012&&gap<.16,'crossing or splayed boots');
    assert.ok(slide<.02&&travel<.12,'foot dragged or jumped on a tight turn');
  }
}
