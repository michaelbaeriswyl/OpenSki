import {coatedMetal} from '../rendering/prop-shade.js';
import {castStructure} from '../rendering/structure-shadows.js';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {powderLightGLSL} from '../rendering/water.js';
import {fadeDetail} from '../rendering/detail.js';

// One local frame for the rollers, crossarm and both cable attachment points.
// The lift alignments are supplied by the pack. The machinery is illustrative.
const rollerOffsets=[-.745,-.25,.25,.745];
export function supports(land,points){
  return points.map(([x,z],i)=>{
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const angle=Math.atan2(b[0]-a[0],b[1]-a[1]);
    const y=land.height(x,z),c=Math.cos(angle),s=Math.sin(angle);
    const anchors=[-2.7,2.7].map(u=>rollerOffsets.map(v=>
      new T.Vector3(x+u*c+v*s,y+11.25,z-u*s+v*c)));
    return {x,y,z,angle,anchors};
  });
}

function model(){
  const core=[],detail=[];
  const zinc=0x899499,bright=0xbdc7cc,iron=0x35434d,black=0x252c31,pad=0xd34b1a,snow=0xe4edf7;
  function part(list,geometry,color,x,y,z,angle=0){
    geometry.rotateZ(angle);geometry.translate(x,y,z);
    const n=geometry.attributes.position.count,rgb=new Float32Array(3*n),c=new T.Color(color);
    const coat=new T.Uint8BufferAttribute(new Uint8Array(2*n),2,true);
    const metal=color===bright?1:color===zinc?.85:color===iron?.53:0;
    for(let i=0;i<n;i++){
      c.toArray(rgb,3*i);
      coat.setXY(i,metal,color===pad?1:0);
    }
    geometry.setAttribute('coating',coat);
    geometry.setAttribute('color',new T.BufferAttribute(rgb,3));list.push(geometry);
  }
  function box(list,color,x,y,z,w,h,d,angle){
    part(list,new T.BoxGeometry(w,h,d),color,x,y,z,angle);
  }
  function tube(list,color,x,y,z,r,base,h,angle){
    part(list,new T.CylinderGeometry(r,base,h,12),color,x,y,z,angle);
  }
  tube(core,0x888988,0,-.19,0,.61,.66,1.47);
  tube(core,zinc,0,5.58,0,.234,.423,10.46);
  tube(core,pad,0,1.4,0,.515,.535,1.95);
  box(core,iron,0,10.58,0,5.90,.34,.51);
  box(core,snow,0,10.79,0,5.98,.095,.54);
  for(const h of [.62,2.23,4.24,8.42])tube(detail,iron,0,h,0,h<3?.54:.40,h<3?.54:.40,.065);
  for(const sign of [-1,1]){
    box(core,zinc,sign*.94,9.93,0,.15,2.12,.16,-sign*.98);
    box(detail,bright,sign*.18,6.77,-.458,.042,8.75,.049);
    const u=sign*2.7;
    box(core,iron,u,10.9,0,.21,.185,1.96);
    for(const v of rollerOffsets){
      tube(detail,black,u,11.05,v,.20,.20,.14,Math.PI/2);
      tube(detail,bright,u,11.05,v,.116,.116,.165,Math.PI/2);
    }
    box(detail,bright,sign*1.68,10.7,.525,2.28,.083,.52);
    box(detail,iron,sign*1.68,11.19,.78,2.29,.041,.041);
    for(const u of [.61,1.68,2.75])box(detail,zinc,sign*u,10.95,.78,.04,.53,.04);
  }
  for(let y=2.62;y<10.6;y+=.31)box(detail,bright,0,y,-.46,.39,.034,.042);
  return [mergeGeometries(core),mergeGeometries(detail)];
}

export function liftLayout(land){
  const stations=[],lines=[];
  for(const lift of land.lifts){
    const row=supports(land,lift.points);
    stations.push(...row);
    for(let i=0;i<row.length;i++)for(let j=0;j<2;j++){
      const rollers=row[i].anchors[j];
      for(let k=1;k<rollers.length;k++)lines.push(rollers[k-1],rollers[k]);
      if(!i)continue;
      const a=row[i-1].anchors[j].at(-1),b=rollers[0];
      let prev=a;
      const sag=Math.min(2.3,a.distanceTo(b)*.012);
      for(let k=1;k<=16;k++){
        const t=k/16,p=a.clone().lerp(b,t);
        p.y-=4*t*(1-t)*sag;
        lines.push(prev,p);prev=p;
      }
    }
  }
  return {stations,lines};
}

