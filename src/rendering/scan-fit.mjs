import {DataTexture,RedFormat,RepeatWrapping,LinearMipmapLinearFilter,LinearFilter} from 'three'
let cut
export function setFabric(data){
 if(data.length!==6*128*128*2)throw Error('Unexpected fabric size')
 cut=data
}
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const smooth=(a,b,x)=>{const u=clamp((x-a)/(b-a),0,1);return u*u*(3-2*u)}
// The first channel describes the resting surface. Sample it only when
// the model is bound. All distances below are in skier-local metres.
function radius(layer,u,v){
 const x=(u-Math.floor(u))*128,y=clamp(v,0,1)*127
 const i=x|0,j=y|0,a=x-i,b=y-j
 const sample=(k,l)=>cut[((layer*128+Math.min(l,127))*128+(k&127))*2]
 return ((sample(i,j)*(1-a)+sample(i+1,j)*a)*(1-b)+(sample(i,j+1)*(1-a)+sample(i+1,j+1)*a)*b)/1800
}
export function shellPoint(x,y,z,u,h,hood){
 const dist=Math.hypot(x,z-(hood?.024:0))
 const v=hood?(h-.434)/.15:(h+.158)/.633
 const r=radius(+hood,u,v)
 const fade=hood?smooth(.435,.485,h)*(1-smooth(.535,.582,h)):smooth(.045,.169,h)*(1-smooth(.325,.50,h))
 const diff=clamp((hood?1.78:1.76)*r-dist,hood?-.023:-.03,hood?.039:.027)
 const f=1+fade*(hood?.52:.59)*diff/Math.max(.02,dist)
 return [x*f,y,(z-(hood?.024:0))*f+(hood?.024:0)]
}
export function armPoint(index,x,z,t){
 const v=(1.86-t)/2.07, r=radius(2+index,Math.atan2(-z,x)/(Math.PI*2),v)
 const dist=Math.hypot(x,z)
 const fade=smooth(-.18,.1,t)*(1-smooth(1.57,1.88,t))
 return 1+.62*fade*clamp(1.75*r-dist,-.014,.014)/Math.max(.02,dist)
}
export function legPoint(index,u,y,upper,r){
 const v=upper?.51+.505*y:.024+.486*y
 const sampled=radius(4+index,u,v)
 const f=smooth(-.04,.19,y)*(1-smooth(.72,1.04,y))
 return r+.74*f*clamp(1.82*sampled-r,-.019,.021)
}
let detail
export function reliefMap(){
 if(!detail){
  const bytes=new Uint8Array(128*128*6)
  for(let i=0;i<bytes.length;i++)bytes[i]=cut[i*2+1]
  detail=new DataTexture(bytes,128,768,RedFormat)
  detail.wrapS=RepeatWrapping
  detail.generateMipmaps=true
  detail.minFilter=LinearMipmapLinearFilter
  detail.magFilter=LinearFilter
  detail.needsUpdate=true
 }
 return detail
}

// Keep normals in the moving panel's local coordinates. The browser
// filters the fine ridges as they become smaller than one pixel.
export function pantsSurface(shader){
 shader.uniforms.legCut={value:reliefMap()}
 shader.vertexShader='attribute vec4 legUv; varying vec4 legPanel;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nlegPanel=legUv;')
 shader.fragmentShader='varying vec4 legPanel; uniform sampler2D legCut;\n'+shader.fragmentShader.replace('#include <normal_fragment_maps>',`
   #include <normal_fragment_maps>
   vec2 ring=legPanel.xy;
   float ly=legPanel.z;
   vec2 slopeL=vec2(-ring.y,ring.x)*.15915494/max(.001,dot(ring,ring));
   vec2 mapL=vec2(atan(ring.y,ring.x)*.15915494+.00390625,
       (legPanel.w+clamp(ly,.045,.955)*.9921875+.00390625)/6.);
   vec2 ldx=vec2(dot(slopeL,dFdx(ring)),dFdx(mapL.y));
   vec2 ldy=vec2(dot(slopeL,dFdy(ring)),dFdy(mapL.y));
   float fh=(textureGrad(legCut,mapL,ldx,ldy).r-.5)*.023*smoothstep(.04,.13,ly)*(1.-smoothstep(.85,.98,ly));
   // Shallow, interrupted diagonal folds at the boot, calf and rear knee.
   float asym=legPanel.w<4.5?-1.:1.;
   float bias=asym*ring.x;
   vec3 lines=vec3(ly-.142-.038*bias+.019*ring.y,ly-.315+.067*bias,ly-.51+.048*bias-.016*asym);
   vec3 q=lines*vec3(106.,89.,110.);
   vec3 shadow=1./(1.+q*q);
   q+=1.85;
   vec3 ridge=1./(1.+q*q);
   float pleat=dot(ridge*.65-shadow,vec3(.82,.65,.95)*smoothstep(-.96,.2,ring.y));
   vec3 crossGrain=vec3(ly-.234+.062*bias,ly-.425-.07*bias,ly-.634+.064*bias);
   vec3 creaseQ=(crossGrain+.013*ring.y)*vec3(120.,110.,129.);
   vec3 deep=1./(1.+creaseQ*creaseQ);
   creaseQ-=1.62;
   vec3 raised=1./(1.+creaseQ*creaseQ);
   float crimp=dot(raised*.58-deep,vec3(.78,.63,.86)*smoothstep(-.95,.64,-ring.y));
   fh+=(.0055*pleat+.0065*crimp)*(1.-smoothstep(.009,.032,fwidth(ly)));
   vec3 ddx=dFdx(-vViewPosition),ddy=dFdy(-vViewPosition);
   vec3 crs=cross(ddy,normal),crt=cross(normal,ddx);
   float volume=dot(ddx,crs);
   vec3 gLeg=(dFdx(fh)*crs+dFdy(fh)*crt)*sign(volume)/max(1e-9,abs(volume));
   normal=normalize(normal-gLeg*inversesqrt(1.+.65*dot(gLeg,gLeg)));
   diffuseColor.rgb*=clamp(1.+fh*79.,.43,1.19);
 `)
}
