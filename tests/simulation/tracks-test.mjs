import assert from 'node:assert/strict';
import {Scene} from 'three';
import {trail} from '../../src/rendering/trail.js';

// A waiting speed wing has neither motion nor spray, even on restart.
{
  const scene=new Scene();
  let samples=0;
  const draw=trail(scene,()=>0,()=>.5,{sample:()=>++samples});
  const cloud=scene.children.find(m=>m.geometry.attributes.origin).geometry;
  const idle={sport:'speed',t:0,x:0,d:0,travel:0,v:0,yaw:0,edge:0,landing:0,brake:0,launched:false};
  for(let i=0;i<2;i++){
    for(let j=0;j<60;j++)draw(idle);
    assert.equal(cloud.instanceCount,0);
    assert.equal(samples,i);
    draw({...idle,launched:true,t:.1,v:2});
    assert.ok(cloud.instanceCount>0);
    assert.equal(samples,i+1);
  }
}

// Measure the compressed floor, both berms and the feathered strip
// separately so widening just the transparent edges cannot pass.
function checkBoardWidth(){
  const scene=new Scene(),draw=trail(scene,()=>0,()=>.5);
  const strips=scene.children.filter(m=>m.geometry.attributes.color);
  const positions=strips[0].geometry.attributes.position;
  let t=0;
  for(const packed of [1,.5,0])for(const brake of [0,1]){
    for(let i=0;i<2;i++){
      t+=.05;
      draw({sport:'board',t,x:0,d:t*16,travel:t*16,v:16,yaw:0,edge:0,landing:0,brake,packed});
    }
    assert.ok(strips[0].geometry.drawRange.count>0&&strips[1].geometry.drawRange.count===0);
    const [floor,berm,span]=[2,1,0].map(i=>positions.getX(5-i)-positions.getX(i));
    assert.ok(Math.abs(positions.getX(2)+positions.getX(3))<1e-6,'off-centre board track');
    assert.ok(floor<berm&&berm<span,'board edges overlap');
    if(brake)assert.ok(floor>.4&&floor<.65&&span<1.15,'board braking swath');
    else assert.ok(Math.abs(floor-(.32-.032*packed))<.001,'board track misses running width');
  }
}

function checkPressure(sport){
  const scene=new Scene(),snow=trail(scene,()=>0,()=>.5);
  const positions=scene.children.filter(m=>m.geometry.attributes.color).map(m=>m.geometry.attributes.position);
  let t=0;
  const draw=(edge,landing=0,packed=0,v=16,brake=0)=>{
    t+=.1;
    // Isolate pressure by comparing successive cuts at the same drift depth.
    snow({sport,t,x:0,d:0,travel:t*16,v,yaw:0,edge,landing,brake,packed});
  };
  const profile=(j=0)=>{
    const i=j*6,left=positions[0],right=positions[sport==='board'?0:1];
    return [left.getY(i+1)-left.getY(i+2),right.getY(i+4)-right.getY(i+3)];
  };
  draw(0);
  const glide=profile(),base=positions[0].getY(2);
  draw(1);
  const turn=profile();
  draw(-1);
  const reverse=profile();
  assert.deepEqual(profile(1),turn,'old berm changed after edge switch');
  draw(0,1);
  const impact=profile();
  const sink=base-positions[0].getY(2);
  assert.ok(sink>.005&&sink<.008,'base did not compress under impact');
  draw(0,1,1);
  const packed=profile();
  assert.ok(base-positions[0].getY(2)<.001,'groove too deep on piste');
  draw(0,0,0,16,1);
  assert.ok(profile()[0]>glide[0]+.01&&profile()[0]<impact[0],'braking pressure');
  draw(1,0,0,0);
  assert.deepEqual(profile(),glide,'standstill steering displaced snow');
  const gain=(a,i)=>a[i]-glide[i];
  console.log(sport,'mm of extra relief by side in a turn and landing',
    ...[turn,impact].map(a=>a.map((_,i)=>Math.round(gain(a,i)*1000))));
  for(const i of [0,1]){
    assert.ok(Math.abs(gain(turn,i)-gain(reverse,1-i))<1e-6);
    assert.ok(gain(impact,i)>.025&&impact[i]<.08&&packed[i]<.005);
  }
  assert.ok(gain(turn,0)>gain(turn,1)+.015&&gain(turn,0)>.018);
}

