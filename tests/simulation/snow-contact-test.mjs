import assert from 'node:assert/strict';
import {Group,Scene,ShaderMaterial,Vector2,Vector3} from 'three';
import {makeRider} from '../../src/athletes/rider.js';
import {makeStance} from '../../src/athletes/stance.js';
import {start} from '../../src/physics/physics.js';
import {trail} from '../../src/rendering/trail.js';
import {deformation} from '../../src/rendering/deformation.js';
import {holdsSnow,snowContact} from '../../src/rendering/snow-contact.js';
import {roads} from '../../src/world/roads.js';

// Read the actual draw indices, particle opacities and reconstructed
// terrain. Identical inputs without a surface gate form the control.
function trace(sport,land,mode,step,bare){
  const scene=new Scene(),mat=new ShaderMaterial({uniforms:{snowCenter:{value:new Vector2()}}});
  const deform=deformation(scene,mat,land.height,mode==='swept'?land:null);
  const contact=mode==='swept'?snowContact(land):null;
  const draw=trail(scene,land.height,()=>.5,null,deform,contact);
  const mesh=scene.getObjectByName('compressed snow');
  const strips=scene.children.filter(m=>m.geometry.attributes.color);
  const plume=scene.children.find(m=>m.geometry.attributes.params).geometry.attributes.params;
  let dents=0,spray=0,cut=0,snow=0,after=0;
  for(let i=0;i*step<=84;i++){
    const d=i*step,x=100,z=100-d;
    const s={sport,t:d/12,travel:d,x,d:-z,v:12,yaw:0,edge:.3,brake:.1,landing:0,packed:land.packed(x,z)};
    if(mode==='center'&&!holdsSnow(land,x,z))s.air=1;
    draw(s);
    if(mesh.visible){
      const {position,normal}=mesh.geometry.attributes;
      const center=mat.uniforms.snowCenter.value;
      for(let k=0;k<position.count;k++){
        if(position.getY(k)!==1000&&bare(center.y+normal.getZ(k)))dents++;
      }
    }
    if(d>=23&&d<=26)for(let k=0;k<plume.count;k++)if(plume.getY(k)>0)spray++;
  }
  for(const {geometry:g} of strips){
    const p=g.attributes.position;
    for(let i=0;i<g.drawRange.count;i+=3){
      const [a,b,c]=g.index.array.subarray(i,i+3);
      const lo=Math.min(p.getZ(a),p.getZ(b),p.getZ(c)),hi=Math.max(p.getZ(a),p.getZ(b),p.getZ(c));
      let leak=false;
      for(let j=0;j<=40;j++)if(bare(lo+(hi-lo)*j/40))leak=true;
      if(leak)cut++;else if(lo>92)snow++;else if(hi<40)after++;
    }
  }
  return {cut,dents,spray,snow,after};
}

