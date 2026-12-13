import assert from 'node:assert/strict';
import {full,rad} from '../../src/world/terrain.js';
import {start,advance} from '../../src/physics/physics.js';
const neutral={turn:0,brake:false,tuck:false};
const step=(s,land,dt,input=neutral)=>advance(land,full,s,input,dt);
const flat={height:()=>1500,slope:()=>({gx:0,gz:0,bearing:0}),obstacle:()=>''};

function roll(sport,speed,hz,h){
  // At 12 m a low convex snow roll rises from an even 16% grade.
  const height=(x,z)=>1500+.16*(z-3000)+h(3000-z);
  const land={...flat,height,slope:(x,z,r)=>({gx:0,gz:(height(x,z+r)-height(x,z-r))/(2*r),bearing:0})};
  const s={...start(land,{x:3000,z:3000,heading:0}),v:speed,sport};
  let peak=0,time=0,launches=0,drift=0,energy;
  for(let i=0;i<6*hz&&s.z>2966;i++){
    const before=s.v,ground=s.y,was=s.air;
    step(s,land,1/hz);
    assert.ok(!s.end&&s.air>=0);
    if(!s.air)continue;
    if(!was){launches++;energy=.5*before**2+9.81*ground}
    assert.ok(s.fromCrest);
    time+=1/hz;
    drift=Math.max(drift,Math.abs(.5*s.v**2+9.81*(s.y+s.air)-energy));
    peak=Math.max(peak,s.air);
  }
  assert.ok(!s.air);
  return {peak,time,launches,drift};
}

function speedTest(sport,angle,packed){
  const grade=Math.tan(angle*rad);
  const land={...flat,height:(x,z)=>1500+(z-3000)*grade,
    slope:()=>({gx:0,gz:grade,bearing:0}),packed:()=>packed};
  const s={...start(land,{x:3000,z:3000,heading:0}),sport};
  const input={...neutral,tuck:true};
  for(let i=0;i<3600;i++)step(s,land,1/120,input);
  const v=s.v;
  assert.ok(!s.end&&!s.air);
  if(packed===1){
    // The limiting case is a hard switch, even though the game's map
    // blends the surface continuously near the edge.
    packed=0;
    for(let i=0;i<480;i++){
      const prev=s.v;
      step(s,land,1/120,input);
      assert.ok(s.v<=prev+.00001&&s.v>=prev-.06,'speed snapped at the edge');
    }
    assert.ok(s.v<v-1);
  }
  return v;
}

// Replay Top lift from the same pre-release tick. Even a small shift
// along the ridge changes the slope sampled by a deliberate jump.
function matchedTakeoff(land,sport){
  const s={...start(land,{x:4500,z:3540,heading:295*rad}),sport,v:16};
  const dt=1/120;
  let lip;
  for(let i=0;i<240&&!s.air&&!s.end;i++){
    lip={...s};
    step(s,land,dt);
  }
  assert.ok(s.air&&s.fromCrest&&!s.end);
  const manual={...lip};
  step(manual,land,dt,{...neutral,jump:true});
  assert.ok(manual.air&&!manual.fromCrest);
  function measure(r){
    let peak=0,time=0;
    while(r.air&&!r.end&&time<2){
      peak=Math.max(peak,r.air);
      time+=dt;
      step(r,land,dt);
    }
    assert.ok(!r.end&&!r.air&&r.impact>0&&r.v>0);
    return {peak,time};
  }
  const roll=measure(s),jump=measure(manual);
  console.log('Top lift',sport,'automatic vs manual',roll,jump);
  assert.ok(roll.peak>.37&&roll.peak<.55&&roll.time>.42&&roll.time<.6);
  assert.ok(jump.peak>.68&&jump.peak<.82&&jump.time>roll.time);
  assert.ok(roll.peak/jump.peak>.5&&roll.peak/jump.peak<.75);
}

export function checkRollers(land){
  const bump=d=>.55*Math.exp(-(((d-12)/3)**2));
  const ripple=d=>.035*Math.sin(d*Math.PI/2);
  for(const sport of ['ski','board']){
    matchedTakeoff(land,sport);
    const impulse=sport==='board'?2.4:2.55;
    for(const hz of [60,120,240]){
      const s={...start(flat,{x:3000,z:3000,heading:0}),sport,v:15};
      let apex=0;
      do{
        step(s,flat,1/hz,{...neutral,jump:s.t===0});
        apex=Math.max(apex,s.air);
      }while(s.air&&s.t<2);
      assert.ok(Math.abs(apex-impulse**2/19.62)<.0004&&Math.abs(s.t-2*impulse/9.81)<=1/hz);
      assert.ok(Math.abs(s.impact-impulse)<.001&&apex<.35&&apex>.28);
      const slow=roll(sport,6,hz,bump),fast=roll(sport,19,hz,bump);
      const small=roll(sport,24,hz,ripple);
      console.log('Launch',sport,hz,apex,s.t,slow.peak,small.peak,fast);
      assert.ok(!slow.peak&&!small.peak&&fast.time>.57&&fast.peak>.64&&fast.peak<.75&&fast.launches===1&&fast.drift<1e-6);
    }
    for(const angle of [20,28,38]){
      const [deep,edge,piste]=[0,.5,1].map(p=>speedTest(sport,angle,p));
      console.log(sport,angle,'tuck speed in km/h, powder / mixed / piste',...[deep,edge,piste].map(v=>+(v*3.6).toFixed(1)));
      assert.ok(deep<edge&&edge<piste&&piste>deep*1.09&&piste<deep*1.27&&piste<=37);
    }
  }
}
