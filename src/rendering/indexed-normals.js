import {BufferAttribute} from 'three';
// The terrain grids, garment panels and runners have indexed Float32 triples.
// Accumulate in face order, with the same rounding at each shared vertex
// as BufferGeometry.computeVertexNormals, without the temporary vectors.
export function refitNormals(geometry){
  const {position}=geometry.attributes;
  if(!geometry.attributes.normal)geometry.setAttribute('normal',new BufferAttribute(new Float32Array(position.count*3),3));
  const normal=geometry.attributes.normal;
  indexedNormals(position.array,normal.array,geometry.index.array);
  normal.needsUpdate=true;
}

export function indexedNormals(p,n,t){
  n.fill(0);
  for(let i=0;i<t.length;i+=3){
    const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3;
    const x=p[c]-p[b],y=p[c+1]-p[b+1],z=p[c+2]-p[b+2];
    const u=p[a]-p[b],v=p[a+1]-p[b+1],w=p[a+2]-p[b+2];
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
    n[a]+=nx;n[a+1]+=ny;n[a+2]+=nz;
    n[b]+=nx;n[b+1]+=ny;n[b+2]+=nz;
    n[c]+=nx;n[c+1]+=ny;n[c+2]+=nz;
  }
  for(let i=0;i<n.length;i+=3){
    const x=n[i],y=n[i+1],z=n[i+2],s=1/(Math.sqrt(x*x+y*y+z*z)||1);
    n[i]=x*s;n[i+1]=y*s;n[i+2]=z*s;
  }
}
