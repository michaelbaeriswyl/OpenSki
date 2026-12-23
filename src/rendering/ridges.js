import {refitNormals} from './indexed-normals.js';
import * as T from 'three';

// A fixed binary triangle mesh at survey resolution on sharp ridges.
// Each split is keyed by its midpoint, shared across both incident
// triangles and across tiles. Propagate child splits to both parents.
const N=1201,origin=-27000;
// Match the playable tiles' 1 m offset only on the shared 18 km square.
function coord(k,l){return origin+k*50+Number(Math.max(Math.abs(k-600),Math.abs(l-600))===180)}

export function ridgeSplits(height,samples){
  const split=new Uint8Array(N*N),elev=new Float32Array(N*N);
  // Nearly every vertex is already on the source grid. Only interpolate
  // the offset seam and the clamped south and east survey boundaries.
  if(samples)elev.set(samples);
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    if(samples&&i<N-1&&j<N-1&&Math.max(Math.abs(i-600),Math.abs(j-600))!==180)continue;
    elev[j*N+i]=height(coord(i,j),coord(j,i));
  }
  // Resolve broad shoulders first. Spend the remaining detail on high
  // ridges where small errors can change the skyline.
  function tolerance(r,k,s){
    const heightFactor=Math.min(1.14,Math.max(.78,1.70-elev[k]*.0005));
    return (6+.03*r)*(s===2 ? .72 : 1.14)*heightFactor;
  }
  for(const s of [1,2]){
    for(let j=0;j<N;j+=s)for(let i=0;i<N;i+=s){
      if(!((i^j)&s))continue;
      const k=j*N+i,axis=i&s?1:N;
      const r=Math.max(Math.abs(i-600),Math.abs(j-600));
      if(r===180||Math.abs(elev[k]-(elev[k-axis*s]+elev[k+axis*s])*.5)>tolerance(r,k,s)||
        (s>1&&(split[k-1-N]||split[k-1+N]||split[k+1-N]||split[k+1+N])))split[k]=1;
    }
    for(let j=s;j<N;j+=2*s)for(let i=s;i<N;i+=2*s){
      const k=j*N+i;
      const diag=s===2||((i^j)&2)?N-1:N+1;
      const r=Math.max(Math.abs(i-600),Math.abs(j-600));
      if(split[k-s]||split[k+s]||split[k-s*N]||split[k+s*N]||
        Math.abs(elev[k]-(elev[k+s*diag]+elev[k-s*diag])*.5)>tolerance(r,k,s))split[k]=1;
    }
  }
  return {split,elev};
}

export function ridgeTile(i,j,{split,elev}){
  // Cut the outermost tiles at the survey boundary. Clamping the last
  // elevation for another 3 km used to stretch peaks into long walls.
  const x=Math.max(0,540+120*i),z=Math.max(0,540+120*j);
  const right=Math.min(N-1,660+120*i),bottom=Math.min(N-1,660+120*j);
  const ids=new Map(),positions=[],indices=[],parts=[];
  function point(k){
    let id=ids.get(k);
    if(id===undefined){
      id=positions.length/3;ids.set(k,id);
      const u=k%N,v=Math.floor(k/N);
      positions.push(coord(u,v),elev[k],coord(v,u));
    }
    return id;
  }
  function triangle(a,b,c,levels=4){
    const m=(a+b)/2;
    if(levels&&split[m]){
      triangle(c,a,m,levels-1);triangle(b,c,m,levels-1);
    }else indices.push(point(a),point(b),point(c));
  }
  for(let row=z;row<bottom;row+=20)for(let col=x;col<right;col+=20){
    const start=indices.length;
    for(let v=row;v<row+20;v+=4)for(let u=col;u<col+20;u+=4){
      const k=v*N+u;
      triangle(k+4*N,k+4,k);
      triangle(k+4,k+4*N,k+4*N+4);
    }
    const box=new T.Box3(),p=new T.Vector3();
    for(let k=start;k<indices.length;k++)box.expandByPoint(p.fromArray(positions,3*indices[k]));
    parts.push({box,indices:Uint32Array.from(indices.slice(start))});
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setIndex(new T.Uint32BufferAttribute(indices,1));
  refitNormals(geo);
  return {geo,parts};
}

// Keep shading independent of triangle size. Store gradients, solar
// occlusion and local convexity directly from the sampled DHM25 field.
export function ridgeLight({elev},direction){
  const data=new Uint8ClampedArray(N*N*4);
  for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){
    const k=j*N+i;
    data[4*k]=128+.84*(elev[k+1]-elev[k-1]);
    data[4*k+1]=128+.84*(elev[k+N]-elev[k-N]);
    // Blend local curvature with 200 m shoulders and gullies from the
    // same DEM. Store in the existing relief channel, no extra texture.
    const r=Math.min(4,i,j,N-1-i,N-1-j);
    const shoulder=4*elev[k]-elev[k-r]-elev[k+r]-elev[k-r*N]-elev[k+r*N];
    data[4*k+3]=128+1.7*(4*elev[k]-elev[k-1]-elev[k+1]-elev[k-N]-elev[k+N])+.34*shoulder;
  }
  const tex=new T.DataTexture(new Uint8Array(data.buffer),N,N);
  tex.magFilter=tex.minFilter=T.LinearFilter;
  function update(sun){
    if(sun.y<=0){
      for(let k=2;k<data.length;k+=4)data[k]=255;
      tex.needsUpdate=true;
      return;
    }
    const along=Math.abs(sun.z)>Math.abs(sun.x);
    const major=along?sun.z:sun.x,scale=Math.abs(major);
    const drift=-(along?sun.x:sun.z)/scale,fall=50*sun.y/scale;
    let prev=new Float32Array(N),next=new Float32Array(N);
    for(let line=0;line<N;line++){
      const m=major>0?N-1-line:line;
      for(let u=0;u<N;u++){
        const k=along?m*N+u:u*N+m;
        const a=u-drift,b=Math.floor(a);
        const incoming=a<0||a>N-1?0:prev[b]+(prev[Math.min(b+1,N-1)]-prev[b])*(a-b)-fall;
        next[u]=Math.max(elev[k],incoming);
        // Encode occlusion before texture filtering so a deep shadow on
        // one side of a ridge cannot spill across an entire 50 m cell.
        data[4*k+2]=155*(incoming-elev[k]);
      }
      [prev,next]=[next,prev];
    }
    tex.needsUpdate=true;
  }
  update(direction);
  return {tex,update};
}
