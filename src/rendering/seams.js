import {refitNormals} from './indexed-normals.js';
import * as T from 'three';

const size=250,cache=new Map();
// Edge bits clockwise from north. A 25 m tile always has a 10 m
// perimeter. Only a 10 m tile can have a full-resolution neighbour.
export function detailEdges(tiles,i){
  return (tiles[i-24]?.next===2?1:0)|
    (i%24<23&&tiles[i+1].next===2?2:0)|
    (tiles[i+24]?.next===2?4:0)|
    (i%24&&tiles[i-1].next===2?8:0);
}

// Connect each edge to the first interior row. Merge the two sequences
// by midpoint so triangles stay local even at the 25 m to 10 m seam.
function pattern(step,fine){
  const key=step*16+fine;
  if(cache.has(key))return cache.get(key);
  const points=[],ids=new Map(),patches=new Map();
  function point(x,z){
    const code=x+256*z;
    if(!ids.has(code)){ids.set(code,points.length);points.push([x,z])}
    return ids.get(code);
  }
  function triangle(a,b,c){
    const [x,z]=points[a],w=step*6;
    const patch=Math.floor(x/w)+32*Math.floor(z/w);
    if(!patches.has(patch))patches.set(patch,[]);
    patches.get(patch).push(a,b,c);
  }
  for(let z=step;z<size-step;z+=step)for(let x=step;x<size-step;x+=step){
    const a=point(x,z),b=point(x,z+step),c=point(x+step,z);
    triangle(a,b,c);
    triangle(c,b,point(x+step,z+step));
  }
  for(let side=0;side<4;side++){
    function at(u,v){
      if(side===0)return point(u,v);
      if(side===1)return point(size-v,u);
      if(side===2)return point(size-u,size-v);
      return point(v,size-u);
    }
    const pitch=fine&(1<<side)?2:10;
    let u=0,v=step;
    while(u<size||v<size-step){
      const a=at(u,0),b=at(v,step);
      const difference=(u+pitch/2)-(v+step/2);
      if(v===size-step||u<size&&(difference<0||difference===0&&side%2===0)){
        u+=pitch;
        triangle(a,b,at(u,0));
      }else{
        v+=step;
        triangle(a,b,at(v,step));
      }
    }
  }
  // Even the densest 10 m tile has fewer than 1,100 vertices.
  // Bounds only need each vertex once, even when six triangles share it.
  const groups=Array.from(patches.values(),a=>Uint16Array.from(a));
  const layout={points,groups,vertices:groups.map(g=>Uint16Array.from(new Set(g)))};
  cache.set(key,layout);
  return layout;
}

export function transitionGrid(x,z,step,height,fine=0){
  const {points,groups,vertices}=pattern(step,fine);
  const pos=new T.BufferAttribute(new Float32Array(points.length*3),3);
  for(let i=0;i<points.length;i++){
    const [u,v]=points[i];
    pos.setXYZ(i,x+u,height(x+u,z+v),z+v);
  }
  const geo=new T.BufferGeometry().setAttribute('position',pos);
  const indices=new Uint16Array(groups.reduce((n,g)=>n+g.length,0)),p=new T.Vector3();
  let offset=0;
  const parts=groups.map((group,k)=>{
    const box=new T.Box3();
    for(const i of vertices[k])box.expandByPoint(p.fromBufferAttribute(pos,i));
    indices.set(group,offset);offset+=group.length;
    // Only the batched 25 m meshes rebase indices in place.
    return {box,indices:step===25?group.slice():group};
  });
  geo.setIndex(new T.BufferAttribute(indices,1));
  return {geo,parts};
}

// Refine only triangles touching an inward-facing backdrop edge. At the playable boundary,
// store both edge index patterns over the same positions and select by
// the adjoining 250 m tile, without rebuilding vertices on level changes.
export function stitchBackdrop(geo,parts,i,j,height,tiles){
  const vertical=Math.abs(i)>Math.abs(j);
  const axis=vertical?i:j;
  const fixed=1+6000*(axis>0?axis:axis+1);
  const old=geo.attributes.position;
  const pitch=2,n=25;
  const pos=new T.BufferAttribute(new Float32Array((old.count+6000/pitch*(n-1)/n)*3),3);
  pos.array.set(old.array);
  const cross=a=>vertical?pos.getX(a):pos.getZ(a);
  const along=a=>vertical?pos.getZ(a):pos.getX(a);
  const patches=[],point=new T.Vector3(),edges=new Map();
  let count=old.count;
  for(const part of parts){
    const key=vertical?'x':'z';
    if(part.box.min[key]!==fixed&&part.box.max[key]!==fixed){
      patches.push(part);
      continue;
    }
    const ids=part.indices,remain=[];
    for(let k=0;k<ids.length;k+=3){
      let side=0;
      while(side<3&&(cross(ids[k+side])!==fixed||cross(ids[k+(side+1)%3])!==fixed))side++;
      if(side===3){remain.push(ids[k],ids[k+1],ids[k+2]);continue}
      const a=ids[k+side],b=ids[k+(side+1)%3],c=ids[k+(side+2)%3];
      const span=[a];
      for(let t=1;t<n;t++){
        const u=along(a)+t*(along(b)-along(a))/n;
        const x=vertical?fixed:u,z=vertical?u:fixed;
        pos.setXYZ(count,x,height(x,z),z);span.push(count++);
      }
      span.push(b);
      const tile=Math.floor((along(a)+along(b)-2)/500);
      const edge=tiles[vertical?24*tile+(i>0?23:0):tile+(j>0?23*24:0)];
      for(const full of [false,true]){
        const id=2*tile+Number(full),stride=full?1:5;
        if(!edges.has(id))edges.set(id,{edge,full,indices:[],box:new T.Box3()});
        const {indices}=edges.get(id);
        for(let t=0;t<n;t+=stride)indices.push(span[t],span[t+stride],c);
      }
    }
    patches.push({box:part.box,indices:Uint32Array.from(remain)});
  }
  for(const p of edges.values()){
    for(const v of p.indices)p.box.expandByPoint(point.fromBufferAttribute(pos,v));
    p.indices=Uint32Array.from(p.indices);patches.push(p);
  }
  geo.setAttribute('position',pos);
  const index=new Uint32Array(patches.reduce((s,p)=>s+p.indices.length,0));
  let offset=0;
  for(const p of patches){index.set(p.indices,offset);offset+=p.indices.length}
  geo.setIndex(new T.BufferAttribute(index,1));
  geo.deleteAttribute('normal');
  refitNormals(geo);
  return {geo,parts:patches};
}
