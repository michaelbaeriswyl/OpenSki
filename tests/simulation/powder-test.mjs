import assert from 'node:assert/strict';
import * as T from 'three';
import {powderDepth} from '../../src/rendering/snow-contact.js';
import {trail} from '../../src/rendering/trail.js';
import {start,advance} from '../../src/physics/physics.js';
import {full} from '../../src/world/terrain.js';
import {pistes} from '../../src/world/pistes.js';

// Compare the actual particles, tracks and glide integrator on identical
// surfaces, varying only the amount of grooming at the rider's position.
export function checkPowder(land){
  function turn(sport,packed){
    const scene=new T.Scene(),snow=trail(scene,()=>0,()=>.4567);
    const cloud=scene.children.find(o=>o.geometry.attributes.params);
    const {params,origin}=cloud.geometry.attributes;
    let optical=0,n=0,peak=0;
    for(let i=0;i<=60;i++){
      const t=i/60;
      snow({sport,packed,t,x:0,d:15*t,travel:15*t,yaw:0,v:15,edge:.58,landing:0,air:0,brake:0});
      for(let j=0;j<params.count;j++){
        if(origin.getY(j)<=0)continue;
        optical+=params.getX(j)**2*params.getY(j);
        peak=Math.max(peak,origin.getY(j));n++;
      }
    }
    const strip=scene.children.find(o=>o.geometry.attributes.color);
    const pos=strip.geometry.attributes.position;
    const paint=strip.geometry.attributes.color;
    return {optical,peak,n,width:pos.getX(5)-pos.getX(0),rim:pos.getY(1)-pos.getY(2),
      alpha:paint.getW(2),red:paint.getX(2),blue:paint.getZ(2)};
  }
  const plane={height:(x,z)=>1000+.35*z,slope:()=>({gx:0,gz:.35,bearing:0}),obstacle:()=>''};
  for(const sport of ['ski','board']){
    const base=turn(sport,undefined),soft=turn(sport,0),edge=turn(sport,.5),firm=turn(sport,1);
    const glide=packed=>{
      const s={...start(plane,{x:3000,z:3000,heading:0}),sport};
      const ground={...plane,packed:()=>packed};
      for(let i=0;i<960;i++)advance(ground,full,s,{turn:0,tuck:false,brake:false},1/120);
      return s.v;
    };
    const v=glide(0),w=glide(1);
    console.log(sport,'spray area × opacity vs original',...[firm,edge,soft].map(p=>(p.optical/base.optical).toFixed(2)),'spray height',firm.peak.toFixed(2),soft.peak.toFixed(2),'m, packed vs soft speed',w.toFixed(2),v.toFixed(2));
    // Previous loose snow measured 1.64 times the ungroomed control.
    // Ask for 8–18% more area × opacity and keep the boot-height limit.
    assert.ok(soft.optical>base.optical*1.64*1.08&&soft.optical<base.optical*1.64*1.18);
    assert.ok(Math.abs(firm.optical/base.optical-.55)<.01);
    const snow={...plane,lake:()=>false,packed:()=>0,streets:{sample:()=>-1}};
    const frame={sport,x:0,z:0,v:15,edge:.58,brake:0,landing:0,air:0};
    const depth=(packed,overrides={})=>powderDepth(snow,{...frame,...overrides},packed);
    const drop=depth(0);
    assert.ok(drop>.024&&drop<.032&&depth(.25)===drop/2);
    for(const pack of [.5,.75,1])assert.equal(depth(pack),0);
    assert.ok(Math.abs(edge.optical/base.optical-1)<1e-5);
    assert.ok(depth(0,{v:3})===drop/2&&depth(0,{v:0})===0);
    // Drift depth varies with position, up to 25% over the compacted base.
    const landing=depth(0,{landing:1});
    assert.ok(landing>=.034&&landing<=.034*1.25);
    assert.equal(landing,depth(0,{landing:1}),'same patch should give the same depth');
    assert.notEqual(landing,depth(0,{landing:1,x:33,z:10}));
    for(const state of [{air:.01},{fall:{}},{sport:'flight'}])assert.equal(depth(0,state),0);
    for(const patch of [{lake:()=>true},{streets:{sample:()=>1}},{slope:()=>({gx:2,gz:0})}])
      assert.equal(powderDepth({...snow,...patch},frame,0),0);
    let previous=0;
    for(let x=2200;x<4800;x+=.1){
      const next=depth(land.packed(x,3508));
      if(x>2200)assert.ok(Math.abs(next-previous)<.0035,'abrupt powder depth transition');
      previous=next;
    }
    assert.ok(soft.peak>.50&&soft.peak<.57&&firm.peak<.31);
    assert.ok(firm.width<soft.width*.6&&firm.alpha<soft.alpha*.5);
    assert.ok(firm.red>soft.red+.09&&soft.blue-soft.red>firm.blue-firm.red);
    assert.ok(soft.rim>.035&&firm.rim<.005);
    // The lip and floor also depend on local powder depth. They should
    // meet continuously at the groomed edge, even in deep patches.
    const adjacent=turn(sport,.5-1e-5);
    for(const key of ['alpha','rim']){
      assert.ok(firm[key]<edge[key]&&edge[key]<soft[key]);
      assert.ok(Math.abs(adjacent[key]-edge[key])<1e-5,key+' jumps at piste edge');
    }
    for(const key of ['width','red','blue'])
      assert.ok(Math.abs(edge[key]-(soft[key]+firm[key])*.5)<1e-5,key+' jumps at piste edge');
    console.log(sport,'trail width, lip and opacity',...[firm,soft].map(t=>[t.width,t.rim,t.alpha].map(n=>+n.toFixed(3))));
    assert.ok(firm.optical>base.optical*.35&&firm.optical<base.optical*.60);
    assert.ok(firm.optical<edge.optical&&edge.optical<soft.optical&&firm.peak<soft.peak);
    assert.ok(firm.width<soft.width&&w>v*1.01&&w<v*1.09);
  }
  let count=0,min=1;
  for(const {points} of pistes)for(const [x,z] of points){
    min=Math.min(min,land.packed(x,z));count++;
  }
  assert.ok(min>.99&&count>100);
  assert.equal(land.packed(0,0),0);
  let maxChange=0;
  for(let x=2200;x<4800;x+=.1){
    maxChange=Math.max(maxChange,Math.abs(land.packed(x,3508)-land.packed(x+.1,3508)));
  }
  assert.ok(maxChange>0&&maxChange<.06);
  console.log(count,'packed route vertices, maximum change per 10 cm',maxChange.toFixed(3));
}
