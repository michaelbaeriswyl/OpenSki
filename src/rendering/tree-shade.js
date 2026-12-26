import {rootRadius,crownScale} from '../world/spruce.js';
import * as T from 'three';
import {surveyWindow} from './survey-window.js';
import {horizon,sun} from './sun.js';

export function distantHorizon(land,dir=sun,output){
  // Start distant trees at the same horizontal distance as the local
  // shader fade, independent of azimuth (44 dominant metres at sunset).
  const delay=forestDelay(dir);
  return horizon(land,delay,dir,output);
}

// The near field uses actual tree positions. The second horizon retains
// relief, roofs and long shadows from outside the local ray segment.
export const forestDelay=dir=>44*Math.sqrt(1.25)*Math.max(Math.abs(dir.x),Math.abs(dir.z))/Math.hypot(dir.x,dir.z);
// A negative height marks an empty tile beyond the reach of local tree
// shadows. Rebuild only with the two horizon fields when the sun moves.
function markOpen(data,trees,dir){
  const scale=-10/Math.hypot(dir.x,dir.z),dx=scale*dir.x,dz=scale*dir.z;
  data.fill(-1);
  for(const t of trees){
    if(!t)continue;
    // Any point in the 65 m ray strip lies within 5 m along the ray
    // and half a crown across it from at least one of these centres.
    const reach=Math.max(1,Math.ceil(Math.hypot(5.1,.235*crownScale*1.25*t.h+.1)/12));
    for(let k=0;k<=7;k++){
      const x=Math.floor((t.x+dx*k)/12),z=Math.floor((t.z+dz*k)/12);
      const lo=Math.max(0,x-reach),hi=Math.min(499,x+reach);
      for(let row=Math.max(0,z-reach);row<=Math.min(499,z+reach);row++){
        for(let i=500*row+lo,end=500*row+hi;i<=end;i++)data[i]=0;
      }
    }
  }
}

// Only the 275 m branch footprint and its neighbouring cells need the
// original stem positions. The alternative ray march can reach another
// seven 12 m cells, plus two adjacent rows. Keep those inside as well.
function stemField(trees,dir,size){
  const open=new Int8Array(500*500);
  const data=new Float32Array(size*size*4);
  const value=new T.DataTexture(data,size,size,T.RGBAFormat,T.FloatType);
  const area=surveyWindow(500,size,(left,top)=>{
    let k=0;
    for(let j=0;j<size;j++){
      const row=(top+j)*500+left;
      for(let i=row;i<row+size;i++){
        const t=trees[i];
        data[k++]=t?t.x:0;
        data[k++]=t?t.y:0;
        data[k++]=t?t.z:0;
        data[k++]=t?t.h:open[i];
      }
    }
    value.needsUpdate=true;
  });
  function relight(direction){
    markOpen(open,trees,direction);
    area.invalidate();
  }
  relight(dir);
  function update(x,z,reach){
    area.update(x/12,z/12,reach/12+10);
  }
  if(size===500)update(0,0,0);
  return {value,origin:area.origin,update,relight};
}
export function forestLight(land,dir=sun,field,local=false){
  const stems=stemField(land.trees,dir,local?104:500);
  const distant=new T.DataTexture(field??distantHorizon(land,dir),3000,3000,T.RedFormat);
  distant.magFilter=distant.minFilter=T.LinearFilter;distant.needsUpdate=true;
  return {firSpread:{value:land.crownWidth??1},stems,stemOrigin:{value:stems.origin},distant:{value:distant},firProfile:{value:null}};
}

