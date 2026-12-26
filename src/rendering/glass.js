import * as T from 'three';
import {staticTexture} from './static-texture.js';

// A narrow cylindrical strip per lift station. Store surface slopes and
// spruce coverage rather than a midday image, so the same strip can be lit
// throughout the day. A depth buffer keeps trees behind the ridge invisible.
export function glassField(land,sites){
  const w=2048,h=304,rows=Math.max(1,sites.size);
  const stations=[];
  for(const site of sites.values()){
    site.glassRow=stations.length;
    stations.push({x:site.x,y:site.y,z:site.z});
  }
  const tex=staticTexture(w,h*rows,T.RGBAFormat,()=>glassPixels(land,stations,w,h,rows));
  tex.wrapS=T.RepeatWrapping;
  tex.magFilter=tex.minFilter=T.LinearFilter;
  tex.needsUpdate=true;
  return {tex,rows};
}

function glassPixels(land,stations,w,h,rows){
  const pixels=new Uint8Array(w*h*rows*4),depth=new Float32Array(w*h);
  const tau=2*Math.PI;
  for(const [row,site] of stations.entries()){
    const {x,z}=site,y=site.y+4.5;
    const start=row*w*h;
    depth.fill(Infinity);
    for(let u=0;u<w;u++){
      const a=tau*((u+.5)/w-.5),dx=Math.cos(a),dz=Math.sin(a);
      let top=0;
      for(let d=13;d<2800&&top<h;d=d*1.078+2.4){
        const xx=x+dx*d,zz=z+dz*d;
        const height=land.height(xx,zz);
        const end=Math.min(h,h*(.43+(height-y)/d));
        if(top>=end)continue;
        const s=4+.013*d;
        const nx=T.MathUtils.clamp((height-land.height(xx+s,zz))/s,-1,1);
        const nz=T.MathUtils.clamp((height-land.height(xx,zz+s))/s,-1,1);
        for(;top<end;top++){
          const i=top*w+u,k=(start+i)*4;
          pixels[k]=127+127*nx;pixels[k+1]=127+127*nz;
          pixels[k+2]=255-Math.min(90,d*.085);pixels[k+3]=255;
          depth[i]=d;
        }
      }
      // Store fractional skyline coverage separately from snow colour.
      if(top>0&&top<h){
        const i=(top-1)*w+u,d=depth[i];
        const line=h*(.43+(land.height(x+dx*d,z+dz*d)-y)/d);
        pixels[(start+i)*4+3]=255*T.MathUtils.clamp(line+1-top,0,1);
      }
    }
    for(const t of land.scatter){
      if(!t||land.trees[Math.floor(t.x/12)+500*Math.floor(t.z/12)]!==t)continue;
      const dx=t.x-x,dz=t.z-z,d2=dx*dx+dz*dz;
      if(d2<19*19||d2>950*950)continue;
      const d=Math.sqrt(d2),centre=(.5+Math.atan2(dz,dx)/tau)*w;
      const base=h*(.43+(t.y-y)/d),size=h*t.h/d;
      for(let v=Math.max(0,Math.ceil(base));v<Math.min(h,base+size);v++){
        const f=(v-base)/size;
        const lip=(f*8+.013*t.z)%1;
        const width=.55+(1-f)*size*.245*(.53+.68*lip);
        for(let u=Math.ceil(centre-width);u<=centre+width;u++){
          const i=v*w+(u+w)%w;
          if(d>=depth[i])continue;
          const k=(start+i)*4;
          pixels[k]=127;pixels[k+1]=127;
          pixels[k+2]=25+96*lip*lip+26*f;
          pixels[k+3]=255;
          depth[i]=d;
        }
      }
    }
  }
  return pixels;
}

export const reflectedAlps=`
uniform highp sampler2D alpineStrip;
uniform float stripCount;
vec3 alpineGlass(vec3 ray,float strip,vec3 sun,float noon,float blur){
  float horizontal=max(.001,length(ray.xz));
  float v=clamp(.43+ray.y/horizontal,.005+blur,.995-blur);
  vec2 uv=vec2(.5+atan(ray.z,ray.x)*.15915494,(strip+v)/stripCount);
  vec4 ridge=textureLod(alpineStrip,uv,0.);
  // Average the reflected terrain before lighting it. Keep all taps
  // inside this station's row, even when looking straight up or down.
  if(blur>0.){
    vec2 stepUV=vec2(blur*.18,blur/stripCount);
    ridge=(ridge*2.+textureLod(alpineStrip,uv+stepUV,0.)+textureLod(alpineStrip,uv-stepUV,0.)
      +textureLod(alpineStrip,uv+vec2(stepUV.x,-stepUV.y),0.)
      +textureLod(alpineStrip,uv+vec2(-stepUV.x,stepUV.y),0.))/6.;
  }
  float ambient=smoothstep(-.1,.16,sun.y);
  float daylight=smoothstep(.0,.16,sun.y);
  vec3 sky=mix(vec3(.81,.39,.23),vec3(.57,.75,.96),noon);
  sky=mix(sky,vec3(.04,.17,.42),smoothstep(.02,.55,ray.y))*ambient;
  vec3 slope=normalize(vec3(ridge.r*2.-1.,1.,ridge.g*2.-1.));
  float lit=smoothstep(-.12,.55,dot(slope,sun))*daylight;
  vec3 snow=mix(vec3(.17,.26,.41),mix(vec3(1.,.66,.42),vec3(.97,.97,1.),noon),lit);
  vec3 ground=snow*ridge.b*(.16+.84*ambient);
  vec3 scene=mix(sky,ground,ridge.a);
  float sunspot=pow(clamp(dot(ray,sun),0.,1.),480.)*daylight;
  return scene+sunspot*vec3(2.,1.45,.87)*(1.-ridge.a);
}
vec3 alpineGlass(vec3 ray,float strip,vec3 sun,float noon){
  return alpineGlass(ray,strip,sun,noon,0.);
}
`;

