import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from 'three';
import {chaseCamera} from '../../src/rendering/chase.js';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {equipmentPose} from '../../src/athletes/equipment.js';
import {full,rad} from '../../src/world/terrain.js';

const rms=series=>Math.sqrt(series.reduce((s,v)=>s+v*v,0)/series.length);
const diff=(a,b)=>rms(a.map((v,i)=>v-b[i]));
// Screen position of a distant point level with the camera on a 1080p
// screen. Ignore turns about the vertical axis and measure pitch alone.
function capture(land,sport,aspect=16/9){
  const camera=new PerspectiveCamera(53,aspect,.22,48000);
  const follow=chaseCamera(land,camera),dir=new Vector3(),point=new Vector3();
  const horizon=[],eye=[],rider=[];
  function frame(s,dt,record){
    const actor=equipmentPose(land,s);
    follow(s,actor,dt);
    camera.updateMatrixWorld();
    const pos=camera.position;
    assert.ok(pos.y-land.height(pos.x,pos.z)>1.44,'camera clipped snow');
    for(const dy of [0,1.8]){
      point.set(actor.x,actor.y+actor.air+dy,actor.z).project(camera);
      assert.ok(Math.abs(point.y)<.98&&Math.abs(point.x)<.7&&point.z<1,'framing lost '+sport);
    }
    if(!record)return;
    camera.getWorldDirection(dir);
    horizon.push(540*camera.projectionMatrix.elements[5]*dir.y/Math.hypot(dir.x,dir.z));
    eye.push(pos.y);
    rider.push(point.y*540);
  }
  return {frame,horizon,eye,rider};
}

// Use the same trajectory and speed for both surfaces. This isolates
// transmission of a ground feature from changes in steering or drag.
function profile(sport,hz,speed,wavelength,amplitude){
  const land={height:(x,z)=>1500+.27*z+amplitude*Math.sin(2*Math.PI*z/wavelength)};
  const s={...start(land,{x:0,z:0,heading:0}),sport,v:speed};
  const track=capture(land,sport);
  for(let i=0;i<5*hz;i++){
    s.z=-speed*i/hz;s.y=land.height(s.x,s.z);s.t=i/hz;
    track.frame(Object.freeze({...s}),i?1/hz:0,i>=hz);
  }
  return track;
}

// Deviation from the midpoint of a 100 ms window rejects a steady descent
// and a steady change in pitch. Sample both sides of each crest equally.
function ripple(values){
  return rms(values.slice(3,-3).map((v,i)=>v-.5*(values[i]+values[i+6])));
}
function mapped(land,sport,[x,z,degrees],move){
  const s={...start(land,{x,z,heading:degrees*rad}),sport,v:16};
  const track=capture(land,sport,move?390/844:16/9);
  for(let i=0;i<=240;i++){
    if(i)for(let j=0;j<2;j++)stepRun(land,full,s,{turn:move?.5*Math.sin(i/28):0,tuck:false,brake:false},1/120);
    assert.ok(!s.end&&!s.fall,'obstructed descent');
    track.frame(s,i?1/60:0,i>=45);
  }
  return [ripple(track.horizon),ripple(track.eye)*1000,ripple(track.rider)];
}

export function checkTerrainCamera(land){
  for(const sport of ['ski','board']){
    const small=[],broad=[];
    for(const hz of [30,60,120])for(const speed of [12,18,24]){
      const base=profile(sport,hz,speed,1,0);
      for(const wavelength of [4,7,48]){
        const b=profile(sport,hz,speed,wavelength,wavelength===48?1:.06);
        const sky=diff(b.horizon,base.horizon),up=1000*diff(b.eye,base.eye),head=diff(b.rider,base.rider);
        const label=[sport,hz,speed,wavelength,sky,up,head].join(' ');
        if(wavelength===48){
          // The camera must still travel with broad terrain undulations.
          assert.ok(sky>60&&sky<80&&up>600&&up<740&&head<30,label);
          broad.push(sky);
        }else{
          assert.ok(sky<.85&&up<7&&head<5.5,label);
          small.push(sky);
        }
      }
    }
    const mean=a=>a.reduce((sum,v)=>sum+v,0)/a.length;
    console.log(sport,'small and broad terrain horizon RMS, mean px',mean(small),mean(broad));
    for(const [label,point,turn] of [
      ['Lift',[4500,3540,295],false],['Summit',[4855,4186,289],false],
      ['Basin',[2750,3760,302],false],['Carve',[4500,3540,295],true]
    ]){
      const result=mapped(land,sport,point,turn);
      const [sky,up,head]=result;
      console.log(label,sport,'100 ms horizon px, height mm, rider px',...result.map(v=>+v.toFixed(3)));
      // Summit includes a steep face where camera clearance takes priority.
      const steep=label==='Summit';
      assert.ok(sky<(steep?7.2:.8)&&up<(steep?62:6)&&head<(steep?8:3),label+' '+sport);
    }
  }
}
