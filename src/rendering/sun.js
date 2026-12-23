import * as T from 'three';
import {clamp} from '../world/terrain.js';
import {daylight} from './daylight.js';

export const sun=daylight().direction;
export const sunGLSL='normalize(vec3('+sun.toArray().map(n=>n.toFixed(4)).join(',')+'))';

// Heights in decimetres. Store clearance above ground, capped at 63.75 m.
// Keep water separate. Otherwise filtering shoreline pixels creates a
// band of artificial shadow between snow and water.
export function horizon(land,delay=0,dir=sun,output){
  const n=3000,mask=output??new Uint8Array(n*n);
  if(mask.length!==n*n)throw new RangeError('Invalid horizon buffer');
  if(dir.y<=0&&Number.isFinite(dir.y))return mask.fill(255);
  // Sweep across the map on whichever horizontal axis advances faster.
  // Ratios are metres of shadow travel or fall per dominant-axis metre.
  const scale=Math.max(Math.abs(dir.x),Math.abs(dir.z));
  if(!(scale>0&&Number.isFinite(scale)&&Number.isFinite(dir.y)))
    throw new RangeError('Expected a sun direction above the horizon with a horizontal component');
  const dx=-dir.x/scale,dz=-dir.z/scale,fall=dir.y/scale;
  const {dem,trees}=land;
  if(output)mask.fill(0);
  const stamp=(i,h)=>{mask[i]=Math.max(mask[i],clamp(Math.round(4*h),0,255))};
  for(const t of trees){
    if(!t)continue;
    const tx=t.x+delay*dx,tz=t.z+delay*dz;
    const a=Math.floor(tx/2),b=Math.floor(tz/2);
    for(let z=b-1;z<=b+1;z++)for(let x=a-1;x<=a+1;x++){
      if(x<0||x>=n||z<0||z>=n)continue;
      const d=Math.hypot(2*x+1-tx,2*z+1-tz);
      const crown=t.h*Math.max(0,1-d/(1+t.h*.16*(land.crownWidth??1)));
      if(crown>0)stamp(z*n+x,crown+(delay?t.y-delay*fall-.1*dem[z*n+x]:0));
    }
  }
  for(const {faces} of land.roofs)for(const [[x,z,h],[u,v,k],[a,b,y]] of faces){
    const div=(u-x)*(b-z)-(v-z)*(a-x);
    if(!div)continue;
    for(let j=Math.max(0,Math.floor(Math.min(z,v,b)/2));j<n&&2*j<Math.max(z,v,b);j++){
      for(let i=Math.max(0,Math.floor(Math.min(x,u,a)/2));i<n&&2*i<Math.max(x,u,a);i++){
        const dx=i*2+1-x,dz=j*2+1-z;
        const t=(dx*(b-z)-dz*(a-x))/div,r=(dz*(u-x)-dx*(v-z))/div;
        if(t>=0&&r>=0&&t+r<=1)stamp(j*n+i,h+t*(k-h)+r*(y-h)-.1*dem[j*n+i]);
      }
    }
  }
  const ridge=new Float32Array(n);
  const alongZ=Math.abs(dz)>Math.abs(dx);
  const forwards=(alongZ?dz:dx)>0,drift=alongZ?dx:dz;
  const stride=alongZ?1:n;
  let offset=0;
  for(let step=0;step<n;step++){
    const major=forwards?step:n-1-step;
    const next=Math.sign(drift)*Math.round(step*Math.abs(drift)),shift=next-offset;
    offset=next;
    // Read the previous scanline before overwriting it. Reverse the
    // inner loop when the incoming ray lies at a smaller index.
    const delta=shift<0?1:-1;
    let minor=delta>0?0:n-1,i=major*(alongZ?n:1)+minor*stride;
    const advance=delta*stride;
    for(let k=0;k<n;k++,minor+=delta,i+=advance){
      const y=dem[i]*.1,src=minor-shift;
      const incoming=src<0||src>=n?0:ridge[src]-2*fall;
      const local=y+mask[i]*.25;
      ridge[minor]=incoming>local?incoming:local;
      // Most snow faces the sun. Skip rounding for unshaded samples.
      const height=(incoming-y)*4;
      mask[i]=height<=0?0:height>=255?255:Math.round(height);
    }
  }
  return mask;
}

export function exposure(mask,x,z,above=0){
  const u=clamp((x-1)/2,0,2998.999),v=clamp((z-1)/2,0,2998.999);
  const i=Math.floor(u)+3000*Math.floor(v),a=u%1,b=v%1;
  const h=((1-a)*mask[i]+a*mask[i+1])*(1-b)+((1-a)*mask[i+3000]+a*mask[i+3001])*b;
  const f=clamp((h*.25-above)/2.5,0,1);
  return 1-f*f*(3-2*f);
}

