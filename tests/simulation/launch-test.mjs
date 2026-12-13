import assert from 'node:assert/strict';
import {topLift,pistes} from '../../src/world/pistes.js';
import {full,rad} from '../../src/world/terrain.js';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {startFlight,stepFlight} from '../../src/physics/flight.js';
import {alpineAir} from '../../src/physics/air.js';

export function checkLaunch(land){
  const {x,z,heading}=topLift;
  const [u,v]=land.lifts.find(l=>l.name==='Kaiseregg').points.at(-1);
  const distance=Math.hypot(x-u,z-v);
  assert.ok(distance<32&&land.packed(x,z)>.99&&!land.obstacle(x,z));
  const dx=Math.sin(heading),dz=-Math.cos(heading);
  const [[a,b],[c,d]]=pistes.find(r=>r.name==='Kaiseregg rot').points;
  assert.ok(Math.hypot(x-a,z-b)<2.6,'start near the head of the descent');
  for(let i=0;i<=100;i++){
    const px=x+dx*i,pz=z+dz*i;
    const offset=Math.abs((px-a)*(d-b)-(pz-b)*(c-a))/Math.hypot(c-a,d-b);
    assert.ok(offset<1&&land.packed(px,pz)>.99,'off centre at '+i+' m');
  }
  assert.ok(land.lake(x+2750*dx,z+2750*dz),'launch bearing misses Schwarzsee');
  assert.ok(!land.sweep(x,z,-8*dx,-8*dz,0,0,true),'camera behind station wall');
  const neutral={turn:0,tuck:false,brake:false,jump:false};
  for(const sport of ['ski','board']){
    const s={...start(land,topLift),sport};
    for(let i=0;i<120*12;i++){
      stepRun(land,full,s,neutral,1/120);
      assert.ok(Math.abs((s.x-a)*(d-b)-(s.z-b)*(c-a))/Math.hypot(c-a,d-b)<1,sport+' drifts off centre');
    }
    assert.ok(!s.crashes&&!s.end&&s.travel>120&&s.descent>45,sport+' blocked start');
    assert.ok(Math.abs(s.heading-heading)<.01*rad);
  }
  for(const hour of [6,12,16,18]){
    const s={...startFlight(land,topLift),wind:alpineAir(hour)};
    for(let i=0;i<120*12&&!s.end;i++)stepFlight(land,full,s,neutral,1/120);
    assert.ok(!s.end&&s.air>35&&s.travel>90,'flight blocked at '+hour);
  }
  console.log('Default launch',distance.toFixed(1),'m from upper station, all sports clear');
}
