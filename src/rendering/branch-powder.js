import * as T from 'three';
import {powderLightGLSL} from './water.js';

const fract=x=>x-Math.floor(x);
const smooth=T.MathUtils.smoothstep;
const burst=28,limit=8*burst;

// Mirror the near crown's taper, rotation and whorl offsets at one point
// along a real bough. A new gust chooses another branch on the same tree.
function release(p,tree,attributes,seed){
  const {x,y,z,h,width,yaw}=tree;
  const k=4*(18+Math.floor(90*seed));
  const root=attributes.twigRoot.getY(k),tip=attributes.twigTip;
  const dx=tip.getX(k),dy=tip.getY(k),dz=tip.getZ(k);
  const habit=2*fract(.1027*x+.0593*z)-1;
  const whorl=2*fract(.1741*x+.0851*z)-1;
  const reach=.91+.18*fract(.0791*x+.1367*z+3.7*dx+9.1*dy+5.3*dz);
  const along=.89*reach;
  const scale=along*h*width*(1+.63*(root-.43)*habit);
  const level=root+(.015+.0825*whorl)*(1-root)+along*(1+.14*habit)*(dy-root);
  const c=Math.cos(yaw),s=Math.sin(yaw);
  p.set(x+scale*(c*dx+s*dz),y-.4+level*1.06*h,z+scale*(c*dz-s*dx));
}

export function branchPowder(scene,crown,sky,horizon){
  const geometry=new T.BufferGeometry();
  const positions=new T.BufferAttribute(new Float32Array(limit*3),3);
  const sizes=new T.BufferAttribute(new Float32Array(limit*4),4);
  geometry.setAttribute('position',positions);
  geometry.setAttribute('flake',sizes);
  const viewport=new T.Vector4();
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{viewport:{value:viewport},sun:sky.sun,horizon},
    vertexShader:powderLightGLSL+`
      uniform vec4 viewport;
      uniform vec3 sun;
      uniform sampler2D horizon;
      attribute vec4 flake;
      varying vec4 tint;
      void main(){
        vec4 view=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*view;
        float obstruction=textureLod(horizon,position.xz/6000.,0.).r*63.75;
        float lit=smoothstep(0.,.035,sun.y)*(1.-smoothstep(0.,2.5,obstruction-flake.w));
        float shine=mix(.18*smoothstep(0.,.15,sun.y),1.,lit)*flake.z;
        vec3 light=powderLight(1.15,lit*smoothstep(-.07,.75,sun.y));
        float size=viewport.w*.5*projectionMatrix[1].y*flake.x/max(.2,-view.z);
        gl_PointSize=clamp(size*(1.+shine*.55),1.,flake.x>.2?95.:6.);
        tint=vec4(light+shine*.42,flake.y*min(1.,size)*(1.+shine*.55));
      }`,
    fragmentShader:`
      varying vec4 tint;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float f=max(0.,1.-dot(p,p));
        gl_FragColor=vec4(tint.rgb,tint.a*f*f);
        #include <colorspace_fragment>
      }`
  });
  const cloud=new T.Points(geometry,material);
  cloud.name='Branch powder';
  cloud.frustumCulled=false;
  cloud.onBeforeRender=renderer=>renderer.getCurrentViewport(viewport);
  scene.add(cloud);
  const p=new T.Vector3(),ball=new T.Sphere(p,5);
  return (trees,frustum,camera,time)=>{
    let count=0;
    if(time>0)for(const tree of trees){
      if(count>=limit)break;
      const {x,y,z,h}=tree;
      if(h<7||(x-camera.x)**2+(z-camera.z)**2>36**2)continue;
      // Absolute simulation time avoids both frame-rate dependence and
      // particles left hanging in midair after restarting a run.
      const phase=fract(Math.sin(x*.618+z*.327)*137.31);
      const period=17+9*fract(phase*107);
      const cycle=time/period+phase;
      const age=fract(cycle)*period;
      if(age>=2.1)continue;
      const seed=fract(phase*67+Math.floor(cycle)*.618);
      release(p,tree,crown.attributes,seed);
      const distance=p.distanceTo(camera);
      if(distance>=28||distance<=3||!frustum.intersectsSphere(ball))continue;
      const gain=smooth(time,0,.55)*smooth(distance,3,7)*(1-smooth(distance,17,28));
      // A few soft overlapping wisps leave the bough together, then
      // heavier grains accelerate below them and catch the sun in turn.
      for(let i=0;i<burst;i++){
        const mist=i<5;
        const a=fract(.618*i+seed),b=fract(.437*i+phase),c=fract(.197*i+seed);
        const t=Math.max(0,age-.29*c);
        const fade=gain*smooth(t,0,.18)*(1-smooth(t,.57+.24*a,1.38+.42*b));
        const spread=.16+.61*t;
        const fall=t*(.33+.45*a+t*(mist?.32:.55+.49*b));
        positions.setXYZ(count,p.x+.57*t+(a-.5)*spread,p.y-fall,p.z-.18*t+(b-.5)*spread);
        const shine=mist?0:1-smooth(Math.abs(t-.3-.82*b),0,.13);
        sizes.setXYZW(count++,mist?.46+t*.86:.034+.037*c,fade*(mist?.158:.70),shine,p.y-y-fall);
      }
    }
    cloud.visible=count>0;
    geometry.setDrawRange(0,count);
    if(count)positions.needsUpdate=sizes.needsUpdate=true;
  };
}
