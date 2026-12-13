import {renderBudget} from "../../src/rendering/resolution.js";
import assert from 'node:assert/strict';
import {controls,frameClock} from '../../src/app/controls.js';
import {start,advance} from '../../src/physics/physics.js';
import {full} from '../../src/world/terrain.js';

const events=[[45,'KeyD',true],[59,'KeyD',false],[77,'ArrowLeft',true],[181,'ArrowLeft',false],
  [220,'KeyW',true],[310,'KeyW',false],[371,'KeyS',true],[378,'KeyS',false],
  [457,'Space',true],[466,'Space',false]];
const ground={height:()=>1100,slope:()=>({gx:0,gz:0,bearing:0}),obstacle:()=>''};
function simulate(hz,legacy,origin=0){
  const clock=frameClock();clock.reset(origin);
  const input=controls(),ticks=[],s={...start(ground,{x:3000,z:3000,heading:0}),v:12};
  let i=0;
  for(let frame=1;frame<=hz;frame++){
    const now=frame*1000/hz;
    while(i<events.length&&events[i][0]<=now){
      const [time,key,down]=events[i++];
      input.change(key,down,time+origin);
    }
    clock.advance(now+origin,time=>{
      // The previous loop applied the latest key state to the whole frame.
      const state=input.sample(legacy?now+origin:time);
      ticks.push(state);
      advance(ground,full,s,state,1/120);
    });
  }
  return {ticks,x:s.x,z:s.z};
}
export function checkControls(){
  const pad=controls();
  pad.pointer('KeyA',1,true,0);pad.pointer('KeyA',2,true,0);pad.pointer('KeyW',3,true,0);
  pad.pointer('KeyA',1,false,1);pad.pointer('KeyA',1,false,1);
  assert.equal(pad.sample(1).turn,-1);
  assert.equal(pad.sample(1).tuck,true);
  pad.change('KeyA',true,2);pad.pointer('KeyA',2,false,3);
  assert.equal(pad.sample(3).turn,-1);
  pad.change('KeyA',false,4);
  assert.equal(pad.sample(4).turn,0);
  pad.reset();pad.pointer('KeyW',3,false,5);
  assert.equal(pad.sample(5).tuck,false);
  pad.pointer('KeyW',4,true,6);
  assert.equal(pad.sample(6).tuck,true);
  checkBudget();
  // Halfway between ticks, the rider and deck follow the same clock
  // as the steering. Include initial press and an edge change.
  const clock=frameClock(),board={...start(ground,{x:3000,z:3000,heading:0}),sport:'board',v:14};
  clock.reset(0);
  for(let frame=1;frame<=60;frame++){
    const before=board.boardLean??board.edge;
    clock.advance((frame+.5)*1000/120,()=>{
      advance(ground,full,board,{turn:frame<=30?1:-1,tuck:false,brake:false},1/120);
    },board);
    const pose=clock.present(board,ground);
    assert.ok(Math.abs(pose.boardLean-(before+board.boardLean)*.5)<1e-10,'board lean interpolation');
  }
  const pilot={...board,sport:'flight',air:47,vy:-4};
  clock.reset(0);
  clock.advance(12.5,()=>{pilot.vy=-4.08},pilot);
  assert.ok(Math.abs(clock.present(pilot,ground).vy+4.04)<1e-10);
  const reference=simulate(120,false);
  assert.equal(reference.ticks.length,120);
  assert.equal(reference.ticks.filter(a=>a.turn>0).length,2);
  assert.equal(reference.ticks.filter(a=>a.brake).length,8);
  assert.equal(reference.ticks.filter(a=>a.jump).length,1);
  for(const rate of [24,30,60,90,120,144]){
    const prior=simulate(rate,true),now=simulate(rate,false);
    const misses=prior.ticks.filter((t,i)=>JSON.stringify(t)!==JSON.stringify(reference.ticks[i])).length;
    if(rate===30)assert.ok(misses>0);
    console.log(rate+' Hz, mismatched input ticks',misses,'to 0');
    assert.deepEqual(now,reference);
    assert.deepEqual(simulate(rate,false,25533.33),reference);
  }
  const input=controls();
  input.change('KeyS',true,2);input.change('Space',true,5);input.reset();
  assert.deepEqual(input.sample(10),{turn:0,tuck:false,jump:false,brake:false,descend:false});
  input.change('Space',true,12);
  assert.equal(input.sample(12).jump,true);
  assert.equal(input.sample(13).jump,false);
  assert.equal(input.sample(14).descend,true);
  input.pointer('Space',8,true,15);
  input.change('Space',false,16);
  assert.equal(input.sample(16).descend,true);
  input.pointer('Space',8,false,17);
  assert.equal(input.sample(17).descend,false);
}

// A single slow frame, a stalled tab or an ordinary 60 Hz run should
// keep full quality. Repeated slow frames reduce the ceiling only once.
function checkBudget(){
  const cap=renderBudget();
  for(let i=0;i<120;i++)assert.equal(cap(i%60===15?1/30:1/60),1.4);
  assert.equal(cap(.12),1.4);
  for(const target of [1,1]){
    for(let j=0;j<3;j++)cap(1/30);
    for(let j=0;j<120;j++)assert.equal(cap(1/60),target);
  }
  cap();
  for(let i=0;i<120;i++)assert.equal(cap(1/56),1.4);
  cap();
  for(let i=0;i<55;i++)cap(1/50);
  assert.equal(cap(1/60),1);
  const clock=frameClock();clock.reset(1000);
  assert.equal(cap(clock.advance(997,()=>{})),1);
  assert.equal(cap(),1.4);
}
