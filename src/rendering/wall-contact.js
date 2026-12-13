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
  const rings=roofs.flatMap(roof=>roof.rings);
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
  function edge([x,z],[u,v],radius){
    const dx=u-x,dz=v-z,len2=dx*dx+dz*dz;
    if(len2<1e-6)return;
    const left=center.x-span/2+step/2,top=center.y-span/2+step/2;
    const x0=Math.max(0,Math.ceil((Math.min(x,u)-radius-left)/step));
    const x1=Math.min(size-1,Math.floor((Math.max(x,u)+radius-left)/step));
    if(x0>x1)return;
    const z0=Math.max(0,Math.ceil((Math.min(z,v)-radius-top)/step));
    const z1=Math.min(size-1,Math.floor((Math.max(z,v)+radius-top)/step));
    if(z0>z1)return;
    if(!nearWalls.value){pixels.fill(0);nearWalls.value=true}
    for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
      const a=left+i*step-x,b=top+j*step-z;
      const t=Math.min(1,Math.max(0,(a*dx+b*dz)/len2));
      const d2=(a-t*dx)**2+(b-t*dz)**2;
      if(d2>=radius*radius)continue;
      // Nearest wall wins, avoiding stacked dark stripes in corners.
      const k=i+j*size;
      pixels[k]=Math.max(pixels[k],Math.round(255*(1-d2/(radius*radius))**2));
    }
  }
  function update(x,z){
    // Snap to whole texels.
    const cx=8*Math.round(x/8),cz=8*Math.round(z/8);
    if(cx===center.x&&cz===center.y)return;
    center.set(cx,cz);nearWalls.value=false;
    for(const ring of rings)for(let i=0;i<ring.length;i++)edge(ring[i],ring[(i+1)%ring.length],.72);
    for(const foot of feet){
      if(Math.abs(cx-foot[0][0])>span/2+2||Math.abs(cz-foot[0][1])>span/2+2)continue;
      for(let i=0;i<foot.length;i++)edge(foot[i],foot[(i+1)%foot.length],.48);
    }
    if(nearWalls.value)texture.needsUpdate=true;
  }
  return {uniforms,update};
}
