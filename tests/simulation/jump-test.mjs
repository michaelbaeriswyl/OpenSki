import assert from 'node:assert/strict';
import {controls} from '../../src/app/controls.js';
import {start,advance} from '../../src/physics/physics.js';
import {full} from '../../src/world/terrain.js';

const flat={height:()=>1500,slope:()=>({gx:0,gz:0,bearing:0}),obstacle:()=>''};
const height=(x,z)=>1500+.16*(z-3000)+.55*Math.exp(-(((2988-z)/3)**2));
const bump={...flat,height,slope:(x,z,r)=>({gx:0,gz:(height(x,z+r)-height(x,z-r))/(2*r),bearing:0})};
const origin={x:3000,z:3000,heading:0};

export function checkJumpTiming(){
  const pad=controls();
  pad.change('Space',true,0);
  assert.ok(pad.sample(0).jump);
  pad.change('Space',true,1);
  pad.pointer('Space',1,true,2);
  pad.change('Space',false,3);
  assert.ok(!pad.sample(3).jump,'overlapping input repeated a held jump');
  pad.pointer('Space',1,false,4);
  pad.pointer('Space',2,true,5);
  assert.ok(pad.sample(5).jump,'second touch after release missed');

  for(const sport of ['ski','board'])for(const hz of [60,120,240]){
    const tick=(land,s,jump=false)=>advance(land,full,s,{jump,turn:0,tuck:true,brake:false},1/hz);
    const begin=land=>({...start(land,origin),sport,v:19});
    const rider=begin(bump);
    let lip;
    while(!rider.air&&rider.t<1){lip={...rider};tick(bump,rider)}
    assert.ok(rider.fromCrest);
    const manual={...lip};
    tick(bump,manual,true);
    assert.ok(manual.air&&!manual.fromCrest&&manual.vy>rider.vy);
    assert.equal(manual.flat,rider.flat);
    const push=manual.vy-rider.vy;
    assert.ok(push<(sport==='board'?2.4:2.55),'stacked a full jump on top of a roller');

    // Finish takeoff at the last eligible tick. A second tap during
    // this arc cannot refresh the impulse or restore horizontal speed.
    for(let i=1;i<hz/10;i++)tick(bump,rider);
    const late={...rider};
    tick(bump,rider,true);
    tick(bump,late);
    assert.ok(Math.abs(rider.vy-late.vy-push)<1e-9);
    const natural={...late};
    tick(bump,natural);
    tick(bump,late,true);
    assert.equal(late.vy,natural.vy,'grace exceeded 100 ms');
    assert.equal(late.air,natural.air);
    const control={...rider};
    for(let i=0;i<hz;i++){
      tick(bump,rider,i===1);
      tick(bump,control);
      assert.equal(rider.air,control.air,'second tap stacked or triggered on a later landing');
    }
    assert.ok(!rider.air);

    const held=begin(flat);
    let launches=0;
    for(let i=0;i<hz*2;i++){
      const air=held.air;
      tick(flat,held,true);
      if(!air&&held.air)launches++;
    }
    assert.equal(launches,1,'held jump launched more than once');
    const impulse=sport==='board'?2.4:2.55;
    const flight=Math.ceil(hz*2*impulse/9.81);
    for(const offset of [hz/10,hz/10+1]){
      const queued=begin(flat);
      for(let i=0;i<flight;i++)tick(flat,queued,i===0||i===flight-offset);
      assert.equal(queued.air,0,'buffer fired before contact');
      tick(flat,queued);
      assert.equal(queued.air>0,offset===hz/10,'landing buffer expiry');
      if(queued.air)assert.ok(Math.abs(queued.vy+9.81/hz-impulse)<1e-9);
    }
  }
  console.log('Jump timing, keyboard/touch transitions and single launch passed');
}
