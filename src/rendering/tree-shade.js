import {rootRadius,crownScale} from '../world/spruce.js';
import * as T from 'three';
import {horizon,sun} from './sun.js';

export function distantHorizon(land,dir=sun){
  // Start distant trees at the same horizontal distance as the local
  // shader fade, independent of azimuth (44 dominant metres at sunset).
  const delay=forestDelay(dir);
  return horizon(land,delay,dir);
}

// The near field uses actual tree positions. The second horizon retains
// relief, roofs and long shadows from outside the local ray segment.
export const forestDelay=dir=>44*Math.sqrt(1.25)*Math.max(Math.abs(dir.x),Math.abs(dir.z))/Math.hypot(dir.x,dir.z);
export function forestLight(land,dir=sun){
  const data=new Float32Array(500*500*4);
  land.trees.forEach((t,i)=>{if(t)data.set([t.x,t.y,t.z,t.h],4*i)});
  const stems=new T.DataTexture(data,500,500,T.RGBAFormat,T.FloatType);
  stems.needsUpdate=true;
  const distant=new T.DataTexture(distantHorizon(land,dir),3000,3000,T.RedFormat);
  distant.magFilter=distant.minFilter=T.LinearFilter;distant.needsUpdate=true;
  return {stems:{value:stems},distant:{value:distant},firProfile:{value:null}};
}

export const treeShadeGLSL=`
uniform highp sampler2D stems;
uniform sampler2D distant,firProfile;
vec2 firShade(vec3 point,float range){
  vec2 axis=-normalize(sun.xz),crossAxis=vec2(-axis.y,axis.x);
  float cover=0.,contact=0.;
  // Follow the dominant horizontal axis so the ray can come from
  // any quadrant, including due north or south.
  bool alongZ=abs(axis.y)>abs(axis.x);
  vec2 p=alongZ?point.zx:point.xz;
  vec2 ray=alongZ?axis.yx:axis;
  int stepDir=ray.x>0.?1:-1;
  int col=int(floor((p.x+4.*float(stepDir))/12.));
  for(int i=0;i<7;i++){
    int x=col-i*stepDir;
    float distanceX=p.x-(float(x)*12.+6.);
    int row=int(floor((p.y-distanceX*ray.y/ray.x)/12.));
    for(int j=-1;j<=1;j++){
      int z=row+j;
      if(x<0||x>=500||z<0||z>=500)continue;
      vec4 t=texelFetch(stems,alongZ?ivec2(z,x):ivec2(x,z),0);
      if(t.w<1.)continue;
      vec2 delta=point.xz-t.xz;
      float travel=dot(delta,axis),side=dot(delta,crossAxis);
      float radius=${rootRadius}*t.w;
      // Compact ambient shade beside the root flare. Keep it fixed
      // in world space, with a soft, asymmetric edge on the snow.
      if(dot(delta,delta)<1.44){
        float d=length(delta);
        float root=radius;
        float core=1.-smoothstep(root*.8,root+.17,d);
        vec2 offset=delta+vec2(.06,-.025);
        float rim=length(vec2(offset.x+.25*offset.y,1.24*offset.y));
        contact=max(contact,max(core,.26*(1.-smoothstep(root,root+.50,rim))));
      }
      // Match the wider canopy, leaving trunk clearance and root tint alone.
      float crownWidth=${.47*crownScale}*t.w;
      if(travel<0.||travel>65.||abs(side)>.5*crownWidth)continue;
      float h=point.y-t.y+travel*sun.y/length(sun.xz);
      if(h< -1.||h>t.w)continue;
      float blur=.035+.009*travel+.0015*range;
      float trunk=mix(radius,.0118*t.w,smoothstep(0.,.055,h/t.w));
      trunk*=1.-.83*clamp((h/t.w-.073)/.882,0.,1.);
      float stem=(1.-smoothstep(trunk-blur,trunk+blur,abs(side)))*min(1.,trunk/blur);
      vec2 uv=vec2(.5+side/crownWidth,(.1+h/t.w)/1.1);
      float mip=clamp(log2(700.*blur/t.w),.5,5.5);
      float bough=textureLod(firProfile,uv,mip).a*smoothstep(.065,.18,h/t.w);
      float shape=max(stem,.92*bough);
      cover=max(cover,shape*(1.-smoothstep(49.,65.,travel))*smoothstep(0.,radius,travel));
    }
  }
  return vec2(cover,contact);
}
`;

// Bake soft shade around the rendered stems into the spare alpha
// channel of the 2 m terrain field. Removed trees leave no dark cell.
export function crownShade(data,trees){
  for(const t of trees){
    if(!t)continue;
    const r=2.4+.27*t.h;
    for(let j=Math.max(0,Math.floor((t.z-r)/2));j<3000&&2*j<=t.z+r;j++){
      for(let i=Math.max(0,Math.floor((t.x-r)/2));i<3000&&2*i<=t.x+r;i++){
        const d=((2*i+1-t.x)**2+(2*j+1-t.z)**2)/(r*r);
        if(d>=1)continue;
        const k=4*(j*3000+i)+3;
        data[k]=Math.max(data[k],Math.min(255,t.h*21)*(1-d)**2);
      }
    }
  }
}
