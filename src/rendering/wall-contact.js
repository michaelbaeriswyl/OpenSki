import {DataTexture,LinearFilter,RedFormat,Vector2} from 'three';

// Map the same outer ring segments as the chalet walls onto the snow
// shader. No offset mesh, so the gradient follows slopes and deformation.
// Cover the 45 m fade plus up to 4 m of snap offset on each side.
// Keep the original 12.5 cm sampling so edges stay stable in motion.
const span=100,size=span*8,step=span/size;
export const wallContactGLSL=`
  uniform sampler2D wallMap;
  uniform vec2 wallCenter;
  uniform bool nearWalls;
  float wallProfile(vec2 p,float dist){
    if(!nearWalls||dist>=45.)return 0.;
    vec2 uv=(p-wallCenter)/${span}.+.5;
    return textureLod(wallMap,uv,0.).r;
  }
  // Compacted snow fills the entire area up to the wall. Use the
  // surrounding light for the white and grey flecks, with no bright rim.
  vec3 snowLine(vec3 col,float profile,float grain,float dist){
    float cover=smoothstep(.0,.82,profile);
    float light=dot(col,vec3(.25,.55,.20));
    vec3 frost=mix(col,vec3(light)*vec3(.987,.998,1.015),.54);
    float shade=.134+.167*profile+.058*smoothstep(.8,1.,profile);
    float variation=clamp(.30*grain,-.07,.105);
    return (frost*(1.-shade+variation)-col)*cover*(1.-smoothstep(30.,45.,dist));
  }
`;

export function wallContact(roofs,lifts=[]){
  const pixels=new Uint8Array(size*size);
  const texture=new DataTexture(pixels,size,size,RedFormat);
  texture.magFilter=texture.minFilter=LinearFilter;
  texture.needsUpdate=true;
  const center=new Vector2(Infinity,Infinity),nearWalls={value:false};
  const uniforms={wallMap:{value:texture},wallCenter:{value:center},nearWalls};
  // An 8 m recenter only needs segments in the adjoining footprint.
  // Index those once per mountain. A long wall can span multiple bins.
  const bins=new Map(),radius=1.24,margin=span/2+radius;
  for(const {rings} of roofs)for(const ring of rings)for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length];
    const low=k=>Math.floor((Math.min(a[k],b[k])-margin)/span);
    const high=k=>Math.floor((Math.max(a[k],b[k])+margin)/span);
    for(let j=low(1);j<=high(1);j++)for(let k=low(0);k<=high(0);k++){
      const key=j*256+k;
      if(!bins.has(key))bins.set(key,[]);
      bins.get(key).push(a,b);
    }
  }
  const loads=new Float32Array(128*128);
  for(let i=0;i<loads.length;i++){
    const x=(i%128)*Math.PI/64,z=(i>>7)*Math.PI/64;
    loads[i]=1/(radius*radius*(.65+.21*Math.sin(12*x+8*z)+.14*Math.sin(21*z-24*x)));
  }
  // The concrete foot of a lift tower is a tapered twelve-sided tube
  // about 63 cm in radius at the snow line. Keep its falloff narrower
  // than a long wall so isolated posts do not acquire a broad halo.
  const feet=lifts.flatMap(lift=>lift.points.map(([x,z],i,points)=>{
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const yaw=Math.atan2(b[0]-a[0],b[1]-a[1]);
    return Array.from({length:12},(_,j)=>{
      const angle=yaw+j*Math.PI/6;
      return [x+.63*Math.sin(angle),z+.63*Math.cos(angle)];
    });
  }));
  // On a short move most of the 100 m square is identical. Retain
  // the world-aligned samples and draw only newly exposed strips.
  let keepX0=0,keepX1=0,keepZ0=0,keepZ1=0;
  function edge([x,z],[u,v],radius,bank=false){
    const dx=u-x,dz=v-z,len2=dx*dx+dz*dz;
    if(len2<1e-6)return;
    const left=center.x-span/2+step/2,top=center.y-span/2+step/2;
    const u0=center.x*8-size/2,v0=center.y*8-size/2;
    const x0=Math.max(0,Math.ceil((Math.min(x,u)-radius-left)/step));
    const x1=Math.min(size-1,Math.floor((Math.max(x,u)+radius-left)/step));
    if(x0>x1)return;
    const z0=Math.max(0,Math.ceil((Math.min(z,v)-radius-top)/step));
    const z1=Math.min(size-1,Math.floor((Math.max(z,v)+radius-top)/step));
    if(z0>z1)return;
    if(!nearWalls.value){if(!keepX1)pixels.fill(0);nearWalls.value=true}
    if(x0>=keepX0&&x1<keepX1&&z0>=keepZ0&&z1<keepZ1)return;
    for(let j=z0;j<=z1;j++){
      const same=j>=keepZ0&&j<keepZ1;
      for(let i=x0;i<=x1;i++){
        if(same&&i>=keepX0&&i<keepX1){i=keepX1-1;continue}

        const a=left+i*step-x,b=top+j*step-z;
        const t=Math.min(1,Math.max(0,(a*dx+b*dz)/len2));
        const d2=(a-t*dx)**2+(b-t*dz)**2;
        if(d2>=radius*radius)continue;
        // Nearest wall wins, avoiding stacked dark stripes in corners.
        const k=i+j*size;
        // A broken skirt of churned snow reaches past the physical lip.
        // Use world coordinates so refreshing the cache cannot move it.
        if(bank){
          const scale=loads[((u0+i)&127)+128*((v0+j)&127)];
          const shade=Math.max(0,1-d2*scale);
          pixels[k]=Math.max(pixels[k],Math.round(255*shade*shade));
          continue;
        }
        pixels[k]=Math.max(pixels[k],Math.round(255*(1-d2/(radius*radius))**2));
      }
    }
  }
  function update(x,z){
    // Snap to whole texels.
    const cx=8*Math.round(x/8),cz=8*Math.round(z/8);
    if(cx===center.x&&cz===center.y)return;
    const dx=(cx-center.x)*8,dz=(cz-center.y)*8;
    keepX0=keepX1=keepZ0=keepZ1=0;
    if(nearWalls.value&&Math.abs(dx)<size&&Math.abs(dz)<size){
      keepX0=Math.max(0,-dx);keepX1=size-Math.max(0,dx);
      keepZ0=Math.max(0,-dz);keepZ1=size-Math.max(0,dz);
      // Copy towards the motion, so the source rows are never clobbered.
      for(let k=keepZ0;k<keepZ1;k++){
        const j=dz<0?keepZ1-1-(k-keepZ0):k,to=j*size,from=to+dz*size+dx;
        pixels.copyWithin(to+keepX0,from+keepX0,from+keepX1);
        if(dx>0)pixels.fill(0,to+keepX1,to+size);
        if(dx<0)pixels.fill(0,to,to+keepX0);
      }
      if(dz>0)pixels.fill(0,keepZ1*size);
      if(dz<0)pixels.fill(0,0,keepZ0*size);
    }
    center.set(cx,cz);nearWalls.value=false;
    const edges=bins.get(Math.floor(cz/span)*256+Math.floor(cx/span));
    if(edges)for(let i=0;i<edges.length;i+=2)edge(edges[i],edges[i+1],radius,true);
    for(const foot of feet){
      if(Math.abs(cx-foot[0][0])>span/2+2||Math.abs(cz-foot[0][1])>span/2+2)continue;
      for(let i=0;i<foot.length;i++)edge(foot[i],foot[(i+1)%foot.length],.48);
    }
    if(nearWalls.value)texture.needsUpdate=true;
  }
  return {uniforms,update};
}
