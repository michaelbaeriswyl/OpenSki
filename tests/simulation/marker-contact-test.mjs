import assert from 'node:assert/strict';
import {Scene,Matrix4} from 'three';
import {markers} from '../../src/rendering/markers.js';
import {start} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {full} from '../../src/world/terrain.js';

const neutral={turn:0,brake:false,tuck:false};
export function checkMarkerContact(land){
  const scene=new Scene(),draw=markers(scene,land);
  const [stems,tips]=scene.children;
  const stem=new Matrix4(),tip=new Matrix4();
  const read=i=>{
    stems.getMatrixAt(i,stem);tips.getMatrixAt(i,tip);
    assert.ok(stem.equals(tip),'cap detached during deflection');
    return stem.elements;
  };
  // Drive through the actual float32 instance positions on mapped snow.
  let count=0;
  for(const pole of land.guides.poles){
    draw(pole.x,pole.z);
    for(let i=0;i<stems.count;i++){
      const {12:x,14:z}=read(i);
      if(Math.hypot(x-pole.x,z-pole.z)>.001)continue;
      for(const sport of ['ski','board']){
        const s={...start(land,{x,z:z+.5,heading:0}),sport,v:33};
        stepRun(land,full,s,neutral,1/30);
        assert.equal(s.guideHits?.[0].id,pole.id);
        assert.equal(s.crashes,0);
        count++;
      }
      break;
    }
  }
  assert.equal(count,2*land.guides.poles.length);

  // Isolate one guide on level ground. Hold the scene at a fixed
  // viewpoint to exercise animation without a visibility refresh.
  const p=land.guides.poles[0];
  const flat={height:()=>p.y,slope:()=>({gx:0,gz:0,bearing:0}),sweep:()=>null,guides:land.guides};
  const clear={...flat,guides:null};
  draw(p.x,p.z);
  const upright=read(0).slice();
  let trials=0,maxSpread=0;
  for(const sport of ['ski','board']){
    for(const [offset,speed,air] of [[0,10,0],[.42,10,0],[-.42,10,0],[.48,10,0],[0,33,0],[0,33,2.2],[0,33,.3]]){
      const times=[],losses=[];
      const hit=Math.abs(offset)<.46&&air<1.7;
      for(const hz of [30,60,120]){
        const s={...start(flat,{x:p.x+offset,z:p.z+.54,heading:0}),v:speed,sport,air,flat:air?speed:0};
        const free={...s};
        let peak=0,rebound=0;
        for(let k=0;k<hz*1.2;k++){
          stepRun(flat,full,s,neutral,1/hz);
          stepRun(clear,full,free,neutral,1/hz);
          draw(p.x,p.z,s);
          const m=read(0);
          assert.deepEqual(m.slice(12),upright.slice(12),'hinge displaced');
          if(!hit){
            assert.deepEqual(m,upright);assert.deepEqual(s,free);
            continue;
          }
          if(!peak&&s.guideHits?.length){
            times.push(s.guideHits[0].t);
            losses.push(free.v-s.v);
          }
          if(offset&&m[6]<-.02)assert.ok(m[4]*offset<0,'wrong graze direction');
          peak=Math.max(peak,-m[6]);rebound=Math.max(rebound,m[6]);
        }
        assert.ok(!s.end&&!s.crashes&&s.v>.95*free.v,'rider blocked or repeated penalty');
        if(hit)assert.ok(peak>(offset?.13:.85)&&rebound>.01,'missing flex or rebound');
        assert.ok(!s.guideHits?.length);
        assert.deepEqual(read(0),upright,'incomplete recovery');
        trials++;
      }
      if(hit){
        assert.equal(times.length,3);
        assert.ok(Math.max(...times)-Math.min(...times)<.0001);
        assert.ok(losses.every(v=>v>.05&&v<=.651));
        maxSpread=Math.max(maxSpread,Math.max(...losses)-Math.min(...losses));
      }
    }
    // Holding the brake against a guide should keep it down without
    // repeated speed penalties. Restart must clear it even at this spot.
    const slow={...start(flat,{x:p.x,z:p.z+.47,heading:0}),sport,v:1.6};
    for(let i=0;i<150;i++)stepRun(flat,full,slow,{...neutral,brake:true},1/120);
    assert.equal(slow.v,0);
    draw(p.x,p.z,slow);
    assert.ok(read(0)[6]<-.7);
    draw(p.x,p.z,start(flat,{...p,heading:0}));
    assert.deepEqual(read(0),upright);
    const [x,z]=land.lifts[0].points[3];
    const s={...start(land,{x,z:z+1,heading:0}),sport,v:15};
    for(let k=0;k<12&&!s.fall;k++)stepRun(land,full,s,neutral,1/120);
    assert.equal(s.fall?.kind,'Lift tower');
    assert.equal(s.crashes,1);
  }
  assert.ok(maxSpread<.003,'rate-dependent guide impulse');
  console.log('Flexible guides', {count,trials,maxSpread});
}
