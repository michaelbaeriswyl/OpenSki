import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {crown} from '../../src/rendering/firs.js';

export function checkBranches(){
  let seed=54;
  const g=crown(()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296);
  assert.equal(g.index.count,360*3,'close-tree triangle budget');
  const {position,twigRoot,twigTip}=g.attributes;
  let miss=0,tipMiss=0,smallest=90;
  const read=(attribute,i)=>new Vector3().fromBufferAttribute(attribute,i);
  for(let j=0;j<20;j++){
    const angles=[];
    for(let b=0;b<9;b++){
      const i=(j*9+b)*4,a=read(position,i);
      const along=read(position,i+1).sub(a),across=read(position,i+3).sub(a);
      // The painted stem starts at (5,79) on a 512 x 256 atlas cell.
      // The painted spine ends at (427,132), before the trailing needles.
      // Every corner must give the shader the same segment for the fade.
      const at=(x,y)=>a.clone().addScaledVector(along,x/512).addScaledVector(across,1-y/256);
      const stem=at(5,79),tip=at(427,132);
      for(let k=i;k<i+4;k++){
        miss=Math.max(miss,15*stem.distanceTo(read(twigRoot,k)));
        tipMiss=Math.max(tipMiss,15*tip.distanceTo(read(twigTip,k)));
      }
      angles.push(Math.acos(across.normalize().y)*180/Math.PI);
    }
    smallest=Math.min(smallest,Math.max(...angles)-Math.min(...angles));
  }
  console.log('15 m fir, worst stem offset',miss.toFixed(5),'m, worst tip offset',tipMiss.toFixed(5),'m, least roll range',smallest.toFixed(1),'degrees per whorl');
  assert.ok(tipMiss<.002,'fade endpoint detached from painted branch');
  assert.ok(miss<.002&&smallest>10,'detached or uniformly flat branches');
}