// Compare the emitted particles with the rendered basket axes. A rotated
// double push straddles the piste edge, then a turn plants just one pole.
function checkPoleSpray(){
  const land={height:()=>1200,slope:()=>({gx:0,gz:0}),packed:x=>Number(x<3000),
    lake:()=>false,streets:{sample:()=>-1}};
  const s={...start(land,{x:3000,z:3000,heading:.73}),sport:'ski',v:5};
  const scene=new Scene(),mount=new Group(),pose=makeRider(mount),fit=makeStance(land);
  mount.position.set(s.x,s.y,s.z);mount.rotation.y=-s.heading;
  const draw=trail(scene,land.height,()=>.5,null,null,snowContact(land));
  const cloud=scene.children.find(m=>m.geometry.attributes.params).geometry;
  const {params,origin}=cloud.attributes,base=cloud.instanceCount;
  function frame(t,action={},overrides={}){
    const state={...s,t,...action},stance=fit(state,0,true);
    const poleTips=pose(new Vector3(),0,stance.pitch,stance.roll,{...state,stance});
    draw({...state,poleTips,d:-s.z,yaw:-s.heading,packed:land.packed(s.x,s.z),...overrides});
    return cloud.instanceCount-base;
  }
  const push={pole:1,stroke:.25},lift={pole:1,stroke:.85};
  assert.equal(frame(0,{v:0}),0);
  assert.equal(frame(.1,lift),0);
  const n=frame(.2,push)/2;
  assert.ok(n>0&&n<50);
  const tips=mount.getObjectsByProperty('name','basket').map(b=>b.localToWorld(new Vector3(0,0,.069)));
  for(let j=0;j<2*n;j++){
    const tip=tips[j<n?0:1],i=base+j;
    assert.ok(Math.hypot(origin.getX(i)-tip.x,origin.getZ(i)-tip.z)<.001);
    assert.ok(params.getY(i)>0);
  }
  const prints=scene.getObjectByName('pole prints'),geo=prints.geometry;
  const {position:point,color}=geo.attributes;
  const stride=point.count/96,indices=geo.index.count/96;
  assert.equal(stride,31,'centre and three ten-sided rings');
  assert.equal(indices,150);
  assert.equal(prints.material,scene.children.find(o=>o.geometry.attributes.color).material,
    'pole impressions must use the same snow clipping as ski tracks');
  assert.ok(prints.visible&&geo.drawRange.count===2*indices,'one mark per pole');
  const radius=i=>Math.hypot(point.getX(i+21)-point.getX(i),point.getZ(i+21)-point.getZ(i));
  assert.ok(radius(stride)>radius(0),'powder impression should spread farther');
  for(const [i,tip] of tips.entries()){
    assert.ok(Math.hypot(point.getX(i*stride)-tip.x,point.getZ(i*stride)-tip.z)<.001);
  }
  for(const i of [0,stride]){
    assert.ok(color.getW(i)>color.getW(i+1)&&color.getW(i+1)>.2,'missing tip shadow');
    for(let j=1;j<=10;j++){
      assert.ok(color.getX(i+j)<.2&&color.getX(i+j+10)>.9,'missing lip around hollow');
      assert.equal(color.getW(i+j+20),0,'hard outer edge');
    }
    assert.ok(color.getW(i+13)>color.getW(i+18),'lip should build up behind the basket');
  }
  assert.ok(color.getW(stride+1)>color.getW(1),'powder shadow should be stronger');
  assert.ok(params.getX(base+n)>params.getX(base),'powder puff should be larger');
  assert.equal(frame(.3,push),2*n);
  assert.ok(origin.getY(base+n)>origin.getY(base),'powder should kick higher');
  assert.equal(frame(.6,push),0,'held poles kept spraying');
  assert.equal(frame(.7,lift),0);
  assert.equal(geo.drawRange.count,2*indices,'pole marks should remain after spray settles');
  assert.equal(frame(.8,{plant:1}),n,'free pole sprayed');
  assert.equal(frame(0,{v:0}),0,'stale puff after reset');
  assert.equal(frame(.1,push,{v:0,pole:0,pivot:{poleSide:-1,weight:1}}),n,'pivot should spray at rest');
  assert.equal(geo.drawRange.count,indices,'pivot should mark only the planted side');
  frame(0,{v:0});
  assert.equal(frame(.1,push,{pole:0}),2*n);
  assert.ok(!prints.visible,'a light touch should not leave a push mark');
  frame(.2,push);
  assert.equal(geo.drawRange.count,2*indices,'push after initial contact should leave marks');
  frame(0,{v:0});
  for(const state of [{air:.01},{fall:{}},{sport:'board'}])assert.equal(frame(0,push,state),0);
  assert.ok(!prints.visible&&geo.drawRange.count===0,'stale marks');
  land.lake=()=>true;
  assert.equal(frame(0,push),0);
  assert.ok(!prints.visible,'pole marked ice');
  land.lake=()=>false;
  land.streets.sample=x=>x>3000?1:-1;
  assert.equal(frame(0,push),n,'road should suppress only one pole');
  assert.equal(geo.drawRange.count,indices,'no mark on a road beside snowy skis');
  assert.equal(frame(0,{plant:1}),0,'pole hit road beside snowy skis');
  land.streets.sample=()=>-1;
  land.slope=x=>({gx:x>3000.9?2:0,gz:0});
  assert.equal(frame(0,{plant:1}),0,'pole hit cliff beside snowy skis');
}

