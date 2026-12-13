import assert from 'node:assert/strict';
import layer from '../../mountains/schwarzsee/pistes.json' with {type:'json'};
import {starts,pistes} from '../../src/world/pistes.js';
import {full} from '../../src/world/terrain.js';
import {startFlight,stepFlight} from '../../src/physics/flight.js';
import {start,advance} from '../../src/physics/physics.js';
import {contains} from '../../src/world/footprint.js';
import {collider} from '../../src/physics/collision.js';

function gap([x,z],[a,b],[u,v]){
  const dx=u-a,dz=v-b;
  const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1)));
  return Math.hypot(x-a-t*dx,z-b-t*dz);
}

function checkStations(land,length){
  // Keep the source audit even though the actual route overlay stops short.
  const conflicts=new Set();
  for(const {id,points} of layer.runs)for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[u,v]=points[i];
    const hit=land.sweep(x,z,u-x,v-z,0,0,true);
    if(hit)conflicts.add(id+' '+hit.kind);
  }
  assert.deepEqual([...conflicts].sort(),['39215317 Lift tower','1569075221 Lift tower',
    '159152799 Building','159310519 Building','159310521 Building'].sort());

  const poles=land.lifts.flatMap(l=>l.points);
  let remaining=0,margin=Infinity;
  assert.deepEqual(pistes.map(r=>r.id),layer.runs.map(r=>r.id).filter(id=>id!==159310519));
  for(const {id,points,...metadata} of pistes){
    const {points:original,id:source,...info}=layer.runs.find(r=>r.id===id);
    assert.deepEqual(metadata,info);
    assert.ok(points.length>=2);
    for(let i=1;i<points.length;i++){
      const p=points[i-1],q=points[i],dx=q[0]-p[0],dz=q[1]-p[1];
      assert.ok(original.some((a,j)=>j&&gap(p,original[j-1],a)<1e-6&&gap(q,original[j-1],a)<1e-6),
        'segment left source line '+source);
      assert.equal(land.sweep(...p,dx,dz,0,0,true),undefined,'blocked way '+id);
      remaining+=Math.hypot(dx,dz);
      // For disjoint segments a closest pair includes an endpoint.
      // Check both directions, allowing for the player's collision radius.
      for(const pole of poles)margin=Math.min(margin,gap(pole,p,q)-.72);
      for(const [k,hut] of land.buildings.entries()){
        if(gap(hut,p,q)>Math.hypot(hut[2],hut[3])/2+5)continue;
        for(const ring of land.roofs[k].rings)for(let j=0;j<ring.length;j++){
          const a=ring[j],b=ring[(j+1)%ring.length];
          margin=Math.min(margin,gap(a,p,q)-.5,gap(p,a,b)-.5,gap(q,a,b)-.5);
        }
      }
    }
  }
  assert.ok(remaining>=length*.997&&remaining<=length);
  assert.ok(margin>1.3);
  console.log('Station conflicts',conflicts.size,'→ 0, playable metres',remaining.toFixed(2),
    'removed', (length-remaining).toFixed(2),'minimum extra clearance',margin.toFixed(3),'m');
}

export function checkMap(land){
  const trees=land.trees.filter(Boolean),trunks=new Set(),crowns=new Set();
  let length=0,minimum=Infinity;
  assert.equal(layer.runs.length,34);
  assert.deepEqual(['easy','intermediate','expert'].map(g=>layer.runs.filter(r=>r.grade===g).length),[24,9,1]);
  for(const {points} of layer.runs)for(let j=1;j<points.length;j++){
    // Test every tree near the whole segment including round end caps,
    // independently of the shader raster, spatial index and tree filter.
    const [x,z]=points[j-1],[u,v]=points[j];
    const d=Math.hypot(u-x,v-z);
    if(!d)continue;
    length+=d;
    const c=(u-x)/d,s=(v-z)/d,m=(x+u)/2,n=(z+v)/2;
    for(const t of trees){
      if(Math.abs(t.x-m)>d/2+22||Math.abs(t.z-n)>d/2+22)continue;
      const a=(t.x-x)*c+(t.z-z)*s,b=(t.z-z)*c-(t.x-x)*s;
      const gap=Math.hypot(b,Math.max(0,-a,a-d))-8;
      if(gap<=.78)trunks.add(t);
      // .184 * 1.29 * 1.12 * hypot(1,.275) covers near boughs.
      // .47 * 1.12 / 2 covers the distant tree cards.
      if(gap<=.276*t.h)crowns.add(t);
      minimum=Math.min(minimum,gap-.276*t.h);
    }
  }
  console.log('Piste metres',length.toFixed(1),'trees',trees.length,'trunk overlaps',trunks.size,'crown envelope overlaps',crowns.size,'minimum margin',minimum.toFixed(2),'m');
  assert.ok(Math.abs(length-12912.88)<.1);
  const drops=starts(land);
  assert.equal(drops.length,10);
  assert.match(drops.find(d=>d.name==='Kaiseregg blau').grades,/Blue.*Red|Red.*Blue/);
  for(const drop of drops){
    assert.ok(!land.sweep(drop.x,drop.z,-10*Math.sin(drop.heading),10*Math.cos(drop.heading),0,0,true),'camera blocked at '+drop.name);
    const pilot=startFlight(land,drop);
    for(let i=0;i<1200;i++)stepFlight(land,full,pilot,{},1/120);
    assert.ok(!pilot.end&&pilot.air>0,drop.name+' flight');
    for(const sport of ['ski','board']){
      const s={...start(land,drop),sport};
      for(let i=0;i<600;i++)advance(land,full,s,{turn:0,brake:false,tuck:true},1/120);
      assert.ok(!s.end&&s.travel>20,drop.name+' '+sport);
    }
  }
  const ring=layer.shoreline.points,xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
  const west=Math.min(...xs),east=Math.max(...xs),north=Math.min(...zs),south=Math.max(...zs);
  let union=0,diff=0;
  const overlaps=[[2,0],[-2,0],[0,2],[0,-2]].map(([dx,dz])=>({dx,dz,n:0}));
  for(let i=0;i<land.water.length;i++){
    const x=i%3000*2+1,z=Math.floor(i/3000)*2+1;
    const lake=x>=west&&x<=east&&z>=north&&z<=south&&contains([ring],x,z);
    if(lake)for(const trial of overlaps)trial.n+=land.lake(x-trial.dx,z-trial.dz);
    if(lake||land.water[i])union++;
    if(lake!==!!land.water[i])diff++;
  }
  console.log('Lake outline disagreement',(100*diff/union).toFixed(3)+'%',4*diff,'m²');
  assert.ok(diff/union<.025);
  checkShoreline(land,ring,overlaps,2*union-diff);
  checkStations(land,length);
  for(const [i,[x,z,w,d,a,peak]] of land.buildings.entries()){
    assert.ok(Math.abs(Math.max(...land.roofs[i].faces.flat().map(p=>p[2]))-peak)<.002);
    const hut={rings:land.roofs[i].rings,x,z,w,d,c:Math.cos(a),s:Math.sin(a),y:peak};
    const check=collider([hut],[],[],()=>false,land.height);
    const [u,v]=hut.rings[0][0];
    assert.equal(check(u,v,0,0,peak+2,0),undefined);
    assert.equal(check(u,v,0,0,peak+2,-3)?.kind,'Building');
  }
  const rings=[[[0,0],[4,0],[4,1],[1,1],[1,4],[0,4]]];
  const sweep=collider([{rings,x:2,z:2,c:1,s:0,w:4,d:4,y:8}],[],[],()=>false,()=>0);
  assert.equal(sweep(3,3,0,-1,0,0,true),undefined);
  assert.equal(sweep(3,3,0,-3,0,0,true).fraction,.5);
  assert.equal(sweep(3,3,0,-3,12,0),undefined);
  assert.ok(trees.length>69000&&trunks.size===0&&crowns.size===0);
}

