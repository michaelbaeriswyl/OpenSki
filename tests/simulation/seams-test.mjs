import {ridgeSplits} from '../../src/rendering/ridges.js';
import {backdropGrid,visibleIndices} from '../../src/rendering/landscape.js';
import assert from 'node:assert/strict';
import {transitionGrid,detailEdges} from '../../src/rendering/seams.js';

// Find outward-facing segments in the actual index buffer. Reject folded
// triangles, interior holes, non-manifold joints and missing cull patches.
function inspect(mesh,size=250,perimeter){
  const {geo,parts}=mesh,pos=geo.attributes.position;
  const {start,count:length}=geo.drawRange;
  const indices=geo.index.array.subarray(start,start+length);
  const count=pos.count,edges=new Set(),boundary=[[],[],[],[]];
  let area=0,n=0;
  for(const part of parts){
    const {min,max}=part.box;
    for(const i of part.indices){
      assert.equal(i,indices[n++]);
      assert.ok(min.x<=pos.getX(i)&&max.x>=pos.getX(i)&&min.y<=pos.getY(i)&&max.y>=pos.getY(i)&&min.z<=pos.getZ(i)&&max.z>=pos.getZ(i));
    }
  }
  assert.equal(n,indices.length);
  function edge(a,b){
    if(edges.delete(b*count+a))return;
    assert.ok(!edges.has(a*count+b));
    edges.add(a*count+b);
  }
  for(let i=0;i<n;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    const twice=(pos.getZ(b)-pos.getZ(a))*(pos.getX(c)-pos.getX(a))-
      (pos.getX(b)-pos.getX(a))*(pos.getZ(c)-pos.getZ(a));
    assert.ok(twice>0,'folded or degenerate terrain triangle');
    area+=twice/2;
    edge(a,b);edge(b,c);edge(c,a);
  }
  if(perimeter){
    for(const pair of edges){
      const a=Math.floor(pair/count),b=pair%count;
      perimeter(pos,a,b);
    }
    return area;
  }
  assert.equal(area,size*size);
  geo.computeBoundingBox();
  const {min,max}=geo.boundingBox;
  for(const pair of edges){
    const a=Math.floor(pair/count),b=pair%count;
    const x=pos.getX(a),z=pos.getZ(a),u=pos.getX(b),v=pos.getZ(b);
    const side=z===v&&z===min.z?0:x===u&&x===max.x?1:z===v&&z===max.z?2:x===u&&x===min.x?3:-1;
    assert.ok(side>=0,'open terrain edge');
    const lo=x+z<u+v?a:b;
    boundary[side].push([side%2?pos.getZ(lo):pos.getX(lo),pos.getY(lo)]);
  }
  return boundary.map(list=>list.sort((a,b)=>a[0]-b[0]));
}

export function checkSeams(land){
  checkBackdrop(land);
  checkRidges(land);
  const tiles=Array.from({length:24*24},()=>({next:10}));
  tiles[23].next=2;
  assert.equal(detailEdges(tiles,24),0,'wrapped between rows');
  assert.equal(detailEdges(tiles,22),2);
  assert.equal(detailEdges(tiles,47),1);
  for(const step of [10,25])for(let mask=0;mask<(step===10?16:1);mask++){
    const edges=inspect(transitionGrid(4251,3501,step,land.height,mask));
    for(let k=0;k<4;k++){
      const pitch=mask&(1<<k)?2:10;
      assert.equal(edges[k].length,250/pitch);
      for(let j=0;j<edges[k].length;j++){
        const u=j*pitch;
        const x=4251+[u,250,u,0][k],z=3501+[0,u,250,u][k];
        assert.deepEqual(edges[k][j],[k%2?z:x,Math.fround(land.height(x,z))]);
      }
    }
  }
  // Compare every internal 250 m boundary at 1 m intervals. Reference
  // profiles interpolate the old 10 m and 25 m mesh vertices linearly.
  for(const [fine,coarse] of [[2,10],[10,25]]){
    let n=0,old=0,now=0,worst=0,accuracy=0,before=0;
    for(const horizontal of [true,false])for(let i=1;i<24;i++)for(let j=0;j<24;j++){
      const fixed=250*i+1,base=250*j+1;
      const dem=u=>horizontal?land.height(base+u,fixed):land.height(fixed,base+u);
      const x=horizontal?base:fixed,z=horizontal?fixed:base;
      const {geo}=transitionGrid(x,z,coarse,land.height,fine===2?(horizontal?1:8):0);
      const p=geo.attributes.position,profile=new Map();
      for(let a=0;a<p.count;a++){
        if((horizontal?p.getZ(a):p.getX(a))!==fixed)continue;
        const u=(horizontal?p.getX(a):p.getZ(a))-base;
        profile.set(u,Math.max(profile.get(u)??-Infinity,p.getY(a)));
      }
      function at(u,step,read=dem){
        const s=u-u%step;
        return read(s)+(read(s+step)-read(s))*(u-s)/step;
      }
      for(let u=0;u<250;u++){
        const high=at(u,fine),low=at(u,coarse),matched=at(u,fine,v=>profile.get(v));
        old+=(low-high)**2;now+=(matched-high)**2;
        worst=Math.max(worst,Math.abs(matched-high));
        accuracy+=(matched-dem(u))**2;before+=(low-dem(u))**2;n++;
      }
    }
    const rms=x=>Math.sqrt(x/n);
    console.log('Terrain edges',fine,coarse,n,'seam RMS',rms(old),rms(now),'max',worst,'elevation RMS',rms(before),rms(accuracy));
    assert.ok(n===276000&&rms(old)>.1&&worst<.00013&&accuracy<before*.5);
  }
}

