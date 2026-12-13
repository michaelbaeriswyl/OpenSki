import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {frameClock} from '../../src/app/controls.js';
import {full} from '../../src/world/terrain.js';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {makeRider} from '../../src/athletes/rider.js';
import {makeBoard} from '../../src/athletes/board.js';
import {makeStance} from '../../src/athletes/stance.js';
import {equipmentPose} from '../../src/athletes/equipment.js';

export function checkPushOff(){
  checkRelease();
  for(const sport of ['ski','board'])for(const [grade,tuck] of [[.28,false],[.28,true],[0,true]]){
    const land={height:(x,z)=>1200+grade*(z-3000),slope:()=>({gx:0,gz:grade,bearing:0}),sweep:()=>null};
    const s={...start(land,{x:3000,z:3000,heading:0}),sport};
    const root=new Group(),stanceFor=makeStance(land),skis=sport==='ski';
    const pose=skis?makeRider(root):makeBoard(root,null,null,land);
    const body=root.getObjectByName('shell'),baskets=root.getObjectsByProperty('name','basket');
    const hands=root.getObjectsByProperty('name','glove'),deck=root.getObjectByName('deck');
    const tick=(brake=false)=>stepRun(land,full,s,{turn:0,brake,tuck:tuck&&!brake},1/120);
    if(!tuck)for(const stopAt of [.2,.31]){
      const interrupted={...s};
      for(let i=0;i<60&&(!interrupted.pushOff||interrupted.t-interrupted.pushOff.t<stopAt);i++)
        stepRun(land,full,interrupted,{turn:0,brake:false,tuck:false},1/120);
      function glovePosition(frame){
        if(!skis)return;
        const stance=stanceFor(frame,1/120,true);
        pose(new Vector3(),0,stance.pitch,stance.roll,{...frame,stance});
        return hands[0].position.clone();
      }
      const launch=equipmentPose(land,interrupted);
      let prior=launch.pole,hand=glovePosition(launch);
      assert.ok(prior>.95);
      for(let i=0;i<24;i++){
        stepRun(land,full,interrupted,{turn:0,brake:true,tuck:false},1/120);
        const frame=equipmentPose(land,interrupted);
        assert.ok(Math.abs(prior-frame.pole)<.09,'abrupt brake interruption');
        const next=glovePosition(frame);
        if(skis)assert.ok(hand.distanceTo(next)<.10,'glove jumped during brake fade');
        hand=next;prior=frame.pole;
      }
      assert.ok(!interrupted.pushOff&&prior<.01);
    }
    for(let pass=0;pass<2;pass++){
      let planted=0,slip=0,low=1,forward=0,high=0,gap=0,step=0,last,anchors;
      let starts=0;
      for(let i=0;i<150;i++){
        const prior=s.pushOff;
        tick();
        if(s.pushOff&&prior!==s.pushOff)starts++;
        const frame=equipmentPose(land,s);
        root.position.set(s.x,s.y,s.z);
        if(skis){
          const stance=stanceFor(frame,1/120,true);
          pose(new Vector3(),0,stance.pitch,stance.roll,{...frame,stance});
        }else pose(frame,1/120);
        root.updateMatrixWorld();
        if(last)step=Math.max(step,hands[0].position.distanceTo(last));
        last=hands[0].position.clone();
        const age=frame.t-(s.pushOff?.t??Infinity);
        if(skis){
          const tips=baskets.map(b=>b.localToWorld(new Vector3(0,0,.069)));
          if(age>.16&&age<.31){
            anchors??=tips;
            for(const [j,p] of tips.entries()){
              slip=Math.max(slip,p.distanceTo(anchors[j]));
              gap=Math.max(gap,Math.abs(p.y-land.height(p.x,p.z)));
            }
            planted++;
          }
        }else{
          if(age>0&&age<.28)low=Math.min(low,body.position.y);
          if(age>.38&&age<.54){
            high=Math.max(high,body.position.y);
            forward=Math.max(forward,-body.position.z);
          }
          let clearance=Infinity;
          for(let k=0;k<202;k++){
            const p=new Vector3().fromBufferAttribute(deck.geometry.attributes.position,k).applyMatrix4(deck.matrixWorld);
            clearance=Math.min(clearance,p.y-land.height(p.x,p.z));
          }
          gap=Math.max(gap,Math.abs(clearance));
        }
        assert.equal(s.air,0);
      }
      assert.equal(starts,1);
      assert.ok(s.v>1&&step<.1);
      if(skis)assert.ok(planted>=16&&slip<.005&&gap<.025,'pole tips must stay planted');
      else assert.ok(high-low>.057&&high-low<.15&&forward>.085&&gap<.012,'pump or base lift');
      for(let i=0;i<180;i++)tick(true);
      assert.equal(s.v,0);assert.ok(!s.pushOff);
    }
  }
}

// Releasing a partly powered first stroke lets its phase reset during
// recovery. Sample the visible pose using the same clock as the game.
function checkRelease(){
  const speeds={};
  const land={height:(x,z)=>1200+.28*(z-3000),slope:()=>({gx:0,gz:.28,bearing:0}),sweep:()=>null};
  for(const sport of ['ski','board']){
    const skis=sport==='ski',mount=new Group(),origin=new Vector3();
    const pose=skis?makeRider(mount):makeBoard(mount,null,null,land);
    const probe=mount.getObjectByName(skis?'glove':'shell');
    const baskets=mount.getObjectsByProperty('name','basket');
    let peak=0;
    for(const cadence of [[1000/120],[1000/15],[19,67,12,37,83]])for(const stop of [.30,.40]){
      const clock=frameClock(),stanceFor=makeStance(land);
      const s={...start(land,{x:3000,z:3000,heading:0}),sport};
      let previous,low=Infinity,high=0,plants=0,reset=false;
      for(let i=0,now=0;now<1000;i++){
        const dt=clock.advance(now+=cadence[i%cadence.length],()=>{
          stepRun(land,full,s,{turn:0,tuck:s.t<stop,brake:false},1/120);
        },s);
        const frame=equipmentPose(land,clock.present(s,land));
        mount.position.set(frame.x,frame.y,frame.z);
        if(skis){
          const stance=stanceFor(frame,dt,true);
          pose(origin,0,stance.pitch,stance.roll,{...frame,stance});
        }else pose(frame,dt);
        assert.equal(frame.air,0);
        if(frame.t>.16&&frame.t<.31){
          for(const [j,b] of baskets.entries()){
            const p=b.localToWorld(new Vector3(0,0,.069));
            assert.ok(Math.abs(p.x-3000-(j?.48:-.48))<.005&&Math.abs(p.z-2999.94)<.005,'pole slid on launch');
          }
          low=Math.min(low,probe.position.y);plants++;
        }
        if(frame.t>.38&&frame.t<.54)high=Math.max(high,probe.position.y);
        if(frame.t>.55){
          peak=Math.max(peak,previous.distanceTo(probe.position)/dt);
          if(s.pushOff&&s.stroke===0)reset=true;
        }
        previous=probe.position.clone();
      }
      assert.ok(reset&&plants>=2,'missed stroke reset or plant');
      if(!skis)assert.ok(high-low>.057,'pump lost at low frame rate');
    }
    console.log(sport,'peak recovery speed (m/s)',peak.toFixed(3));
    speeds[sport]=peak;
  }
  assert.ok(speeds.ski<6&&speeds.board<.9,'launch snapped as drive faded');
}