// Inspect each exposed edge of every water cell once. Equal lengths
// make the quantiles independent of the spacing of OSM way vertices.
function checkShoreline(land,ring,overlaps,total){
  assert.deepEqual(ring.at(-1),ring[0]);
  const edges=[];
  for(let i=0;i<land.water.length;i++)if(land.water[i]){
    const x=i%3000*2+1,z=Math.floor(i/3000)*2+1;
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]])
      if(!land.lake(x+2*dx,z+2*dz))edges.push([x+dx,z+dz]);
  }
  function compare(dx,dz){
    const errors=edges.map(([x,z])=>{
      const p=[x+dx,z+dz];
      let d=Infinity;
      for(let i=1;i<ring.length;i++)d=Math.min(d,gap(p,ring[i-1],ring[i]));
      return {p,d};
    }).sort((a,b)=>a.d-b.d);
    const at=q=>errors[Math.ceil(errors.length*q)-1].d;
    return {n:edges.length,median:at(.5),mean:errors.reduce((s,v)=>s+v.d,0)/edges.length,
      p95:at(.95),p99:at(.99),worst:errors.at(-1),over10:errors.filter(v=>v.d>10).length};
  }
  const score=compare(0,0);
  const shifted=overlaps.map(({dx,dz})=>compare(dx,dz));
  // Measure in the other direction as well. Space the probes at one
  // metre along the polyline, carrying residual distance through bends.
  const back=[];
  let offset=.5;
  for(let i=1;i<ring.length;i++){
    const [x,z]=ring[i-1],dx=ring[i][0]-x,dz=ring[i][1]-z;
    const len=Math.hypot(dx,dz);
    for(;offset<len;offset++){
      const u=x+offset*dx/len,v=z+offset*dz/len;
      let best=Infinity;
      for(const [a,b] of edges){
        // A vertical two-metre edge has even X and odd Z, and vice versa.
        const ex=Math.max(0,Math.abs(u-a)-(a%2));
        const ez=Math.max(0,Math.abs(v-b)-(b%2));
        best=Math.min(best,ex*ex+ez*ez);
      }
      back.push(Math.sqrt(best));
    }
    offset-=len;
  }
  back.sort((a,b)=>a-b);
  console.log('Lake cells → OSM',score,'2 m shifts E/W/S/N',shifted.map(x=>x.mean));
  const p95=back[Math.ceil(back.length*.95)-1];
  console.log('OSM → lake cells',back.length,'p95',p95,'max',back.at(-1));
  assert.ok(score.n>2400&&score.median<2.4&&score.mean<3.52&&score.p95<8.6);
  assert.ok(score.worst.d<55&&score.over10<=82,'new shoreline outlier');
  assert.ok(back.length>3600&&p95<6.4&&back.at(-1)<16.5,'missing shoreline coverage');
  // Negative controls shift the water mask by one grid cell without
  // modifying the production data. The old union check misses two.
  const areaErrors=overlaps.map(({n})=>(total-2*n)/(total-n));
  console.log('2 m shifts, area errors',areaErrors);
  assert.ok(shifted.every(x=>x.mean>3.52&&x.mean>score.mean+.06),'missed one-cell translation');
}