// Exercise the rendered index sets with real elevations. Every 250 m edge
// group can independently enter and leave the full-resolution ring.
function checkBackdrop(land){
  const tiles=Array.from({length:576},()=>({step:25}));
  const all={intersectsBox:()=>true};
  const stats=new Map();
  for(const ring of [1])for(let side=0;side<4;side++){
    const vertical=side%2===1,sign=side===0||side===3?-1:1;
    for(let cross=1-ring;cross<ring;cross++){
      const i=vertical?ring*sign:cross,j=vertical?cross:ring*sign;
      const fixed=1+6000*(sign>0?ring:1-ring),base=1+6000*cross;
      const height=(x,z)=>{
        const d=Math.max(Math.abs(x-3001),Math.abs(z-3001))-3000;
        const f=Math.max(0,Math.min(1,d/100));
        return (1-f)*land.height(x,z)+f*land.far(x,z);
      };
      const edge=u=>vertical?height(fixed,base+u):height(base+u,fixed);
      const {geo,parts}=backdropGrid(i,j,height,tiles);
      const cull=visibleIndices(geo,parts);
      const pitch=50;
      for(const mode of [25,2,0,10]){
        for(let n=0;n<tiles.length;n++)tiles[n].step=mode||((n%24+Math.floor(n/24))%2?2:10);
        cull(all);
        const edges=inspect({geo,parts:parts.filter(p=>p.show)},6000);
        const samples=edges[(side+2)%4];
        let index=0;
        for(let u=0;u<6000;){
          const step=mode===2?2:mode?10:
            (Math.floor(u/250)+(sign>0?23:0))%2?2:10;
          assert.deepEqual(samples[index++],[base+u,Math.fround(edge(u))]);
          u+=step;
        }
        assert.equal(index,samples.length);
        for(let k=0;k<4;k++)if(k!==(side+2)%4)assert.equal(edges[k].length,6000/pitch);
        assert.equal(geo.drawRange.count/3,2*(6000/pitch)**2+samples.length-6000/pitch);
        if(mode===10||!mode)continue;
        const fine=mode===25?10:mode;
        const key=fine+'/'+pitch;
        if(!stats.has(key))stats.set(key,{n:0,before:0,after:0,max:0});
        const stat=stats.get(key),actual=new Map(samples.map(([u,y])=>[u-base,y]));
        const p=geo.attributes.position;
        for(let k=0;k<p.count;k++)if((vertical?p.getX(k):p.getZ(k))===fixed&&
          (vertical?p.getZ(k):p.getX(k))===base+6000)actual.set(6000,p.getY(k));
        assert.equal(actual.get(6000),Math.fround(edge(6000)));
        function at(u,step,read){
          const a=u-u%step;
          return read(a)+(read(a+step)-read(a))*(u-a)/step;
        }
        for(let u=0;u<6000;u++){
          const ref=at(u,fine,edge),gap=at(u,fine,x=>actual.get(x))-ref;
          stat.before+=(at(u,pitch,edge)-ref)**2;
          stat.after+=gap**2;stat.max=Math.max(stat.max,Math.abs(gap));stat.n++;
        }
      }
    }
  }
  for(const [key,r] of stats){
    const before=Math.sqrt(r.before/r.n),after=Math.sqrt(r.after/r.n);
    console.log('Backdrop',key,r.n,'seam RMS',before,after,'max',r.max);
    assert.equal(r.n,24000);
    assert.ok(before>.1&&r.max<.00013);
  }
}

// Cancel matching oriented tile edges in 3D, leaving only the survey
// boundary and the 50 m edge shared with the inner ring.
function checkRidges(land){
  const ridges=ridgeSplits(land.far,land.horizon),seams=new Set();
  assert.deepEqual(ridges,ridgeSplits(land.far),'Sampled heights and ridge splits changed');
  let area=0;
  function join(p,a,b){
    const key=i=>[p.getX(i),p.getY(i),p.getZ(i)].join();
    const x=key(a),y=key(b);
    if(!seams.delete(y+' '+x)){
      assert.ok(!seams.has(x+' '+y));seams.add(x+' '+y);
    }
  }
  for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++){
    if(Math.max(Math.abs(i),Math.abs(j))<=1)continue;
    const mesh=backdropGrid(i,j,land.far,[],ridges);
    visibleIndices(mesh.geo,mesh.parts)({intersectsBox:()=>true});
    area+=inspect(mesh,0,join);
  }
  assert.equal(area,60000**2-18000**2);
  let outer=0,inner=0;
  for(const pair of seams){
    const [[x,y,z],[u,v,w]]=pair.split(' ').map(k=>k.split(',').map(Number));
    assert.ok(x===u||z===w);
    if(x===u?Math.abs(x-3000)===30000:Math.abs(z-3000)===30000)outer+=Math.abs(x-u)+Math.abs(z-w);
    else{
      assert.equal(x===u?Math.abs(x-3001):Math.abs(z-3001),9000);
      assert.equal(Math.abs(x-u)+Math.abs(z-w),50);
      assert.equal(y,Math.fround(land.far(x,z)));assert.equal(v,Math.fround(land.far(u,w)));
      inner++;
    }
  }
  assert.equal(outer,240000);assert.equal(inner,1440);
}
