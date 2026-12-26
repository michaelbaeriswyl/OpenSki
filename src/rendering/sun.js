import * as T from 'three';
import {clamp} from '../world/terrain.js';
import {daylight} from './daylight.js';

export const sun=daylight().direction;
export const sunGLSL='normalize(vec3('+sun.toArray().map(n=>n.toFixed(4)).join(',')+'))';

// Heights in decimetres. Store clearance above ground, capped at 63.75 m.
// Keep water separate. Otherwise filtering shoreline pixels creates a
// band of artificial shadow between snow and water.
export function horizon(land,delay=0,dir=sun,output,second,third){
  const n=3000,mask=output??new Uint8Array(n*n);
  const other=second?.mask,branches=third?.mask;
  if(mask.length!==n*n||(second&&(other?.length!==n*n||other===mask))||
     (third&&(!other||branches?.length!==n*n||branches===mask||branches===other)))
    throw new RangeError('Invalid horizon buffer');
  if(dir.y<=0&&Number.isFinite(dir.y)){
    other?.fill(255);
    branches?.fill(255);
    return mask.fill(255);
  }
  // Sweep across the map on whichever horizontal axis advances faster.
  // Ratios are metres of shadow travel or fall per dominant-axis metre.
  const scale=Math.max(Math.abs(dir.x),Math.abs(dir.z));
  if(!(scale>0&&Number.isFinite(scale)&&Number.isFinite(dir.y)))
    throw new RangeError('Expected a sun direction above the horizon with a horizontal component');
  const dx=-dir.x/scale,dz=-dir.z/scale,fall=dir.y/scale;
  const {dem,trees}=land;
  if(output)mask.fill(0);
  // Terrain and distant trees have different crown offsets, but the
  // same roofs, ray direction and ground heights. Trace them together.
  function stamp(field,i,h){
    field[i]=Math.max(field[i],clamp(Math.round(4*h),0,255));
  }
  function crown(field,delay,t,radius){
    const tx=t.x+delay*dx,tz=t.z+delay*dz;
    const a=Math.floor(tx/2),b=Math.floor(tz/2);
    const base=t.y-delay*fall;
    for(let z=b-1;z<=b+1;z++)for(let x=a-1;x<=a+1;x++){
      if(x<0||x>=n||z<0||z>=n)continue;
      const i=z*n+x,offset=delay?base-.1*dem[i]:0;
      // Even the tip of this projected crown lies below the ground.
      if(t.h+offset<=0)continue;
      const d=Math.hypot(2*x+1-tx,2*z+1-tz);
      const height=t.h*Math.max(0,1-d/radius);
      if(height>0)stamp(field,i,height+offset);
    }
  }
  other?.fill(0);
  branches?.fill(0);
  for(const t of trees){
    if(!t)continue;
    const radius=1+t.h*.16*(land.crownWidth??1);
    crown(mask,delay,t,radius);
    if(other)crown(other,second.delay,t,radius);
    if(branches)crown(branches,third.delay,t,radius);
  }
  for(const {faces} of land.roofs)for(const [[x,z,h],[u,v,k],[a,b,y]] of faces){
    const div=(u-x)*(b-z)-(v-z)*(a-x);
    if(!div)continue;
    for(let j=Math.max(0,Math.floor(Math.min(z,v,b)/2));j<n&&2*j<Math.max(z,v,b);j++){
      for(let i=Math.max(0,Math.floor(Math.min(x,u,a)/2));i<n&&2*i<Math.max(x,u,a);i++){
        const dx=i*2+1-x,dz=j*2+1-z;
        const t=(dx*(b-z)-dz*(a-x))/div,r=(dz*(u-x)-dx*(v-z))/div;
        if(t>=0&&r>=0&&t+r<=1){
          const index=j*n+i,height=h+t*(k-h)+r*(y-h)-.1*dem[index];
          stamp(mask,index,height);
          if(other)stamp(other,index,height);
          if(branches)stamp(branches,index,height);
        }
      }
    }
  }
  // The final slot holds the initial zero for east/west rays.
  const ridge=new Float32Array(n+1),far=other&&new Float32Array(n+1);
  const deep=branches&&new Float32Array(n+1);
  const alongZ=Math.abs(dz)>Math.abs(dx);
  // Walk the height map row by row even for low east/west sun.
  // Each beam comes from the cell above, behind or diagonally behind.
  // Keep the old diagonal before overwriting the preceding column.
  const drift=Math.abs(alongZ?dx:dz);
  const diagonal=new Uint8Array(n);
  for(let k=1;k<n;k++)diagonal[k]=Math.round(k*drift)-Math.round((k-1)*drift);
  const delta=dx<0?-1:1;
  for(let row=0;row<n;row++){
    const z=dz<0?n-1-row:row;
    let x=dx<0?n-1:0,i=z*n+x;
    let corner=0,farCorner=0,deepCorner=0;
    for(let col=0;col<n;col++,x+=delta,i+=delta){
      const slant=diagonal[alongZ?row:col];
      const edge=slant&&(row===0||col===0);
      const y=dem[i]*.1;
      const src=alongZ?x:col?x-delta:n;
      const incoming=edge?0:(slant?corner:ridge[src])-2*fall;
      corner=ridge[x];
      const local=y+mask[i]*.25;
      ridge[x]=incoming>local?incoming:local;
      // Most snow faces the sun. Skip rounding for unshaded samples.
      const height=(incoming-y)*4;
      mask[i]=height<=0?0:height>=255?255:Math.round(height);
      if(other){
        const beam=edge?0:(slant?farCorner:far[src])-2*fall;
        farCorner=far[x];
        const crown=y+other[i]*.25;
        far[x]=beam>crown?beam:crown;
        const above=(beam-y)*4;
        other[i]=above<=0?0:above>=255?255:Math.round(above);
      }
      if(branches){
        const ray=edge?0:(slant?deepCorner:deep[src])-2*fall;
        deepCorner=deep[x];
        const top=y+branches[i]*.25;
        deep[x]=ray>top?ray:top;
        const gap=(ray-y)*4;
        branches[i]=gap<=0?0:gap>=255?255:Math.round(gap);
      }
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

// Share the terrain's shadow calculation. A second render target or a
// shadow pass per player would be especially expensive on phones.
export function raceShadows(surface,limit){
  const stride=endpoints+1;
  // Leave space for terrain, forest and local rider uniforms on small GPUs.
  const capacity=Math.min(7,Math.max(0,Math.floor((limit-174)/stride)));
  const data=new Float32Array(capacity*stride*4);
  const count={value:0};
  let enabled=false;
  return {
    begin(active){
      count.value=0;
      if(!capacity||active===enabled)return;
      enabled=active;
      if(active){
        surface.defines.RACE_CASTERS=capacity;
        surface.uniforms.raceBodies={value:data};
        surface.uniforms.raceCount=count;
      }else{
        delete surface.defines.RACE_CASTERS;
        delete surface.uniforms.raceBodies;
        delete surface.uniforms.raceCount;
      }
      surface.needsUpdate=true;
    },
    add(binding,opacity){
      if(count.value>=capacity||!enabled)return;
      const offset=count.value++*stride*4;
      binding.uniforms.caster.value.toArray(data,offset);
      data[offset+3]=opacity;
      const bones=binding.uniforms.bones.value;
      for(let i=0;i<endpoints;i++)bones[i].toArray(data,offset+4+i*4);
    }
  };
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
#ifdef RACE_CASTERS
uniform int raceCount;
uniform vec4 raceBodies[RACE_CASTERS * ${endpoints+1}];
#endif
vec2 riderShade(vec3 rel,vec3 up,int slot){
  float depth=-dot(rel,sun);
  vec3 q=rel+sun*depth;
  if(depth < -2. || depth > (flight?640.:38.) || dot(q,q)>(flight?132.:6.))return vec2(0.);
  float direct=0.,strips=0.,roundShade=0.;
  float blur=.012+max(depth,0.)*.009;
  for(int i=0;i<${endpoints};i+=2){
    vec4 first=bones[i],last=bones[i+1];
    #ifdef RACE_CASTERS
      if(slot>=0){
        first=raceBodies[slot+i+1];
        last=raceBodies[slot+i+2];
      }
    #endif
    vec3 a=first.xyz,b=last.xyz-a;
    float r=first.w;
    if(r<=0.)continue;
    vec3 w=rel-a;
    float size=last.w;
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
vec2 shadow(vec3 p,vec3 up){
  vec2 result=riderShade(p-caster,up,-1);
  #ifdef RACE_CASTERS
    vec3 delta=p-caster;
    if(dot(delta,delta)<55.*55.){
      for(int i=0;i<RACE_CASTERS;i++){
        if(i>=raceCount)break;
        int slot=i*${endpoints+1};
        vec4 origin=raceBodies[slot];
        float contactBefore=riderContact;
        result=max(result,origin.w*riderShade(p-origin.xyz,up,slot));
        riderContact=mix(contactBefore,riderContact,origin.w);
      }
    }
  #endif
  return result;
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
