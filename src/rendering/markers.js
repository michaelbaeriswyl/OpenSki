import {coatedMetal} from './prop-shade.js';
import {capCenter,capHeight} from '../world/guides.js';
import {castStructure} from './structure-shadows.js';
import * as T from 'three';
import {fadeDetail} from './detail.js';

export function markers(scene,land,light){
  const {poles}=land.guides;
  if(!poles.length)return ()=>{};
  const obj=new T.Object3D(),axis=new T.Vector3(),tint=new T.Color();
  const body=new T.CylinderGeometry(.056,.058,1.65,6).translate(0,.74,0);
  const cap=new T.CylinderGeometry(.116,.116,capHeight,8).translate(0,capCenter,0);
  const material=()=>fadeDetail(new T.MeshLambertMaterial(),130,210);
  const stems=new T.InstancedMesh(body,material(),poles.length);
  const tips=new T.InstancedMesh(cap,material(),poles.length);
  // Shade the same grade colour a little darker in linear light.
  tips.material.color.setScalar(.72);
  const profile={capCenter,capHeight};
  coatedMetal(stems,light,profile);coatedMetal(tips,light,profile);
  castStructure(stems,tips);
  scene.add(stems,tips);
  stems.frustumCulled=tips.frustumCulled=false;
  let X=Infinity,Z=Infinity;
  const slots=new Map(),bent=[];
  function update(attribute,count){
    if(!count)return;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0,count*attribute.itemSize);
    attribute.needsUpdate=true;
  }
  function pose(pole,i){
    obj.position.set(pole.x,pole.y,pole.z);obj.updateMatrix();
    stems.setMatrixAt(i,obj.matrix);tips.setMatrixAt(i,obj.matrix);
  }
  return (x,z,state)=>{
    const refresh=(x-X)**2+(z-Z)**2>=6**2;
    if(!refresh&&!bent.length&&!state?.guideHits?.length)return;
    const wasBent=bent.length>0;
    obj.quaternion.identity();
    if(refresh){
      X=x;Z=z;
      slots.clear();
      for(const pole of poles){
        if((x-pole.x)**2+(z-pole.z)**2>235**2)continue;
        const i=slots.size;
        slots.set(pole.id,i);
        pose(pole,i);
        tint.set(pole.color);
        stems.setColorAt(i,tint);tips.setColorAt(i,tint);
      }
      for(const m of [stems,tips]){
        m.count=slots.size;
        update(m.instanceColor,m.count);
      }
    }else for(const id of bent)pose(poles[id],slots.get(id));
    bent.length=0;
    for(const hit of state?.guideHits??[]){
      const i=slots.get(hit.id);
      if(i===undefined)continue;
      // Hinge at the snow line. Hold under load, then rebound and settle.
      const age=Math.max(0,state.t-hit.t);
      const release=Math.max(0,state.t-hit.release);
      if(release>=.8)continue;
      const flex=Math.sin(Math.min(1,age/.05)*Math.PI/2);
      const spring=Math.cos(14*release)*Math.exp(-7*release);
      obj.quaternion.setFromAxisAngle(axis.set(hit.dz,0,-hit.dx),hit.angle*flex*spring);
      pose(poles[hit.id],i);
      bent.push(hit.id);
    }
    update(stems.instanceMatrix,stems.count);
    update(tips.instanceMatrix,tips.count);
    return wasBent||bent.length>0;
  };
}
