import assert from 'node:assert/strict';
import * as T from 'three';
import {makeRider} from '../../src/athletes/rider.js';
import {start,advance} from '../../src/physics/physics.js';
import {full} from '../../src/world/terrain.js';

// Start in a fast tuck and carry the same input onto a long, gentle rise.
// Sample real pole baskets so a force-only implementation cannot pass.
export function checkPush(){
  const hill={height:(x,z)=>1500+.09*(3000-z),slope:()=>({gx:0,gz:-.09,bearing:Math.PI}),sweep:()=>null};
  const origin={x:3000,z:3000,heading:0};
  const root=new T.Group(),pose=makeRider(root),baskets=[];
  root.traverse(m=>{if(m.name==='basket')baskets.push(m)});
  assert.equal(baskets.length,2);
  const tick=(s,tuck,input={})=>advance(hill,full,s,{turn:0,brake:false,tuck,...input},1/120);
  for(const mode of ['hold','press','coast']){
    const s={...start(hill,origin),v:11};
    let at,first,slow=11,gain=0,cycles=0,peak=0;
    const z=[[],[]];
    for(let i=0;i<960;i++){
      if(at===undefined&&s.v<7.6)at=i;
      const phase=s.stroke;
      tick(s,mode==='hold'||(mode==='press'&&at!==undefined));
      assert.ok(!s.end);
      if(mode==='coast'&&s.v===0)break; // uphill restart assist can turn after stopping
      if(mode!=='coast')assert.equal(s.x,3000);
      if(at===undefined){assert.equal(s.thrust,0);continue}
      if(s.thrust>1&&first===undefined)first=i;
      if(phase>s.stroke&&s.pole>.6)cycles++;
      slow=Math.min(slow,s.v);gain=Math.max(gain,s.v-slow);
      peak=Math.max(peak,s.pole);
      if(i-at<72){
        pose(new T.Vector3(),0,Math.atan(.09),0,s);
        baskets.forEach((m,j)=>z[j].push(m.position.z));
      }
    }
    assert.ok(at>0);
    if(mode==='coast'){assert.equal(peak,0);assert.equal(s.v,0);continue}
    const sweep=Math.min(...z.map(a=>Math.max(...a)-Math.min(...a)));
    console.log('Uphill',mode,'thrust delay',((first-at)/120).toFixed(3),'s, gain',gain.toFixed(2),'m/s, basket sweep',sweep.toFixed(2),'m, strokes',cycles);
    assert.ok(first>=at&&first-at<=15&&cycles>=4&&peak>.9&&sweep>.6);
    assert.ok(gain>.55&&slow>7&&s.v>7&&s.v<9&&s.travel>62);
  }
  for(const input of [{brake:true},{jump:true},{tuck:false}]){
    const s={...start(hill,origin),v:6.8};
    for(let i=0;i<20;i++)tick(s,true);
    assert.ok(s.thrust>1);
    tick(s,true,input);
    assert.equal(s.thrust,0);assert.ok(!s.repole);
  }
}