// Capsule endpoints on the live skeleton. No offscreen render pass or
// terrain decal. Each snow fragment projects itself into the solar plane.
const endpoints=36; // 18 capsules including the wing, pilot and both boots
// The second endpoint has one spare channel. Positive values are strip
// half-widths, negative values are round contact radii, all in metres.
function contactSize(node,radius){
  if(node.name==='board')return .05; // three strips across the deck
  if(node.name==='ski-boot'&&radius<.065)return .06;
  if(node.name==='ski-boot'||node.name==='binding')return -.08;
  if(node.name==='shoe')return -.066;
  return radius<.02?-radius:0; // pole tip
}
export function shadowRig(){
  const flight={value:false};
  const parts=[],bones=Array.from({length:endpoints},()=>new T.Vector4());
  const center=new T.Vector3();
  function bind(node,a,b,radius){
    if(parts.length>=bones.length/2)throw Error('Shadow rig capacity exceeded');
    const part={node,a:new T.Vector3(...a),b:new T.Vector3(...b),radius,contact:contactSize(node,radius)};
    parts.push(part);return part;
  }
  const point=new T.Vector3();
  function update(mount){
    mount.updateMatrixWorld();
    center.copy(mount.position);
    let i=0;
    for(const part of parts){
      for(const local of [part.a,part.b]){
        point.copy(local).applyMatrix4(part.node.matrixWorld).sub(center);
        bones[i++].set(point.x,point.y,point.z,mount.scale.x*(local===part.a?part.radius:part.contact));
      }
    }
  }
  function select(active,airborne){
    parts.splice(0,parts.length,...active);
    flight.value=airborne;
    for(const p of bones)p.set(0,0,0,0);
  }
  return {bind,parts,select,update,uniforms:{flight,caster:{value:center},bones:{value:bones}}};
}

export const shadowGLSL=`
uniform bool flight;
uniform vec3 caster;
uniform vec4 bones[${endpoints}];
// Cosine-weighted sky blocked by a long strip. The angles to its two
// edges spread apart at contact and converge as the base lifts away.
float riderContact=0.;
float stripShade(vec3 d,vec3 up,float width){
  float h=dot(d,up);
  float side=length(d-h*up);
  vec2 edge=side+vec2(width,-width);
  vec2 sine=edge*inversesqrt(edge*edge+max(h*h,.012*.012));
  return .5*(sine.x-sine.y);
}
vec2 shadow(vec3 p,vec3 up){
  vec3 rel=p-caster;
  float depth=-dot(rel,sun);
  vec3 q=rel+sun*depth;
  if(depth < -2. || depth > (flight?640.:38.) || dot(q,q)>(flight?132.:6.))return vec2(0.);
  float direct=0.,strips=0.,roundShade=0.;
  float blur=.012+max(depth,0.)*.009;
  for(int i=0;i<${endpoints};i+=2){
    vec3 a=bones[i].xyz,b=bones[i+1].xyz-a;
    float r=bones[i].w;
    if(r<=0.)continue;
    vec3 w=rel-a;
    float size=bones[i+1].w;
    if(size!=0.){
      vec3 d=w-b*clamp(dot(w,b)/max(dot(b,b),.00001),0.,1.);
      float dist2=dot(d,d);
      if(abs(size)>.04&&dist2<.42){
        float falloff=max(0.,1.-dist2*(size>0.?7.:2.65));
        riderContact+=falloff*falloff*(size>0.?.068:.129);
      }
      if(dist2<.32*.32){
        float weight=1.-smoothstep(0.,.32,sqrt(dist2));
        if(size>0.)strips+=weight*stripShade(d,up,size);
        else roundShade=max(roundShade,weight*size*size/max(dist2,size*size));
      }
    }
    vec3 ab=b-sun*dot(b,sun);
    float u=clamp(dot(w,ab)/max(dot(ab,ab),.00001),0.,1.);
    vec3 gap=w-b*u;
    float t=-dot(gap,sun);
    float d=length(gap+sun*t);
    float penumbra=min(1.,r/blur)*(.96-.24*smoothstep(1.,9.,depth));
    direct=max(direct,penumbra*(1.-smoothstep(r-blur,r+blur,d))*smoothstep(-r,r,t));
  }
  float fade=flight?smoothstep(380.,640.,depth):smoothstep(28.,38.,depth);
  // The boot and base block much of the same sky.
  return vec2(direct*(1.-fade),clamp(max(strips,roundShade),0.,1.));
}
// Props read only direct light.
vec2 shadow(vec3 p){
  return shadow(p,vec3(0.,1.,0.));
}
`;

// Reuse the moving torso, helmet and limbs that already shade the snow.
// Test the ray toward the sun, biasing away from the receiving surface
// to avoid drawing the inflated proxy back onto its own sleeve.
export const bodyShadowGLSL=`
uniform vec3 caster;
uniform vec4 bones[${endpoints}];
float bodyShadow(vec3 point,vec3 lightDir){
  vec3 localPoint=point-caster;
  float occlusion=0.;
  for(int i=0;i<${endpoints};i+=2){
    float r=bones[i].w;
    if(r<.065||r>.3)continue;
    vec3 ray=bones[i].xyz-localPoint;
    vec3 limb=bones[i+1].xyz-bones[i].xyz;
    vec3 axis=limb-lightDir*dot(limb,lightDir);
    float t=clamp(-dot(ray,axis)/max(dot(axis,axis),.00001),0.,1.);
    ray+=limb*t;
    float depth=dot(ray,lightDir);
    float blur=.025+.075*max(depth,0.);
    float gap=length(ray-lightDir*depth);
    float disk=1.-smoothstep(.90*r-blur,.90*r+blur,gap);
    occlusion=max(occlusion,disk*smoothstep(.02,.08+r*.45,depth));
  }
  return occlusion;
}
`;
