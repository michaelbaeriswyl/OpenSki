function cutSkis(s,base,sink,changed,count,left,top,N){
  const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
  // Width at half depth. Feather across one 6.25 cm sample spacing
  // so the snow does not catch a different edge at every heading.
  const radius=(s.skiWidth??17)*.005
  const shoulder=radius-.034,slope=1/.068
  const reach=radius+.034
  for(const {mesh,first,step} of s.bases){
    if(step!==-4)continue
    const m=mesh.matrixWorld.elements,p=mesh.geometry.attributes.position
    // The two ends are taken directly from the posed ski. Sample the
    // underside along its length so the upturned ends stay uncovered.
    const front=p.getZ(first),back=p.getZ(0)
    const x=m[12]-left,z=m[14]-top,dx=m[8],dz=m[10]
    const norm=1/Math.max(.2,dx*dx+dz*dz)
    const inv=Math.sqrt(norm)
    const a=x+front*dx,b=z+front*dz,c=x+(back+.12)*dx,d=z+(back+.12)*dz
    const x0=Math.max(2,Math.floor((Math.min(a,c)-reach)*16))
    const z0=Math.max(2,Math.floor((Math.min(b,d)-reach)*16))
    const x1=Math.min(126,Math.ceil((Math.max(a,c)+reach)*16))
    const z1=Math.min(126,Math.ceil((Math.max(b,d)+reach)*16))
    // Visit just the span of the ski on each row instead of scanning
    // the full bounding box of a diagonal ski.
    const ratio=Math.abs(dz)>.08?dx/dz:0
    const half=ratio?16*reach/(inv*Math.abs(dz)):Infinity
    for(let j=z0;j<=z1;j++){
     const w=j/16-z,center=16*(x+w*ratio)
     const lo=Math.max(x0,Math.ceil(center-half)),hi=Math.min(x1,Math.floor(center+half))
     for(let i=lo;i<=hi;i++){
      const v=j*N+i,u=i/16-x
      const along=(u*dx+w*dz)*norm
      if(along<front||along>back+.12)continue
      const across=Math.abs(u*dz-w*dx)*inv
      if(across>=reach)continue
      const t=Math.min(1,Math.max(0,(back-along)/(back-front)))*first/4
      const k=Math.floor(t)*4
      const y=p.getY(k)+(p.getY(Math.min(first,k+4))-p.getY(k))*(t-k/4)
      const bottom=m[13]+along*m[9]+m[5]*y
      const envelope=smooth((along-front)/.14)*smooth((back+.12-along)/.23)
      const width=1-smooth((across-shoulder)*slope)
      const depth=Math.min(s.skiSink+.035,base[v]-bottom+.022)
      const amount=sink[v]+envelope*width*(depth-sink[v])
      if(depth<=0||amount<=sink[v]||amount===0)continue
      if(!sink[v])changed[count++]=v
      sink[v]=amount
     }
    }
  }
  return count
}
import {holdsSnow} from './snow-contact.js';
import * as T from 'three';

