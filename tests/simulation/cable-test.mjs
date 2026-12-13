import {section} from '../../src/athletes/canopy.js';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {makeWing} from '../../src/athletes/wing.js';
import {cableContact} from '../../src/physics/cables.js';
import {full} from '../../src/world/terrain.js';
import {lifts} from '../../src/world/lifts.js';
import {startFlight,stepFlight} from '../../src/physics/flight.js';

export function checkCables(land){
  const flat={height:()=>1500,lifts:[{points:[[2950,3000],[3050,3000]]}]};
  // An independent sag calculation for this level, 100 m span.
  const level=1511.25-(100-2*.745)*.012;
  bankedTips(level);
  suspensionTests(level);
  thinGrazes(level);
  let probes=0,stops=0,misses=0;
  function pass(world,x,y,z,heading,above,expected,part=''){
    const drop={x:x-2*Math.sin(heading),z:z+2*Math.cos(heading),heading};
    function fly(surface){
      const s=startFlight(surface,drop);
      s.air=y-s.y-above+.244; // Trim loses 24.4 cm in the first 2 m.
      assert.ok(s.air>0);
      for(let j=0;j<48&&!s.end;j++)stepFlight(surface,full,s,{},1/120);
      return s;
    }
    // Leave the terrain's actual tree, building and tower sweeps active.
    const control=fly({...world,lifts:[]}),s=fly(world);
    assert.equal(control.end,'');
    assert.equal(s.end,expected?'Lift cable':'',part);
    if(expected){
      stops++;
      assert.ok(s.travel>.1&&s.travel<2.1,'out of range '+part);
      const frozen={...s};
      stepFlight(world,full,s,{turn:1},1/120);
      assert.deepEqual(s,frozen);
    }else{
      misses++;
      assert.deepEqual(s,control,'a clear pass changed flight');
    }
    probes++;
  }
  for(const side of [-1,1]){
    const z=3000+2.7*side,heading=side===1?0:Math.PI;
    pass(flat,3000,level,z,heading,.8,true,'harness');
    pass(flat,3000,level,z,heading,7.86,true,'leading edge');
    pass(flat,3000,level,z,heading,8.75,false,'below canopy');
    pass(flat,3000,level,z,heading,-1,false,'above line');
    pass(flat,3000,level,z+side*4.9,Math.PI/2,5.7,true,'swept tip');
    pass(flat,3000,level,z+side*5.6,Math.PI/2,5.7,false,'outside tip');
    pass(flat,3057,1511.25,z,heading,7.86,false,'past terminal');
  }
  // Read back an actual line vertex on Schwarzsee's first alignment.
  // The third span crosses open ground, away from tower and roof volumes.
  const scene=new Scene();
  lifts(scene,land);
  const positions=scene.children.find(o=>o.isLineSegments).geometry.attributes.position;
  const p=new Vector3(),q=new Vector3();
  let found=false;
  for(let i=0;i<positions.count;i+=2){
    p.fromBufferAttribute(positions,i);
    if(Math.hypot(p.x-3532.23,p.z-3392.87)>.02)continue;
    q.fromBufferAttribute(positions,i+1);
    found=true;break;
  }
  assert.ok(found&&Math.abs(p.y-1386.77)<.02,'mapped span moved');
  const heading=Math.atan2(q.z-p.z,q.x-p.x);
  for(const [above,hit] of [[.8,true],[7.86,true],[8.75,false],[-1,false]])
    pass(land,p.x,p.y,p.z,heading,above,hit,'mapped cable');
  console.log('Lift cable contacts, control 0 →',stops,'of',probes,'approaches,',misses,'clear passes unchanged');
  for(const side of [-1,1])pass(flat,3000,level,3000+2.7*side,side===1?0:Math.PI,3,true,'suspension');
  pass(land,p.x,p.y,p.z,heading,3,true,'mapped suspension');
  // Vary sub-tick alignment to catch lines skipped between samples.
  for(const side of [-1,1])for(let j=0;j<24;j++){
    const s=startFlight(flat,{x:3000,z:3000+side*(4.7+.13*j/24),heading:side===1?0:Math.PI});
    s.air=level-1500-3.5+.244;
    for(let i=0;i<48&&!s.end;i++)stepFlight(flat,full,s,{},1/120);
    assert.equal(s.end,'Lift cable','skipped suspension at phase '+j);
  }
}