export const treeShadeGLSL=`

uniform highp sampler2DShadow firMap;
uniform sampler2D firHorizon;
uniform vec2 firOrigin;
float branchClearance(vec2 xz){
  vec2 pixel=(xz/6000.)*3000.;
  return textureLod(firHorizon,(pixel-firOrigin)/vec2(textureSize(firHorizon,0)),0.).r;
}
uniform mat4 firMatrix;
uniform float firReach;
uniform bool firReady;
float firMask(vec3 p){
  if(!firReady)return 0.;
  vec3 uv=(firMatrix*vec4(p,1.)).xyz*.5+.5;
  uv.z-=.000025;
  float r=firReach>100.?.26/2048.:.45/2048.;
  vec2 a=vec2(r,r*.5),b=vec2(-a.y,a.x);
  return 1.-.25*(texture(firMap,uv+vec3(a,0.))+texture(firMap,uv-vec3(a,0.))+
    texture(firMap,uv+vec3(b,0.))+texture(firMap,uv-vec3(b,0.)));
}
uniform highp sampler2D stems;
uniform vec2 stemOrigin;
vec4 stemAt(ivec2 cell){
  return texelFetch(stems,cell-ivec2(stemOrigin),0);
}
uniform float firSpread;
uniform sampler2D distant,firProfile;
float rootContact(vec2 delta,float radius){
  // Compact ambient shade beside the root flare. Keep it fixed
  // in world space, with a soft, asymmetric edge on the snow.
  if(dot(delta,delta)<1.44){
    float d=length(delta);
    float root=radius;
    float core=1.-smoothstep(root*.8,root+.17,d);
    vec2 offset=delta+vec2(.06,-.025);
    float rim=length(vec2(offset.x+.25*offset.y,1.24*offset.y));
    return max(core,.26*(1.-smoothstep(root,root+.50,rim)));
  }
  return 0.;
}
vec2 firShade(vec3 point,float range,bool rootsOnly){
  ivec2 tile=ivec2(floor(point.xz/12.));
  if(all(greaterThanEqual(tile,ivec2(0)))&&all(lessThan(tile,ivec2(500)))){
    vec4 cell=stemAt(tile);
    if(cell.w<0.)return vec2(0.);
    // Both survey and infill keep stems at least 2 m inside their
    // 12 m cell. Contact ends at 1.2 m, so it cannot cross a border.
    if(rootsOnly)return vec2(0.,cell.w<1.?0.:rootContact(point.xz-cell.xz,${rootRadius}*cell.w));
  }else if(rootsOnly)return vec2(0.);
  vec2 axis=-normalize(sun.xz),crossAxis=vec2(-axis.y,axis.x);
  float fall=sun.y/length(sun.xz);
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
      vec4 t=stemAt(alongZ?ivec2(z,x):ivec2(x,z));
      if(t.w<1.)continue;
      vec2 delta=point.xz-t.xz;
      float travel=dot(delta,axis),side=dot(delta,crossAxis);
      // Reject cells outside the projected crown before evaluating
      // height, the branch profile or the near-ground root falloff.
      float crownWidth=${.47*crownScale}*t.w*firSpread;
      if(abs(side)>max(1.2,.5*crownWidth))continue;
      float radius=${rootRadius}*t.w;
      contact=max(contact,rootContact(delta,radius));
      // Match the wider canopy, leaving trunk clearance and root tint alone.
      if(travel<0.||travel>65.||abs(side)>.5*crownWidth)continue;
      float h=point.y-t.y+travel*fall;
      if(h< -1.||h>t.w)continue;
      float blur=.026+.0049*travel+.0012*range;
      float trunk=mix(radius,.0118*t.w,smoothstep(0.,.055,h/t.w));
      trunk*=1.-.83*clamp((h/t.w-.073)/.882,0.,1.);
      float stem=(1.-smoothstep(trunk-blur,trunk+blur,abs(side)))*min(1.,trunk/blur);
      vec2 uv=vec2(.5+side/crownWidth,(.1+h/t.w)/1.1);
      float mip=clamp(log2(700.*blur/t.w),.5,5.5);
      float bough=textureLod(firProfile,uv,mip).a*smoothstep(.065,.18,h/t.w);
      float shape=max(stem,smoothstep(.14,.87,bough));
      cover=max(cover,shape*(1.-smoothstep(49.,65.,travel))*smoothstep(0.,radius,travel));
    }
  }
  return vec2(cover,contact);
}
vec2 firShade(vec3 point,float range){return firShade(point,range,false);}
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