// Reconstruct an 8 m square on the same diagonals as the 2 m DEM.
// Only half-metre cells crossed by equipment need the 62.5 mm lattice.
const N=129,step=8,blocks=16;
export function deformation(scene,material,height,land){
  const geo=new T.BufferGeometry(),size=N*N;
  // This lattice always follows snowCenter. Its horizontal offsets are
  // exact sixteenths of a metre. Keep them static and mark the patch
  // with -2, outside the range of terrain normals and snow banks.
  const lattice=new T.BufferAttribute(new Float32Array(size*3),3);
  for(let j=0;j<N;j++)for(let i=0;i<N;i++)lattice.setXYZ(j*N+i,i/16-4,-2,j/16-4);
  // Only the two surface gradients and the height change with each cut.
  const samples=new T.BufferAttribute(new Float32Array(size*3),3);
  const index=new T.BufferAttribute(new Uint16Array(3*18000),1);
  for(const attr of [samples,index])attr.setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',samples);geo.setAttribute('normal',lattice);geo.setIndex(index);
  const mesh=new T.Mesh(geo,material);
  mesh.visible=false;mesh.frustumCulled=false;mesh.name='compressed snow';scene.add(mesh);
  const center=material.uniforms.snowCenter.value;
  const base=new Float32Array(size),sink=new Float32Array(size),fine=new Uint8Array(blocks*blocks);
  const changed=new Uint16Array(size);
  const previousFine=new Uint8Array(fine.length);
  // A fixed snow sample cannot cross the piste edge until the patch moves.
  const surface=new Uint8Array(size),cover=new Uint8Array(size);
  const visit=new Float64Array(size),repeats=new Uint8Array(size),rim=new Float32Array(size);
  let left,top,count=0;
  // Include vertices erased by the next stamp, even when the mesh goes
  // invisible between updates. Three clears ranges after every upload.
  function updates(attr){
    let first=0,last=size-1;
    return (low,high,reset)=>{
      let start=reset?0:3*Math.min(low,first);
      let end=reset?3*size:3*(Math.max(high,last)+1);
      for(const range of attr.updateRanges){
        start=Math.min(start,range.start);end=Math.max(end,range.start+range.count);
      }
      attr.clearUpdateRanges();attr.addUpdateRange(start,end-start);
      attr.needsUpdate=true;
      first=low;last=high;
    };
  }
  const samplesChanged=updates(samples);
  let moved=false;
  function reset(x,z){
    // The two-metre snap moves by an integral number of lattice points.
    // Slide the clean surface in place. Only the newly exposed strips
    // need new terrain heights, piste classifications and snow tests.
    const dx=(x-left)*16,dz=(z-top)*16;
    const overlap=Math.abs(dx)<N&&Math.abs(dz)<N;
    if(overlap){
      const delta=dz*N+dx,from=Math.max(0,delta),to=Math.max(0,-delta);
      base.copyWithin(to,from);
      surface.copyWithin(to,from);
      cover.copyWithin(to,from);
      samples.array.copyWithin(3*to,3*from);
    }
    for(let j=0;j<N;j++){
      const shared=overlap&&j+dz>=0&&j+dz<N;
      const lo=shared&&dx>0?N-dx:0,hi=shared&&dx<=0?-dx:N;
      const w=z+j/16;
      for(let i=lo;i<hi;i++){
        const v=j*N+i;
        surface[v]=cover[v]=0;
        base[v]=height(x+i/16,w);
        samples.setXYZ(v,0,base[v],0);
      }
    }
    left=x;top=z;count=0;moved=true;
  }
  function stitch(){
    // Topology depends only on the fine-cell mask, not on location.
    let changed=false;
    for(let i=0;i<fine.length;i++)if(fine[i]!==previousFine[i]){changed=true;break}
    if(!changed)return;
    previousFine.set(fine);
    let n=0;
    const tri=(a,b,c)=>{index.array[n++]=a;index.array[n++]=b;index.array[n++]=c};
    for(let j=0;j<blocks;j++)for(let i=0;i<blocks;i++){
      const v=step*(j*N+i),id=j*blocks+i;
      if(fine[id]){
        for(let z=0;z<step;z++)for(let x=0;x<step;x++){
          const a=v+z*N+x;
          tri(a,a+N,a+1);tri(a+1,a+N,a+N+1);
        }
      }else if(!(i&&fine[id-1])&&!(i<blocks-1&&fine[id+1])&&
               !fine[id-blocks]&&!fine[id+blocks]){
        // Untouched cells with no hanging edges need just the DEM diagonal.
        tri(v,v+step*N,v+step);
        tri(v+step,v+step*N,v+step*(N+1));
      }else{
        // Split a coarse edge only against a refined neighbour.
        const mid=v+step*(N+1)/2;
        const fan=(a,d,split)=>{
          const stride=split?1:step;
          for(let k=0;k<step;k+=stride)tri(mid,a+k*d,a+(k+stride)*d);
        };
        fan(v,N,i&&fine[id-1]);
        fan(v+N*step,1,fine[id+blocks]);
        fan(v+(N+1)*step,-N,i<blocks-1&&fine[id+1]);
        fan(v+step,-1,fine[id-blocks]);
      }
    }
    geo.setDrawRange(0,n);
    index.clearUpdateRanges();index.addUpdateRange(0,n);index.needsUpdate=true;
  }
  // Use the same midpoint on both sides of the archive boundary.
  function axis(row,side,component){
    if(row.centers)return row.centers[side*2+component];
    if(!row.tracksXZ)return component?row.z:row.x;
    const p=row.tracksXZ[side];
    return (p[6+2*component]+p[9+2*component])*.5;
  }
  function stamp(newer,older,side,board){
    const width=board?.16:.105;
    const x=axis(newer,side,0)-left,z=axis(newer,side,1)-top;
    const dx=axis(older,side,0)-left-x,dz=axis(older,side,1)-top-z;
    const length=dx*dx+dz*dz;
    if(length<1e-6||length>9)return;
    // The two temporary tip sections share the binding distance. Their
    // centres already extend sideways along the deck, unlike the wake.
    const extra=board&&newer.distance!==older.distance?Math.max(newer.sweep,older.sweep):0;
    const invLength=extra?1/Math.sqrt(length):0;
    const radius=width*1.9+extra;
    const maxI=Math.min(126,Math.ceil(16*(Math.max(x,x+dx)+radius)));
    const maxJ=Math.min(126,Math.ceil(16*(Math.max(z,z+dz)+radius)));
    const minI=Math.max(2,Math.floor(16*(Math.min(x,x+dx)-radius)));
    for(let j=Math.max(2,Math.floor(16*(Math.min(z,z+dz)-radius)));j<=maxJ;j++){
      for(let i=minI;i<=maxI;i++){
        const u=i/16-x,w=j/16-z,t=Math.max(0,Math.min(1,(u*dx+w*dz)/length));
        let distance2=(u-t*dx)**2+(w-t*dz)**2;
        if(extra){
          // Sweep the groove sideways, leaving the end caps and the
          // powder berm the same thickness as on a straight pass.
          const lateral=Math.abs(u*dz-w*dx)*invLength;
          const span=newer.sweep+t*(older.sweep-newer.sweep);
          distance2=Math.max(0,distance2-lateral*lateral)+Math.max(0,lateral-span)**2;
        }
        const r2=distance2/(width*width);
        if(r2>=1.9**2)continue;
        const v=j*N+i,depth=newer.depth[side]+t*(older.depth[side]-newer.depth[side]);
        if(r2>=1){
          // A loose, rounded berm spans 90% of the groove radius.
          // Groomed snow compacts with much less displaced material.
          // At a shared endpoint, the nearer edge governs the ridge.
          // Taking the maximum here would build a hummock at every row.
          if(sink[v]>0||sink[v]<0&&r2>=rim[v])continue;
          const f=(Math.sqrt(r2)-1)/.9;
          const pack=newer.pack+t*(older.pack-newer.pack);
          // The two ski grooves share the narrow inner bank.
          const raised=(board?.34:.4)*depth*(1-.8*pack)*(4*f*(1-f))**2;
          if(raised<1e-7)continue;
          if(!sink[v])changed[count++]=v;
          rim[v]=r2;sink[v]=-raised;
        }else{
          const amount=depth*(1-r2)**2;
          if(amount<1e-7)continue;
          // Overlapping end caps from adjacent rows belong to one pass.
          // The arc length at closest approach also works on merged rows.
          const at=newer.distance+t*(older.distance-newer.distance);
          if(sink[v]<=0){
            if(!sink[v])changed[count++]=v;
            repeats[v]=0;
          }else if(visit[v]-at>1)repeats[v]=Math.min(2,repeats[v]+1);
          visit[v]=at;
          sink[v]=Math.max(amount,sink[v]);
        }
      }
    }
  }
  function offset(x,z){
    const u=(x-left)*16,w=(z-top)*16;
    if(u<0||w<0||u>=128||w>=128)return 0;
    const a=Math.floor(u),b=Math.floor(w),i=a+N*b,t=u-a,r=w-b;
    return t+r<1?sink[i]*(1-t-r)+sink[i+1]*t+sink[i+N]*r:
      sink[i+1+N]*(t+r-1)+sink[i+N]*(1-t)+sink[i+1]*(1-r);
  }
  return function update(path,s,archive=[]){
    center.set(-100,-100);mesh.visible=false;
    if(s.sport==='flight'||(path.length<2&&!s.skiSink))return;
    const x=Math.round((s.x-1)/2)*2+1,z=Math.round((-s.d-1)/2)*2+1;
    for(let k=0;k<count;k++){
      const v=changed[k];samples.setXYZ(v,0,base[v],0);
    }
    if(left!==x-4||top!==z-4)reset(x-4,z-4);
    count=0;sink.fill(0);fine.fill(0);
    const board=s.sport==='board';
    // Rebuild only nearby segments from the bounded strip archive. A
    // return to an old trail recovers its groove without a map-sized grid.
    for(let j=1;j<path.length+archive.length;j++){
      const a=j<=path.length?path[j-1]:archive[j-path.length-1];
      const b=j<path.length?path[j]:archive[j-path.length];
      // Include the full segment, even if it crosses the patch boundary.
      if((a.x<s.x-3.5&&b.x<s.x-3.5)||(a.x>s.x+3.5&&b.x>s.x+3.5)||
         (a.z< -s.d-3.5&&b.z< -s.d-3.5)||(a.z> -s.d+3.5&&b.z> -s.d+3.5))continue;
      if(a.cut||a.skip||b.skip||a.distance-b.distance>=3)continue;
      for(let side=0;side<(board?1:2);side++){
        stamp(a,b,side,board);
      }
    }
    // Push the loose layer up around the running bases, then leave
    // the compressed grooves behind as the equipment moves on. The
    // upturned ends stay clear. Never add this to archived track depth.
    if(s.powder>0){
      const c=Math.cos(s.yaw),sn=Math.sin(s.yaw);
      const load=T.MathUtils.smoothstep(s.powder,0,.006);
      // Under a sideways board the loose layer ends just behind the
      // bindings. A long mound would cover the freshly scraped swath.
      const support=board?.92-.67*T.MathUtils.smoothstep(path[0].sweep,.05,.65):.92;
      const u=(s.x-left)*16,w=(-s.d-top)*16;
      for(let j=Math.ceil(w-15);j<=w+15;j++)for(let i=Math.ceil(u-15);i<=u+15;i++){
        const dx=(i-u)/16,dz=(j-w)/16;
        const across=dx*c-dz*sn,along=dx*sn+dz*c;
        const r2=(across/.68)**2+(along/support)**2;
        if(r2>=1)continue;
        const v=j*N+i;
        if(land){
          if(!surface[v])surface[v]=land.packed(left+i/16,top+j/16)>=.5?2:1;
          if(surface[v]===2)continue;
        }
        if(!sink[v])changed[count++]=v;
        // Retain the groove as the rider slows or passes the edge.
        const blend=load*(1-T.MathUtils.smoothstep(r2,.16,1));
        sink[v]+=blend*(Math.min(sink[v],-s.powder)-sink[v]);
      }
    }
    for(let k=0;k<count;k++){const v=changed[k];if(sink[v]>0)sink[v]=Math.min(.05,sink[v]*(1+.18*repeats[v]));}
    if(s.skiSink)count=cutSkis(s,base,sink,changed,count,left,top,N);
    let visible=false;
    for(let k=0;k<count;k++){
      const v=changed[k],i=v%N,j=(v-i)/N;
      // Fade before the patch boundary, independently of grid snaps.
      const du=left+i/16-s.x,dv=top+j/16+s.d,d2=du*du+dv*dv;const d=d2>1.65*1.65?Math.sqrt(d2):0;
      // Each separate return compresses a cut up to the saturation limit.

      sink[v]*=1-T.MathUtils.smoothstep(d,1.65,2.45);
      if(sink[v]&&land){
        if(!cover[v])cover[v]=holdsSnow(land,left+i/16,top+j/16)?1:2;
        if(cover[v]===2)sink[v]=0;
      }
      if(!sink[v])continue;
      visible=true;
      for(let y=(j-1)>>3;y<=j>>3;y++)for(let x=(i-1)>>3;x<=i>>3;x++)fine[y*blocks+x]=1;
    }
    if(!visible)return;
    let low=size,high=-1;
    for(let k=0;k<count;k++){
      const v=changed[k];
      low=Math.min(low,v);high=Math.max(high,v);
      const gx=sink[v-1]-sink[v+1],gz=sink[v-N]-sink[v+N];
      // Keep the physical depth. Limit lighting slopes only around
      // immersed skis so grid facets do not read as strips of rock.
      const near=s.skiSink&&Math.abs(v%N-(s.x-left)*16)<23&&Math.abs((v/N|0)-(-s.d-top)*16)<23;
      const gain=near?8/(1+58*Math.max(Math.abs(gx),Math.abs(gz))):8;
      samples.setXYZ(v,gain*gx,base[v]-sink[v],gain*gz);
    }
    samplesChanged(low,high,moved);moved=false;
    stitch();center.set(x,z);mesh.visible=true;
    return offset;
  };
}
