import * as T from 'three';
import {treeShadeGLSL} from './tree-shade.js';
import {structureGLSL} from './structure-shadows.js';
import {buildingGLSL} from './building-shadow.js';
import {shadowGLSL} from './sun.js';
import {cloudShadow} from './landscape.js';

// Decorative understory. Seed each 12 m survey square separately so the
// same gaps fill from every approach. Never edit the collision grid.
function jitter(cell){
  let seed=Math.imul(cell ^ (cell>>>9),0x5bd1e995)>>>0;
  return ()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
}

export function understory(land,i,j,fraction=.56,slot=0){
  const k=i+500*j,t=land.trees[k];
  if(!t||i<1||i>498||j<1||j>498)return;
  const rand=jitter(k^Math.imul(slot,0x9e3779b9));
  if(rand()>fraction)return;
  const x=12*i+1.9+8.2*rand(),z=12*j+1.9+8.2*rand();
  let neighbors=0;
  for(let m=k-500;m<=k+500;m+=500)for(let q=m-1;q<=m+1;q++){
    const a=land.trees[q];
    if(!a)continue;
    const r=(a.x-x)**2+(a.z-z)**2;
    if(r<(2+.066*a.h)**2)return;
    if(r<18**2)neighbors++;
  }
  if(neighbors<2||land.streets.sample(x,z)>-2||land.slope(x,z).degrees>35)return;
  for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
    const u=x+1.6*a,v=z+1.6*b;
    if(land.packed(u,v)>0||land.obstacle(u,v))return;
  }
  return {x,z,y:land.height(x,z),size:.63+.58*rand(),yaw:rand()*Math.PI*2,wide:.84+.38*rand()};
}

// Independent seeds keep the first layer identical to the earlier forest.
// Reject overlapping crowns before submitting any instances.
// Later layers lose more candidates to the spacing test. Calibrated on
// Schwarzsee at the default tree fill, each retains 22,157 clear sites.
const acceptance=[.56,.6037,.65575];
export function understoryCell(land,i,j){
  const group=[];
  if(!land.trees[i+500*j])return group;
  for(let slot=0;slot<3;slot++){
    const p=understory(land,i,j,acceptance[slot],slot);
    if(!p)continue;
    if(slot)p.size*=.90;
    if(group.some(q=>(p.x-q.x)**2+(p.z-q.z)**2<2.15**2))continue;
    p.layer=slot;
    group.push(p);
  }
  return group;
}

// Short sprays of needles poke out below lobes of accumulated snow.
// All branches, leaves and caps share a single instanced triangle mesh.
function twig(){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d'),rand=jitter(2173);
  ctx.lineCap='round';
  function line(a,b,x,y,w,g){
    ctx.lineWidth=w;ctx.strokeStyle='rgb('+g+',0,0)';
    ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(x,y);ctx.stroke();
  }
  line(65,128,61,32,5,106);
  for(let i=0;i<10;i++){
    const side=i%2?1:-1;
    const x=63+side*(13+23*rand())*(1-i*.038),y=92-7.7*i;
    line(64,y+34,x,y,3,130);
    for(let q=0;q<21;q++){
      const t=rand(),a=64+(x-64)*t,b=y+34*(1-t);
      line(a,b,a+side*(39*rand()-12),b-rand()*23-3,.98+.65*rand(),Math.floor(95+158*rand()));
    }
  }
  const map=new T.CanvasTexture(canvas);map.flipY=false;return map;
}