// Place one strand through an interior point recovered from the live
// wing mesh during a turn. Levelling the wing lifts the tip clear.
function bankedTips(level){
  const world={height:()=>1500,lifts:[{points:[[3000,2950],[3000,3050]]}]};
  const mount=new Scene(),pose=makeWing(mount);
  const sail=mount.getObjectByName('canopy'),{position,uv}=sail.geometry.attributes;
  for(const side of [-1,1]){
    const s={...startFlight(world,{x:3000,z:3000,heading:0}),bank:.43*side,swing:.21*side,pitch:.11};
    pose(s,1/120);
    mount.updateMatrixWorld();
    const tip=new Vector3();
    let count=0;
    for(let i=0;i<position.count;i++){
      if(Math.abs(uv.getX(i)-.8*side)>.001||Math.abs(uv.getY(i)-.25)>.001)continue;
      tip.add(new Vector3().fromBufferAttribute(position,i).applyMatrix4(sail.matrixWorld));
      count++;
    }
    assert.equal(count,2);
    tip.multiplyScalar(.5);
    s.x=3000-2.7*side-tip.x;
    s.z=3000-tip.z;
    s.air=level-s.y-tip.y;
    assert.ok(cableContact(world,s),'banked fabric missed cable');
    assert.ok(!cableContact(world,{...s,bank:0,swing:0}),'level wing should clear cable');
    // The steering brake lowers the outer trailing hem below 2.5 m.
    s.swing=s.bank;s.edge=side;s.pitch=0;
    pose(s,1/120);
    mount.updateMatrixWorld();
    for(const t of [.85,.90,.95,.97,.99]){
      const u=.999*side;
      const hem=section(u,t,1).lerp(section(u,t,-1),.5);
      hem.y-=.34*Math.abs(u)*t**4;
      hem.applyMatrix4(sail.matrixWorld);
      assert.ok(hem.y<2.5);
      s.x=3000+2.7*side-hem.x;s.z=3000-hem.z;s.air=level-s.y-hem.y;
      assert.ok(cableContact(world,s),'missed trailing hem '+u+' '+t);
    }
  }
}

// Aim a midspan point directly at the *drawn* line buffer. Use both
// brake groups, upper forks and lower lines, clear of pilot and sail.
function suspensionTests(level){
  const world={height:()=>1500,lifts:[{points:[[3000,2950],[3000,3050]]}]};
  const mount=new Scene(),draw=makeWing(mount);
  const wire=mount.children.find(m=>m.isLineSegments);
  let targets=0;
  for(const turn of [-1,0,1]){
    const s={...startFlight(world,{x:3000,z:3000,heading:0}),air:7,t:2,
      bank:turn*.27,swing:turn*.14,pitch:.06*turn,edge:turn,brake:Math.abs(turn)*.42};
    draw(s);
    const {position}=wire.geometry.attributes;
    assert.equal(wire.geometry.drawRange.count,192);
    for(let j=0;j<192;j+=2){
      const a=new Vector3().fromBufferAttribute(position,j);
      const b=new Vector3().fromBufferAttribute(position,j+1);
      const p=a.lerp(b,.5);
      if(p.y<1.95||p.y>4.8)continue;
      s.x=3000+(j<96?-2.7:2.7)-p.x;
      s.z=3000-p.z;s.air=level-1500-p.y;
      assert.ok(cableContact(world,s),'missed rendered suspension line '+j+' at turn '+turn);
      targets++;
    }
  }
  assert.ok(targets>100,'not enough line-only probes');
  // Halfway between harness and cloth, substantial gaps remain between
  // strands. A solid triangle across the fan would fail these checks.
  for(const side of [-1,1])for(const x of [0,.2,.46,.68,1.25,1.95,2.47,2.7]){
    const s=startFlight(world,{x:3000+(2.7-x)*side,z:3000,heading:0});
    s.air=level-1500-3.5;
    assert.ok(!cableContact(world,s),'false contact in gap '+x);
  }
  console.log(targets,'rendered suspension hits, 16 open gaps clear');
}