// Cross the same patch in both directions. The local grid is reused,
// but a cell can change from powder to bare ground when its origin moves.
function checkPatchReuse(){
  const scene=new Scene(),mat=new ShaderMaterial({uniforms:{snowCenter:{value:new Vector2()}}});
  let queries=0;
  const terrain={
    lake:()=>false,packed:()=>{queries++;return 0},
    streets:{sample:x=>x>101?0:-1},slope:()=>({gx:0,gz:0})
  };
  const draw=deformation(scene,mat,()=>1000,terrain);
  const mesh=scene.getObjectByName('compressed snow');
  function stamp(x){
    const path=[0,1].map(i=>({x,z:99+i*.2,depth:[.03,.03],distance:1-i*.2,pack:0}));
    draw(path,{x,d:-99,sport:'ski',powder:.05,yaw:0});
    return mesh.visible;
  }
  assert.ok(stamp(99));
  const {position:samples,normal:lattice}=mesh.geometry.attributes;
  const center=mat.uniforms.snowCenter.value;
  const midpoint=(samples.count-1)/2;
  assert.equal(center.x+lattice.getX(midpoint),99);
  assert.equal(center.y+lattice.getZ(midpoint),99);
  assert.equal(lattice.getY(midpoint),-2);
  assert.ok(samples.getY(midpoint)>1000,'powder above the running base');
  const first=queries;
  assert.ok(first>0);
  // After the first upload, only the moving part of the grid is dirty.
  samples.clearUpdateRanges();
  assert.ok(stamp(99));
  assert.equal(lattice.version,0);
  assert.ok(samples.updateRanges[0].count<samples.array.length);
  assert.equal(queries,first,'resampled unchanged snow');
  assert.ok(!stamp(103),'left snow on the road after moving the patch');
  assert.ok(stamp(99),'lost the groove when returning to powder');
  assert.equal(samples.updateRanges[0].count,samples.array.length,'stale vertices after patch reset');
}

export function checkSnowContact(land){
  checkPatchReuse();
  checkPoleSpray();
  assert.ok(!holdsSnow(land,1960,2780),'solid lake');
  assert.ok(holdsSnow(land,3958,3362),'groomed run');
  let shore=0,street=0,cliff=0;
  for(let z=2101;z<3400;z+=2)for(let x=1401;x<2600;x+=2){
    if(!land.lake(x,z)||land.lake(x+2,z)&&land.lake(x-2,z))continue;
    assert.ok(!holdsSnow(land,x,z));shore++;
  }
  for(const {points} of roads)for(const [x,z] of points){
    if(land.packed(x,z)>.01||land.streets.sample(x,z)<.5)continue;
    assert.ok(!holdsSnow(land,x,z));street++;
  }
  for(let x=4401;x<5200;x+=6)for(let z=3801;z<4600;z+=6){
    if(land.slope(x,z,2).degrees<51||land.packed(x,z)>.01)continue;
    assert.ok(!holdsSnow(land,x,z));cliff++;
  }
  console.log('Mapped ice bank, road and cliff probes',shore,street,cliff);
  assert.ok(shore>500&&street>100&&cliff>100);
  const ice=z=>z<90&&z>72,road=z=>z<65.7&&z>65.3,stone=z=>z<58&&z>46;
  const world={height:()=>1000,lake:(_,z)=>ice(z),packed:(_,z)=>Number(ice(z)||z<35),
    streets:{sample:(_,z)=>road(z)?1:-4},slope:(_,z)=>({gx:stone(z)?1.6:0,gz:0})};
  const bank={...world,trees:[],slope:()=>({gx:1,gz:0})};
  assert.equal(holdsSnow(bank,100,100),false,'exposed 45 degree rock');
  bank.trees[8*500+8]={x:100,z:100,h:18};
  assert.equal(holdsSnow(bank,100,100),true,'sheltered bank');
  assert.equal(holdsSnow(bank,105,100),false,'outside crown');
  assert.equal(holdsSnow({...bank,slope:()=>({gx:1.6,gz:0})},100,100),false,'cliff beneath tree');
  const bare=z=>ice(z)||road(z)||stone(z);
  for(const sport of ['ski','board'])for(const step of [.2,1]){
    const results=['off','center','swept'].map(mode=>trace(sport,world,mode,step,bare));
    console.log(sport,step+' m per frame, control / centre / swept',results);
    const [off,center,swept]=results;
    assert.ok(off.cut&&off.dents&&off.spray,'weak control');
    if(step===1)assert.ok(center.cut,'missed test for narrow crossing');
    assert.equal(swept.cut+swept.dents+swept.spray,0,'marks or new spray on bare surface');
    assert.ok(swept.snow>0&&swept.after>0,'missing powder history or piste restart');
  }
}
