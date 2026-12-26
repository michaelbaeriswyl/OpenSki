import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const textile=`
  vec3 thread=tailor*vec3(77.,56.,83.);
  float creases=sin(thread.y+.9*sin(thread.x+thread.z))*.5+
    sin(1.7*thread.y-.6*thread.x+sin(thread.z))*.3;
  float foldFade=1.-smoothstep(.8,3.2,fwidth(thread.y));
  diffuseColor.rgb*=.79+foldFade*(.19*creases-.082*abs(creases));
`;

// Sleeve coordinates run from 0 to 1 between joints. Use a few oblique
// folds with a recessed seam instead of repeating the trouser pattern.
const sleeve=`
  float twist=tailor.x+.56*tailor.z;
  float t=tailor.y+.69*twist+.038*sin(24.*tailor.z+6.*tailor.y);
  float width=max(.006,fwidth(t));
  float join=1.-smoothstep(.005,.012+width,abs(t-.61));
  float roll=1.-smoothstep(.018,.048+width,abs(t-.555));
  float crease=sin(18.*t+twist*8.)*.065+sin(31.*t)*.044;
  float fade=1.-smoothstep(.04,.16,width);
  diffuseColor.rgb*=.79+fade*(crease-.24*join+.09*roll);
`;

// Let the sky skim the outer edges of the shell. Direct light follows
// the same terrain, canopy and body shadows as the rest of the rider.
const shellLight=`
  #ifdef RIDER_BODY
    float nap=edgeWeight*(1.55-.55*edgeWeight);
    float sideLight=smoothstep(-.22,.88,dot(worldNormal,skyAxis));
    float softSun=sideLight*directSun;
    vec3 fibres=mix(vec3(.016,.021,.027),vec3(.23,.19,.135),softSun);
    fibres+=diffuseColor.rgb*(.055+.3*softSun);
    outgoingLight+=daylightWeight*nap*nap*fibres;
  #endif
`;

// Give the amber shield a dark horizon and cool sky reflection. The
// reflection is deliberately stylised and requires no environment render.
// Vents, straps and fasteners are rigid within the part that carries
// them. Batch identical finishes once, keeping the lens separate.
function batchTrim(parent){
  if(!parent)return;
  const parts=new Map();
  for(const m of parent.children){
    if(!m.isMesh||m.material.vertexColors)continue;
    if(!parts.has(m.material))parts.set(m.material,[]);
    parts.get(m.material).push(m);
  }
  for(const group of parts.values()){
    if(group.length===1)continue;
    const merged=mergeGeometries(group.map(m=>{
      m.updateMatrix();
      return m.geometry.clone().applyMatrix4(m.matrix);
    }));
    const [base,...rest]=group;
    base.geometry=merged;
    base.position.set(0,0,0);base.quaternion.identity();base.scale.set(1,1,1);
    parent.remove(...rest);
  }
}

export function technicalGear(mount){
  // fitHelmet replaces the shell and sets the final visor shader.
  const pack=mount.getObjectByName('touring-pack');
  batchTrim(pack);
  // Only the fabric panels use this coating. Keep metal trim separate.
  for(const part of pack?.children??[]){
    if(!part.material?.vertexColors)continue;
    part.material.roughness=.48;
    part.material.defines.COATED_FABRIC=1;
  }
  const seen=new Set();
  const shell=mount.getObjectByName('shell');
  const outer=shell.children.find(m=>m.material?.name==='jacket'&&m.geometry.attributes.color);
  mount.traverse(m=>{
    // skiShell fits these parts and supplies their final materials.
    if(!m.isMesh||m===outer||m.name==='upper'||seen.has(m.material))return;
    const mat=m.material,visor=mat.color.getHex()===0xd84a04;
    if(visor){mat.userData.finish='visor';return}
    if(mat.color.getHex()===0xfcb12c){m.visible=false;return}
    if(mat.color.getHex()===0x192831)mat.roughness=.91;
    const cloth=m.geometry.attributes.color&&mat.color.getHex()!==0xffffff;
    const jacket=mat.name==='jacket';
    // The hood and rounded joints share the matte finish of the sleeves.
    if(jacket){mat.roughness=.88;mat.metalness=0}
    if(!cloth&&!jacket)return;
    seen.add(mat);
    const previous=mat.onBeforeCompile,pattern=!!m.geometry.attributes.cut;
    mat.userData.finish=pattern?'arm':jacket?(cloth?'sleeve':'hood'):'cloth';
    mat.onBeforeCompile=function(shader,renderer){
      previous.call(this,shader,renderer);
      if(jacket){
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',shellLight+'\n#include <opaque_fragment>');
        if(!cloth)return;
      }
      shader.vertexShader=(pattern?'attribute vec3 cut;':'')+'varying vec3 tailor;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ntailor='+(pattern?'cut;':'position;'));
      shader.fragmentShader='varying vec3 tailor;\n'+shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n'+(jacket?sleeve:textile));
    };
  });
  // The fitted ski, board and flight boots include their own hardware.
}