// The same animated capsules that shade the snow are already bound to
// the building shaders. Add the clothing type once per sport change.
// This avoids a second camera, scene pass or texture per window.
export function glassRider(rig){
  const fabric=new Float32Array(rig.uniforms.bones.value.length/2);
  const jacket=new T.Color(),visor=new T.Vector3();
  let helmet,coat;
  function select(){
    fabric.fill(0);
    helmet=coat=undefined;
    for(const [i,{node}] of rig.parts.entries()){
      if(node.name==='helmet'){
        helmet=node;
        fabric[i]=2;
      }else if(node.name==='shell'){
        fabric[i]=1;
      }else if(node.name==='upper'||node.name==='forearm'){
        fabric[i]=3;
        if(node.name==='upper')coat=node.material.color;
      }
    }
  }
  function update(){
    if(coat)jacket.copy(coat);
    if(helmet)visor.set(0,0,-1).transformDirection(helmet.matrixWorld);
  }
  return {select,update,uniforms:{
    riderFabric:{value:fabric},riderCoat:{value:jacket},riderVisor:{value:visor}
  }};
}

export function riderGlass(shader,sky){
  if(!sky.glassRider)return 'vec3 riderGlass(vec3 scene,vec3 p,vec3 ray){return scene;}\n';
  Object.assign(shader.uniforms,sky.glassRider.uniforms);
  return `
uniform float riderFabric[bones.length()/2];
uniform vec3 riderCoat,riderVisor;
vec3 riderGlass(vec3 scene,vec3 p,vec3 ray){
  // Reject distant panes and rays missing the athlete before tracing
  // individual limbs. Keep the ray in metres relative to the boots.
  vec3 origin=p-caster;
  vec3 centre=vec3(0.,.95,0.)-origin;
  float along=dot(centre,ray);
  vec3 gap=centre-ray*along;
  if(along<=0. || along>=10. || dot(gap,gap)>2.25)return scene;
  float closest=12.,kind=0.,coverage=0.;
  float blur=.008+.002*along;
  vec3 outward=vec3(0.);
  for(int i=0;i<bones.length();i+=2){
    float r=bones[i].w;
    if(r<=0. || r>.45)continue;
    float part=riderFabric[i/2];
    // Fill the shoulder seams and allow for the helmet's thinner shell.
    if(part==3.)r*=1.13;
    if(part==2.)r*=.90;
    vec3 a=bones[i].xyz-origin;
    vec3 axis=bones[i+1].xyz-bones[i].xyz;
    // Most pane pixels miss the boots, poles and lower limbs. Cull
    // each capsule against its enclosing sphere before the division.
    vec3 mid=a+.5*axis;
    vec3 miss=mid-ray*dot(ray,mid);
    if(dot(miss,miss)>.5*dot(axis,axis)+2.*(r+blur)*(r+blur))continue;
    vec3 side=axis-ray*dot(axis,ray);
    float t=clamp(-dot(a,side)/max(.000001,dot(side,side)),0.,1.);
    vec3 point=a+t*axis;
    float z=dot(point,ray);
    vec3 delta=z*ray-point;
    float d2=dot(delta,delta);
    if(z<=0. || d2>=(r+blur)*(r+blur))continue;
    float front=sqrt(max(0.,r*r-d2));
    if(z-front>=closest)continue;
    closest=z-front;
    outward=(delta-front*ray)/r;
    kind=part;
    coverage=max(coverage,1.-smoothstep(r-blur,r+blur,sqrt(d2)));
  }
  if(coverage<=0.)return scene;
  vec3 color=(kind==1. || kind==3.)?riderCoat:vec3(.019,.026,.043);
  float light=.42+.12*outward.y+.35*max(0.,dot(outward,sun));
  if(kind==1.){
    float zip=abs(dot(outward.xz,vec2(-riderVisor.z,riderVisor.x)));
    if(dot(outward,riderVisor)>.4)light*=.42+.58*smoothstep(.0,.075,zip);
  }else if(kind==2.){
    float face=dot(riderVisor,outward);
    float lens=smoothstep(.45,.63,face)*(1.-smoothstep(.16,.33,abs(outward.y+.12)));
    vec3 amber=mix(vec3(1.,.54,.075),vec3(.33,.085,.01),smoothstep(-.31,.08,outward.y));
    color=mix(color,amber,lens);
  }
  light*=.24+.76*smoothstep(-.06,.11,sun.y);
  return mix(scene,color*light,coverage*.91*(1.-smoothstep(5.,10.,along)));
}
`;
}