// Cross a visible strand partway through a single integration tick.
// Compute the crossing point independently from the actual line buffer.
// A horizontal span has its lowest point exactly at world x = 3000.
function thinGrazes(level){
  const world={height:()=>1500,lifts:[{points:[[2950,3000],[3050,3000]]}]};
  const mount=new Scene(),draw=makeWing(mount);
  const wire=mount.children.find(m=>m.isLineSegments);
  const {position}=wire.geometry.attributes;
  const drop={x:3000,z:3000,heading:0};
  let cases=0,skipped=0,hits=0,clear=0,endpoints=0;
  const trim=startFlight(world,drop);
  for(const [speed,vy,tuck] of [[trim.flat,trim.vy,0],[15.9,-2.18,1]])
  for(const hz of [60,120,240])for(const phase of [.23,.5,.77]){
    const dt=1/hz,t=dt*phase;
    const s={...trim,air:level-1500-3.5,t,flat:speed,vy,tuck};
    draw(s);
    for(let j=0;j<192;j+=8){
      const a=new Vector3().fromBufferAttribute(position,j);
      const b=new Vector3().fromBufferAttribute(position,j+1);
      if(a.y>3.5||b.y<3.5)continue;
      const p=a.lerp(b,(3.5-a.y)/(b.y-a.y));
      const dz=3002.7-p.z;
      const start={...s,t:0,x:3000-p.x,z:dz+speed*t,air:s.air-vy*t};
      const control={...start};
      const input={tuck:s.tuck>0};
      stepFlight({...world,lifts:[]},full,control,input,dt);
      if(cableContact(world,control))endpoints++;
      else if(!cableContact(world,start))skipped++;
      const actual={...start};
      stepFlight(world,full,actual,input,dt);
      if(actual.end==='Lift cable'){
        hits++;
        assert.ok(cableContact(world,actual),'stopped outside the strand');
        assert.ok(actual.t<=t+.0001,'passed through the initial intersection');
      }
      cases++;
    }
    // Leave both endpoints and the whole intervening path in open air.
    const open={...s,t:0,z:3001.0},control={...open};
    stepFlight(world,full,open,{tuck:s.tuck>0},dt);
    stepFlight({...world,lifts:[]},full,control,{tuck:s.tuck>0},dt);
    assert.deepEqual(open,control);
    clear++;
  }
  // Use the same known one-tick trajectory, cutting it at an area
  // boundary just before, then just after, its first contact.
  const s={...startFlight(world,drop),air:level-1500-3.5,tuck:1,flat:15.9,vy:-2.18};
  const input={tuck:true};
  let ordered=false;
  for(let i=0;i<50&&!ordered;i++){
    const a={...s,z:3003+i*.004};
    stepFlight(world,full,a,input,1/120);
    if(a.end!=='Lift cable'||a.t<.002||a.t>.006)continue;
    for(const delta of [-.01,.01]){
      const test={...s,z:3003+i*.004};
      stepFlight(world,[0,a.z+delta,6000,6000],test,input,1/120);
      assert.equal(test.end,delta>0?'Area boundary':'Lift cable');
    }
    ordered=true;
  }
  assert.ok(ordered,'missing competing boundary contact');
  console.log('Thin strand crossings', {cases,endpoints,skipped,hits,clear});
  assert.ok(cases>=300&&skipped>40&&hits===cases);
}
