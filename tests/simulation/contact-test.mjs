import assert from 'node:assert/strict';
import * as T from 'three';
import {makeRider} from '../../src/athletes/rider.js';
import {makeStance} from '../../src/athletes/stance.js';
import {start,advance} from '../../src/physics/physics.js';
import {stepRun} from '../../src/physics/run.js';
import {rad,full} from '../../src/world/terrain.js';

// Test actual world-space geometry on traverses outside the frozen replays.
// Include the curved ski ends and measure boot clearance independently.
export function checkContact(land){
  checkTurnLead();
  const mount=new T.Group(),pose=makeRider(mount),stanceFor=makeStance(land);
  const origin=new T.Vector3(),p=new T.Vector3(),skis=[],legs=[];
  mount.traverse(m=>{
    if(m.geometry?.attributes.position.count===324)skis.push(m);
    if(m.geometry?.attributes.position.count===612&&m.material.color.getHex()===0x192831)legs.push(m);
  });
  assert.equal(skis.length,2);
  assert.equal(legs.length,4);
  function draw(s,dt){
    const stance=stanceFor(s,dt);
    mount.position.set(s.x,s.y+s.air,s.z);
    mount.rotation.y=-s.heading;
    pose(origin,0,stance.pitch,stance.roll,{...s,stance});
    mount.updateMatrixWorld();
    for(const m of legs)assert.ok(Math.abs(m.scale.y-.42)<1e-6,'leg stretch');
    for(const ski of skis)assert.ok(ski.parent.position.length()<.86,'unreachable boot');
    return stance;
  }
  // A released pole stroke must return the whole rig to its standard pose.
  for(const edge of [0,1,-1]){
    const s={...start(land,{x:4500,z:3540,heading:295*rad}),edge,tuck:Math.abs(edge)};
    function matrices(pole){
      draw({...s,pole,stroke:.4},0);
      const m=[];mount.traverse(node=>m.push(...node.matrixWorld.elements));return m;
    }
    const resting=matrices(0),released=matrices(1e-12);
    assert.ok(resting.every((v,i)=>Math.abs(v-released[i])<1e-8),'residual pole pose');
  }
  // A near-vertical face may have no valid ski contact. Do not stretch the rig.
  for(const [x,z] of [[1965,5297],[341,4531],[5012,4200],[343,4527],[1267,5753]]){
    for(const heading of [0,Math.PI/2,land.slope(x,z).bearing,295*rad]){
      const s=start(land,{x,z,heading});
      for(const edge of [-1,0,1])draw({...s,edge,compress:.45*Math.abs(edge)},0);
    }
  }
  for(const [x,z,degrees,jump] of [[4360,3590,280,false],[4846,4165,287,false],[4820,4120,320,true],[2750,3040,300,true]]){
    const s=start(land,{x,z,heading:degrees*rad}),binding=[];
    const initial=draw(s,0);
    let airborne=false,landed=false,different=false;
    for(let i=0;i<480;i++){
      const stance=draw(s,1/60);
      if(jump&&i===121){
        assert.ok(s.air&&!s.fromCrest,'missed commanded ski jump');
        landed=false;
      }
      if(s.air){
        airborne=true;
        if(!jump||i<=120)assert.ok(s.fromCrest,'uncommanded vertical impulse');
      }
      if(airborne&&!s.air)landed=true;
      const [a,b]=stance.feet;
      different ||= a.rotation.angleTo(b.rotation)>.01;
      for(const m of skis){
        const pos=m.geometry.attributes.position;
        let gap=Infinity,boot=Infinity;
        for(let j=0;j<pos.count;j+=4)for(const edge of [0,3]){
          p.fromBufferAttribute(pos,j+edge).applyMatrix4(m.matrixWorld);
          const delta=p.y-land.height(p.x,p.z);
          gap=Math.min(gap,delta);
          if(Math.abs(pos.getZ(j))<.08)boot=Math.min(boot,delta);
        }
        assert.ok(gap>-.025,'ski intersects snow on '+degrees+'° traverse');
        if(!s.air){
          assert.ok(gap<.025,'ski misses snow');
          binding.push(boot);
        }
      }
      for(let k=0;k<2;k++)stepRun(land,full,s,{
        turn:jump?0:Math.sin(i/30)*.7,tuck:false,brake:false,jump:jump&&i===120&&k===0
      },1/120);
      assert.equal(s.end,'');
    }
    assert.ok(different);
    if(jump)assert.ok(landed);
    assert.ok(binding.length>90,'not enough grounded contact samples');
    binding.sort((a,b)=>a-b);
    assert.ok(binding[Math.floor(binding.length*.95)]<.15,'excessive bridging under boot');
    assert.deepEqual(draw(start(land,{x,z,heading:degrees*rad}),0),initial,'retry kept stale pose');
  }
  console.log('Independent ski contact, jump clearance, cliff reach and retry checks passed');
}

// Sample the actual helmet and both grips in torso space through a
// press, reversal, release and a second linked turn on planar snow.
function checkTurnLead(){
  const flat={obstacle:()=>"",height:()=>1500,slope:()=>({gx:0,gz:0})};
  const mount=new T.Group(),pose=makeRider(mount),stanceFor=makeStance(flat);
  const helmet=mount.getObjectByName('helmet'),hands=mount.getObjectsByProperty('name','glove');
  assert.equal(hands.length,2);
  function trial(raw){
    const s={...start(flat,{x:3000,z:3000,heading:0}),v:15};
    const origin=new T.Vector3();
    let prev,peak=0,slip=0,lead=0;
    for(let i=0;i<420;i++){
      const turn=i<30?0:i<105?1:i<180?-1:i<220?0:i<295?1:0;
      advance(flat,full,s,{turn,brake:false,tuck:false},1/120);
      const stance=stanceFor(s,1/120);
      pose(origin,0,stance.pitch,stance.roll,{...s,stance,plant:raw?turn-s.edge:s.plant});
      const yaw=helmet.rotation.y,grips=hands.map(m=>m.position.clone());
      if(prev){
        peak=Math.max(peak,Math.abs(yaw-prev.yaw)/rad);
        for(let j=0;j<2;j++)slip=Math.max(slip,prev.grips[j].distanceTo(grips[j]));
      }
      lead=Math.max(lead,Math.abs(yaw+.31*s.edge)/rad);
      prev={yaw,grips};
    }
    return {peak,slip,lead};
  }
  const old=trial(true),now=trial(false);
  console.log('Linked turns, peak head step (degrees), hand step (m), head lead (degrees)',old,now);
  assert.ok(now.peak<old.peak*.32&&now.slip<old.slip*.42&&now.lead>3&&now.lead<8);
}