// The wire is only one pixel wide. Integrate the visible fraction of a
// thin powder cap into that pixel. A second line would flicker or double
// the apparent diameter at flying distances.
function frost(cables,lines,land,sky,horizon){
  // Adjacent segments duplicate their shared endpoint. Average the
  // tangent there so a reflection travels smoothly through the sag.
  const frame=new T.BufferAttribute(new Float32Array(lines.length*4),4),axis=new T.Vector3();
  for(let i=0;i<lines.length;i++){
    const p=lines[i],a=i&~1,b=a+1;
    const start=lines[a-1]===p?lines[a-2]:lines[a];
    const end=lines[b+1]===p?lines[b+2]:lines[b];
    axis.subVectors(end,start).normalize();
    frame.setXYZW(i,axis.x,axis.y,axis.z,p.y-land.height(p.x,p.z));
  }
  cables.geometry.setAttribute('cableFrame',frame);
  cables.material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{cableSun:sky.sun,cableHorizon:horizon,edCableWet:sky.edCableWet});
    shader.vertexShader=powderLightGLSL+`
      uniform vec3 cableSun;
      uniform sampler2D cableHorizon;
      uniform float edCableWet;
      attribute vec4 cableFrame;
      varying vec4 cap;
      varying vec3 cableReflection;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float obstruction=textureLod(cableHorizon,position.xz/6000.,0.).r*63.75;
      float lit=smoothstep(0.,.035,cableSun.y)*(1.-smoothstep(0.,2.5,obstruction-cableFrame.w));
      vec3 snow=powderLight(1.,lit*smoothstep(-.07,.75,cableSun.y));
      vec3 eye=cameraPosition-position;
      float range=length(eye);
      eye/=max(.01,range);
      cap=vec4(snow,.092*smoothstep(-.18,.63,eye.y));
      // A cylinder can reflect the sun where the half vector lies
      // across the wire. Integrate that highlight into the existing line.
      vec3 h=eye+cableSun;
      float along=abs(dot(h,cableFrame.xyz))/max(.08,length(h));
      float streak=1.-smoothstep(.018,.19,along);
      float rim=abs(dot(eye,cableFrame.xyz));
      float wet=edCableWet*smoothstep(-.04,.09,cableSun.y)*(1.-smoothstep(50.,185.,range));
      vec3 glint=mix(vec3(1.,.55,.26),vec3(1.,.94,.84),smoothstep(.06,.31,cableSun.y));
      cableReflection=wet*(vec3(.026,.048,.077)*(.46+.88*rim*rim)+glint*lit*streak*.39);
    `);
    shader.fragmentShader='varying vec4 cap; varying vec3 cableReflection;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      diffuseColor.rgb=mix(diffuseColor.rgb,cap.rgb,cap.a)+cableReflection;`);
  };
}

export function lifts(scene,land,sky,horizon,light){
  if(!land.lifts.length)return ()=>{};
  const {stations,lines}=liftLayout(land);
  const cables=new T.LineSegments(new T.BufferGeometry().setFromPoints(lines),new T.LineBasicMaterial({color:0x36424e}));
  if(sky&&horizon)frost(cables,lines,land,sky,horizon);
  scene.add(cables);
  const [base,detail]=model();
  const material=()=>new T.MeshLambertMaterial({vertexColors:true});
  const steel=new T.InstancedMesh(base,material(),stations.length);
  const wheels=new T.InstancedMesh(detail,fadeDetail(material(),85,146),stations.length);
  wheels.frustumCulled=false;
  const obj=new T.Object3D();
  const frames=stations.map(({x,y,z,angle},i)=>{
    obj.position.set(x,y,z);obj.rotation.y=angle;obj.updateMatrix();
    steel.setMatrixAt(i,obj.matrix);return obj.matrix.clone();
  });
  coatedMetal(steel,light);coatedMetal(wheels,light);
  castStructure(steel,wheels,cables);
  scene.add(steel,wheels);
  const visible=new Int32Array(stations.length).fill(-1);
  return (x,z)=>{
    let count=0,changed=false;
    for(let i=0;i<stations.length;i++){
      const p=stations[i];
      if(Math.hypot(x-p.x,z-p.z)>=164)continue;
      if(visible[count]!==i){
        visible[count]=i;
        wheels.setMatrixAt(count,frames[i]);
        changed=true;
      }
      count++;
    }
    wheels.count=count;
    if(changed)wheels.instanceMatrix.needsUpdate=true;
  };
}
