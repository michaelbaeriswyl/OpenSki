import assert from 'node:assert/strict';
import {start} from '../../src/physics/physics.js';
import {full} from '../../src/world/terrain.js';
import {stepRun} from '../../src/physics/run.js';
import {collider} from '../../src/physics/collision.js';
import {makeRider} from '../../src/athletes/rider.js';
import {makeBoard} from '../../src/athletes/board.js';
import {makeStance} from '../../src/athletes/stance.js';
import {Group,Vector3} from 'three';

const dt=1/120,neutral={turn:0,brake:false,tuck:false,jump:false};
function fixture(gx,gz){
  const height=(x,z)=>1200+(x-3006)*gx+(z-3006)*gz;
  const tree={x:3006,z:3006,h:26,y:1200},trees=[];
  trees[250*500+250]=tree;
  const slope=()=>({gx,gz,degrees:Math.atan(Math.hypot(gx,gz))*180/Math.PI,bearing:Math.atan2(-gx,gz)});
  return {height,slope,tree,trees,sweep:collider([],[],trees,()=>false,height)};
}

export function checkRagdoll(){
  let count=0,error=0,step=0,clearance=Infinity,peak=0;
  const minima={},worst={},motion={};
  const knees={ski:{},board:{}};

  function run(sport,gx,gz,offset,speed,kick=0){
    const land=fixture(gx,gz),stanceFor=makeStance(land),mount=new Group();
    const draw=sport==='board'?makeBoard(mount,null,null,land):makeRider(mount);
    const s={...start(land,{x:3006+offset,z:3007.7,heading:0}),sport,v:speed};
    const markers=['glove','thigh','forearm','shell','helmet'].flatMap(name=>mount.getObjectsByProperty('name',name));
    const feet=mount.getObjectsByProperty('name',sport==='board'?'binding':'ski-boot');
    const thighs=mount.getObjectsByProperty('name','thigh'),shins=mount.getObjectsByProperty('name','shin');
    const shell=mount.getObjectByName('shell');
    assert.equal(feet.length,2);
    const stats=knees[sport];
    let probe,age=0,active=0;
    const previous=new Map();
    for(let tick=0;tick<280;tick++){
      stepRun(land,full,s,neutral,dt);
      assert.ok(!s.end);
      if(!s.fall){if(s.crashes)break;continue}
      const d=s.fall.doll;
      assert.equal(d.joints.length,16);
      if(age===25)d.legs[0].hand.v.x+=kick;
      if(age===36)probe=d.legs[0].hand.p.clone();
      age++;
      if(d.weight===1)active++;
      for(const {p,r,v} of d.joints){
        const floor=p.y-land.height(p.x,p.z)-r;
        const trunk=Math.hypot(p.x-land.tree.x,p.z-land.tree.z)-.39-r;
        clearance=Math.min(clearance,floor,trunk);
        peak=Math.max(peak,v.length());
      }
      for(const {a,b,lo,hi} of d.links){
        const length=a.p.distanceTo(b.p);
        error=Math.max(error,lo-length,length-hi);
      }
      mount.position.set(s.x,s.y+s.air,s.z);mount.rotation.y=-s.heading;
      if(sport==='board')draw(s,dt);
      else{
        const stance=stanceFor(s,dt);
        draw(new Vector3(),0,stance.pitch,stance.roll,{...s,stance});
      }
      mount.updateMatrixWorld();
      // Test the rendered chains in each boot's frame. The simulator
      // alone cannot see knees flipped by the final pose blend.
      const chest=shell.localToWorld(new Vector3(0,.36,0));
      const points=feet.map((foot,i)=>{
        const inv=foot.matrixWorld.clone().invert();
        const local=(part,h=0)=>new Vector3(0,h,0).applyMatrix4(part.matrixWorld).applyMatrix4(inv);
        const knee=local(thighs[i]),lower=knee.clone().sub(local(shins[i])),upper=local(thighs[i],1).sub(knee);
        const bend=lower.angleTo(upper)*180/Math.PI;
        const axis=new Vector3().crossVectors(lower,upper).normalize();
        const length=sport==='board'?.425:.42;
        assert.ok(Math.abs(lower.length()-length)<1e-4&&Math.abs(upper.length()-length)<1e-4,'stretched leg');
        assert.ok(lower.y>0&&axis.x>.45&&bend>12&&bend<143,'invalid knee hinge '+sport+' '+bend);
        stats.peak=Math.max(stats.peak??0,bend);
        const point=knee.applyMatrix4(foot.matrixWorld);
        stats.chest=Math.min(stats.chest??Infinity,point.distanceTo(chest));
        return point;
      });
      stats.gap=Math.min(stats.gap??Infinity,points[0].distanceTo(points[1]));
      for(const m of markers){
        const p=m.getWorldPosition(new Vector3());
        const above=p.y-land.height(p.x,p.z);
        const margin=Math.hypot(p.x-3006,p.z-3006)-.39-({helmet:.155,shell:.18,thigh:.11,forearm:.09,glove:.07}[m.name]);
        if(margin<(minima.trunk??Infinity)){
          minima.trunk=margin;worst.trunk=[m.name,sport,gx,gz,offset,speed,age];
        }
        if(above<(minima[m.name]??Infinity)){
          minima[m.name]=above;worst[m.name]=[sport,gx,gz,offset,speed,age];
        }
        if(previous.has(m)){
          const change=p.distanceTo(previous.get(m));
          if(change>(motion[m.name]??0)){
            motion[m.name]=change;
            worst[m.name+'Step']=[sport,gx,gz,offset,speed,age];
          }
          step=Math.max(step,change);
        }
        previous.set(m,p);
      }
    }
    assert.ok(!s.fall&&s.crashes===1&&s.v>0&&active>20);
    return probe;
  }
  for(const sport of ['ski','board']){
    for(const [gx,gz] of [[0,0],[-.42,.32],[.42,.32],[0,.45],[0,.7]]){
      for(const offset of [-.32,0,.16,.32])for(const speed of [7,18,28]){
        run(sport,gx,gz,offset,speed);count++;
      }
    }
    run(sport,-.32,.23,.49,18);count++;
    const a=run(sport,0,0,.32,18);
    const b=run(sport,0,0,.32,18);
    const c=run(sport,0,0,.32,18,3);
    console.log(sport,'hand response to independent impulse',a.distanceTo(c));
    assert.ok(a.distanceTo(b)<1e-8&&a.distanceTo(c)>.035);
  }
  assert.ok(clearance> -1e-6&&error<.015&&peak<=8+1e-8,'unstable physical constraints');
  console.log({motion,knees});
  assert.ok(knees.ski.chest>.23&&knees.board.chest>.23,'knee inside jacket');
  assert.ok(motion.thigh<.10&&knees.ski.gap>.23&&knees.board.gap>.39,'knee overlap or snap');
  assert.ok(step<.15&&motion.helmet<.105&&motion.glove<.105&&motion.shell<.105&&minima.trunk>0,JSON.stringify(worst));
  for(const [name,limit] of Object.entries({glove:.065,thigh:.11,forearm:.08,shell:.18,helmet:.26}))
    assert.ok(minima[name]>limit,name+' below snow '+worst[name]);
  console.log('Ragdoll scenarios',count,'max constraint residual',error,'max joint step',step,'minimum trunk gap',minima.trunk);
}