export function mountainPine(compact=false){
  const p=[],k=[],uv=[],index=[],random=jitter(3861);
  const vertex=(x,y,z,snow)=>{k.push(snow);uv.push(0,0);p.push(x,y,z);return k.length-1};
  const {sin,cos,PI}=Math;
  for(let b=0;b<(compact?10:13);b++){
    const angle=b*2.4+.36*random(),reach=b===0?.04:b<4?.29:b<9?.49:.54;
    const h=b===0?.88:b<4?.53+.18*random():b<9?.22+.29*random():.08+.08*random();
    const c=cos(angle),s=sin(angle);
    const point=(u,v,w,f)=>vertex(c*u-s*w,v,s*u+c*w,f);
    for(let j=0;j<(compact?10:16);j++){
      const a=2.4*j,r=.13+.19*random(),t=j<7?.88+.15*random():random(),u=(.2+.80*t)*reach,v=-.16+t*(.16+h);
      const x=u+.089+r*cos(a),y=v+.062+.118*random(),z=r*sin(a);
      const f=.61+random()*.47,dx=.173*sin(a+.83),dz=.173*cos(a+.83);
      const l=point(u-dx,v-.19,-dz,.3);
      point(u+dx,v-.19,dz,.3);
      point(x+dx,y,z+dz,Math.min(.99,f));
      point(x-dx,y,z-dz,Math.min(.99,f));
      uv.splice(-8,8,0,1,1,1,1,0,0,0);
      index.push(l,l+1,l+2,l,l+2,l+3);
    }
    const radius=.145+.074*random();
    const caps=compact?[[reach,h,0,radius*1.10,7]]:[[reach,h,0,radius,11],[reach+.113,h-.056,.098,radius*.66,7]];
    for(const [u,v,w,r,n] of caps){
      const start=k.length;
      for(const [scale,y] of [[.10,-.61],[.86,-.38],[1,.04],[.68,.69],[.025,.94]]){
        for(let j=0;j<n;j++){
          const a=PI*j*2/n,g=r*scale*(.92+.15*random());
          const i=point(u+g*cos(a)*1.17+y*.052,v+r*(.91*y+.14*random())-.019*cos(a),w+g*sin(a),1.04+.21*random());
          if(i>=start+n){
            const next=j===n-1?i-n+1:i+1;
            index.push(i-n,i,next,next,next-n,i-n);
          }
        }
      }
      for(let j=1;j<n-1;j++)index.push(start+4*n,start+4*n+j+1,start+4*n+j);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('cap',new T.Float32BufferAttribute(k,1));
  g.setIndex(index);g.computeVertexNormals();
  return g;
}

// Both passes use the same lean, terrain anchor and distance fade.
const sprigVertex=`
        branch=vec3(uv,cap);
        vec3 root=instanceMatrix[3].xyz;
        float size=1.-smoothstep(31.,62.,distance(eye,root));
        vec3 branchPoint=position;
        vec2 lean=fract(root.xz*.578)-.5;
        branchPoint.y-=.068;
        branchPoint.y+=dot(lean,position.xz)*.4;
        branchPoint.xz+=.32*lean*position.y;
        vec3 world=root+mat3(instanceMatrix)*branchPoint*size;
`;
export function bushes(scene,land,light,texture=twig(),alpine=false,shadowScene){
  const {edShrubDensity={value:3}}=light;
  const material=new T.ShaderMaterial({
    side:T.DoubleSide,uniforms:{...light,sprig:{value:texture}},
    vertexShader:`
      uniform vec3 sun;
      uniform sampler2D field;
      attribute float cap;
      varying vec3 branch;
      varying vec4 point;
      varying vec4 lightTerms;
      varying float density;
      void main(){
        vec3 eye=cameraPosition;
        ${sprigVertex}
        vec3 n=normalize(mat3(instanceMatrix)*normal);
        // Clearance in the terrain horizon is relative to the ground
        // below each branch. Correct for the local slope across the crown.
        vec2 grade=(textureLod(field,root.xz/6000.,0.).rg*255.-128.)/34.;
        float above=max(0.,world.y-root.y-dot(grade,world.xz-root.xz));
        point=vec4(world,above);
        lightTerms=vec4(n,smoothstep(-.14,.8,dot(n,sun)));
        density=(.62+.38*smoothstep(.0,.52,position.y));
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:'uniform vec3 sun;\n'+treeShadeGLSL+structureGLSL+buildingGLSL+shadowGLSL+
      (alpine?'':cloudShadow)+`
      uniform sampler2D sprig,field,grain;
      uniform float noon,seconds,edCloud,edPublicSky,edCloudShadow,edShrubWet;
      varying vec3 branch;
      varying vec4 point;
      varying vec4 lightTerms;
      varying float density;
      void main(){
        vec4 texel=texture2D(sprig,branch.xy);
        bool twig=branch.z<1.;
        if(twig&&texel.a<.31)discard;
        float tone=texel.r;
        vec3 p=point.xyz;
        vec3 eye=cameraPosition-p;
        float dist=length(eye);
        float day=smoothstep(0.,.035,sun.y);
        float direct=0.;
        if(day>0.){
          float range=distance(p,structureCenter);
          // Match the ground's transition from the live branch map to
          // the fallback silhouette and finally to the coarse horizon.
          bool mapped=firReach>0.;
          float local=1.-(mapped?smoothstep(.74*firReach,firReach,range):smoothstep(44.,88.,dist));
          float cover=0.;
          if(local>0.){
            float block=mapped?branchClearance(p.xz):textureLod(distant,p.xz/6000.,0.).r;
            cover=smoothstep(0.,2.5,block*63.75-point.w);
            if(cover<1.)cover=mix(cover,1.,mapped?firMask(p+sun*.055):firShade(p,dist).x);
          }
          if(local<1.){
            float broad=textureLod(field,p.xz/6000.,0.).b*63.75;
            cover=mix(smoothstep(0.,2.5,broad-point.w),cover,local);
          }
          if(cover<1.){
            float solid=max(buildingShade(p,range),structureShadow(p));
            direct=day*(1.-cover)*(1.-max(solid,shadow(p).x));
          }
        }
        // Keep cool sky fill in shadow. Clouds dim only direct light.
        float blocked=day-direct;
        ${alpine?'':'if(direct>0.)direct*=1.-edCloud*(1.-edPublicSky)*edCloudShadow*cloudShade(grain,p,sun,seconds);'}
        vec3 sky=vec3(.296,.386,.531)*(.73+.34*lightTerms.y);
        sky*=1.-blocked*vec3(.35,.31,.26);
        vec3 beam=mix(vec3(.74,.36,.16),vec3(.72,.64,.54),noon);
        vec3 snow=(sky+beam*direct*lightTerms.w)*(branch.z-.15);
        vec3 needles=vec3(.094,.155,.117)*(.71+.71*direct-.14*blocked)*branch.z*tone;
        vec3 color=twig?needles:snow;
        // Reflect the sky on the curved snow rims and on exposed needles.
        // The cutout cards are two-sided. Let only bright tips catch the sun.
        float wet=edShrubWet*(1.-smoothstep(14.,43.,dist))*smoothstep(-.04,.09,sun.y);
        if(wet>0.){
          vec3 n=normalize(lightTerms.xyz);
          eye/=max(.01,dist);
          float rim=1.-min(1.,abs(dot(eye,n)));
          float gloss=max(0.,dot(reflect(-eye,n),sun));
          gloss*=gloss;gloss*=gloss;gloss*=gloss;
          vec3 shine=sky*(.07+.64*rim*rim);
          shine+=beam*direct*gloss*(.36+1.22*gloss*gloss);
          float tips=branch.z*tone*tone;
          color+=wet*((twig?.48*tips:lightTerms.w*.44+.56)*shine-color*(twig?.24:.15));
        }
        gl_FragColor=vec4(color*density,1.);
        #include <colorspace_fragment>
      }`
  });
  // Keep full geometry on the original layer. Smaller infill shares
  // one compact mesh without any distance-dependent model switches.
  const batches=[false,true].map(compact=>{
    const mesh=new T.InstancedMesh(mountainPine(compact),material,(compact?2:1)*13*13);
    mesh.frustumCulled=false;mesh.name=compact?'Young mountain pine':'Mountain pine';
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(mesh);return mesh;
  });
  // Pack off-screen casters too, but only when the sun map refreshes.
  const eye={value:new T.Vector3()};
  const caster=new T.ShaderMaterial({
    side:T.DoubleSide,colorWrite:false,uniforms:{eye,sprig:{value:texture}},
    vertexShader:`
      attribute float cap;
      uniform vec3 eye;
      varying vec3 branch;
      void main(){
        ${sprigVertex}
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`
      uniform sampler2D sprig;
      varying vec3 branch;
      void main(){
        if(branch.z<1.&&texture2D(sprig,branch.xy).a<.31)discard;
        gl_FragColor=vec4(1.);
      }`
  });
  const casters=batches.map(source=>{
    const mesh=new T.InstancedMesh(source.geometry,caster,source.instanceMatrix.count);
    mesh.frustumCulled=false;mesh.visible=false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    shadowScene?.add(mesh);return mesh;
  });
  // Keep the same shrub objects in overlapping cells so the terrain batch
  // can reuse its sampled snow heights as the camera moves.
  let last=-1,density=-1,cells=new Map();
  const plants=[],dummy=new T.Object3D(),bounds=new T.Sphere(new T.Vector3(),1.9);
  function pack(camera,frustum,targets){
    const x=Math.floor(camera.x/12),z=Math.floor(camera.z/12),key=x+500*z;
    const count=Math.max(0,Math.min(3,Math.round(edShrubDensity.value)));
    if(last!==key||density!==count){
      density=count;
      last=key;plants.length=0;
      const next=new Map();
      for(let j=z-6;j<=z+6;j++)for(let i=x-6;i<=x+6;i++){
        if(i<1||i>498||j<1||j>498)continue;
        const id=i+500*j;
        const group=cells.get(id)??understoryCell(land,i,j);
        next.set(id,group);
        for(const p of group)if(p.layer<count)plants.push(p);
      }
      cells=next;
    }
    for(const batch of targets)batch.count=0;
    for(const p of plants){
      bounds.center.set(p.x,p.y,p.z);
      if(camera.distanceToSquared(bounds.center)>62*62||(frustum&&!frustum.intersectsSphere(bounds)))continue;
      const batch=targets[p.layer?1:0];
      if(!p.matrix){
        dummy.position.copy(bounds.center);dummy.rotation.y=p.yaw;
        dummy.scale.set(p.size*p.wide,p.size,p.size);
        dummy.updateMatrix();p.matrix=dummy.matrix.clone();
      }
      batch.setMatrixAt(batch.count++,p.matrix);
    }
    for(const batch of targets){
      batch.visible=batch.count>0;
      if(!batch.visible)continue;
      const attr=batch.instanceMatrix;
      attr.clearUpdateRanges();attr.addUpdateRange(0,batch.count*16);attr.needsUpdate=true;
    }
    return plants;
  }
  const update=(camera,frustum)=>pack(camera,frustum,batches);
  // The first visible shrub can be hundreds of metres into a run.
  // Both sizes share one program. Link it once after drawing the
  // summit, when the renderer has the same lights as the live scene.
  update.prepare=(renderer,camera)=>{
    if(edShrubDensity.value>0&&!batches.some(mesh=>mesh.visible)){
      renderer.compile(batches[0],camera,scene);
      renderer.initTexture(texture);
    }
  };
  update.cast=camera=>{
    eye.value.copy(camera);
    pack(camera,null,casters);
    return casters.some(batch=>batch.visible);
  };
  return update;
}