// A 480 m run at 24 m/s. Each short feature lasts one source row,
// so dropping alternate rows unconditionally would erase some of them.
function checkArchive(sport,side=0){
  const scene=new Scene(),height=(_,z)=>1000+.08*z+.12*Math.max(0,1-Math.abs(z+120)/.8);
  const snow=trail(scene,height,()=>.5);
  const strips=scene.children.filter(m=>m.geometry.attributes.color);
  const {attributes:{position,color},index,drawRange}=strips[side].geometry;
  const features=new Map();
  const read=i=>[position.getX(i),position.getY(i+1),color.getW(i+2)];
  for(let i=0;i<=600;i++){
    const d=.8*i;
    snow({sport,t:i/30,x:i===201?.1:0,d,travel:d,v:24,yaw:0,
      air:Number(i>300&&i<310),fall:i>340&&i<350?{}:null,
      edge:0,landing:Number(i===250),brake:0,packed:Number(i===175)});
    if([150,175,201,250].includes(i))features.set(i,read(0));
  }
  assert.equal(position.count,320*6,'increased vertex budget');
  assert.ok(drawRange.count<=319*30&&drawRange.count>0,'strip budget');
  const used=new Set(index.array.subarray(0,drawRange.count));
  let first=600,nearSpan=0;
  for(const v of used){
    const i=Math.round(-position.getZ(v)/.8);
    first=Math.min(first,i);
    if(v%6===0&&features.has(i)){
      assert.deepEqual(read(v),features.get(i),'archive changed profile at row '+i);
      features.delete(i);
    }
  }
  for(let j=0;j<drawRange.count;j+=3){
    const ds=Array.from(index.array.subarray(j,j+3),v=>Math.round(-position.getZ(v)/.8));
    const lo=Math.min(...ds),hi=Math.max(...ds);
    assert.ok(hi-lo<=2,'merged more than two intervals');
    if(lo>550)nearSpan=Math.max(nearSpan,hi-lo);
    for(const [a,b] of [[300,310],[340,350]])assert.ok(hi<=a||lo>=b,'archived across air or crash');
  }
  assert.equal(nearSpan,1,'detail lost near rider');
  assert.equal(features.size,0,'lost a short ridge, groomed edge, turn or landing');
  assert.ok(first>0&&first<100,'insufficient or unbounded track history');
  console.log(sport,'archive at 24 m/s retains',((600-first)*.8).toFixed(1),'m');
}

// Traverse a fixed 384 m horizontal path across the mapped top lift area.
// The old flat-spacing budget reached about 164 m in plan view here.
function checkMountain(land,sport){
  let seed=221;
  const scene=new Scene(),snow=trail(scene,land.height,()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  let x=4500,z=3540,travel=0;
  for(let i=0;i<=1440;i++){
    const t=i/60,h=295*Math.PI/180+.38*Math.sin(.87*t);
    const a=x,b=z;
    if(i){x+=16*Math.sin(h)/60;z-=16*Math.cos(h)/60}
    travel+=Math.hypot(x-a,z-b,land.height(x,z)-land.height(a,b));
    snow({sport,t,x,d:-z,travel,v:16,yaw:-h,air:0,edge:.5*Math.cos(.87*t),
      landing:0,brake:0,packed:land.packed(x,z)});
  }
  for(const strip of scene.children.filter(m=>m.geometry.attributes.color).slice(0,sport==='ski'?2:1)){
    const mesh=strip.geometry;
    const count=mesh.drawRange.count,j=Math.max(...mesh.index.array.subarray(0,count));
    const extent=Math.hypot(x-mesh.attributes.position.getX(j),z-mesh.attributes.position.getZ(j));
    assert.ok(count>0&&extent>200,'mapped history too short');
    console.log(sport,'mapped track end-to-end distance',extent.toFixed(1),'m');
  }
}

export function checkTracks(land){
  checkBoardWidth();
  checkArchive('ski',1);
  if(land)for(const sport of ['ski','board'])checkMountain(land,sport);
  for(const sport of ['ski','board']){checkPressure(sport);checkArchive(sport)}
  for(const sport of ['ski','board'])for(const hz of [30,120]){
    const scene=new Scene(),height=(x,z)=>1000+.12*x+.08*z;
    const snow=trail(scene,height,()=>.5);
    const strips=scene.children.filter(m=>m.geometry.attributes.color);
    const [left,right]=strips.map(strip=>strip.geometry);
    assert.equal(left.index,right.index);
    assert.equal(left.attributes.color,right.attributes.color);
    assert.notEqual(left.attributes.position,right.attributes.position);
    const draw=(t,air=0,fall=null)=>snow({sport,t,x:0,d:t*16,travel:t*16,v:16,yaw:0,air,fall,edge:0,landing:0,brake:0});
    function measure(){
      const {attributes:{position},index,drawRange}=strips[0].geometry;
      let oldest=Infinity,latest=-Infinity,maxSpan=0;
      for(let i=0;i<drawRange.count;i+=3){
        const a=index.array[i],b=index.array[i+1],c=index.array[i+2];
        const ds=[a,b,c].map(v=>-position.getZ(v));
        oldest=Math.min(oldest,...ds);latest=Math.max(latest,...ds);
        maxSpan=Math.max(maxSpan,Math.max(...ds)-Math.min(...ds));
        for(const v of [a,b,c]){
          const dy=position.getY(v)-height(position.getX(v),position.getZ(v));
          assert.ok(dy>.001&&dy<.04);
        }
        for(const [from,to] of [[48,56],[80,88]])assert.ok(Math.max(...ds)<=from||Math.min(...ds)>=to,'bridge through jump or fall');
      }
      return {oldest,latest,maxSpan};
    }
    for(let i=0;i<=hz*8;i++){
      const t=i/hz;
      draw(t,Number(t>3&&t<3.5),t>5&&t<5.5?{}:null);
    }
    const {oldest,latest,maxSpan}=measure();
    console.log(sport,hz+' Hz',latest-oldest,'m of history, longest segment',maxSpan);
    assert.ok(oldest<.01&&latest>127.9&&maxSpan<1.2);
    assert.equal(strips.filter(m=>m.geometry.drawRange.count>0).length,sport==='board'?1:2);
    for(let i=hz*8+1;i<=hz*24;i++)draw(i/hz);
    const after=measure();
    console.log(sport,hz+' Hz, retained after 384 m',(after.latest-after.oldest).toFixed(2),'m');
    assert.ok(after.latest-after.oldest>290&&after.oldest>0&&after.maxSpan<1.2);
    draw(0);
    assert.ok(strips.every(m=>m.geometry.drawRange.count===0),'stale tracks after retry');
  }
}
