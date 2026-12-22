import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Carry the cloth coordinates with the body, even during a crash. One
// fragment-width of feathering keeps the seams stable in the chase view.
const panel=`
  vec3 c=tailor;
  // A turned hem runs around the shell. Fade it as the rider recedes.
  float rise=c.y+.048-.15*c.x*c.x;
  float feather=max(.002,fwidth(rise));
  float hemline=1.-smoothstep(.002,.004+feather,abs(rise));
  float welt=1.-smoothstep(.004,.009+feather,abs(rise+.013));
  diffuseColor.rgb+=diffuseColor.rgb*(.11*welt-.31*hemline)*(1.-smoothstep(.012,.04,feather));
  float x=abs(c.x);
  float front=smoothstep(.025,.083,-c.z);
  float pixel=max(.0008,fwidth(c.x)+fwidth(c.y));
  float strap=.139+.049*smoothstep(.17,.43,.52-c.y);
  float web=(1.-smoothstep(.019,.019+pixel,abs(x-strap)))*smoothstep(.082,.13,c.y);
  float piping=smoothstep(.011,.017,abs(x-strap))*web;
  float stitch=1.-smoothstep(.0008,.0008+pixel,abs(x-.008));
  float bridge=(1.-smoothstep(.009,.009+pixel,abs(c.y-.331)))*step(x,.15);
  float zip=1.-smoothstep(.005,.005+pixel,x);
  float pocket=(1.-smoothstep(.004,.004+pixel,abs(x-.09+.11*(c.y-.24))))*
    smoothstep(.138,.16,c.y)*(1.-smoothstep(.298,.31,c.y));
  float seam=max(max(web,bridge),max(zip,pocket))*front;
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.014,.021,.029),seam*.992);
  diffuseColor.rgb+=front*(piping*vec3(.023,.026,.031)+stitch*vec3(.072,.045,.02));
  float buckle=(1.-smoothstep(.024,.024+pixel,abs(c.y-.331)))*(1.-smoothstep(.017,.017+pixel,abs(x-.058)));
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.08,.097,.12),front*buckle);
`;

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
const lens=`
  vec3 reflected=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
  float h=reflected.y+.08*sin(reflected.x*18.)+.019*sin(reflected.x*36.);
  outgoingLight=mix(vec3(.142,.036,.009),vec3(.94,.29,.018),smoothstep(-.05,.018,h))
    +vec3(.29,.33,.39)*smoothstep(.14,.8,h)+.34*reflectedLight.directSpecular;
`;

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
  batchTrim(mount.getObjectByName('helmet'));
  batchTrim(mount.getObjectByName('touring-pack'));
  const seen=new Set();
  const arms=mount.getObjectsByProperty('name','upper');
  const shellFabric=arms[0].material.clone();
  shellFabric.onBeforeCompile=arms[0].material.onBeforeCompile;
  for(const arm of arms)arm.material=shellFabric;
  const shell=mount.getObjectByName('shell');
  // Separate the front panel from the sleeves that share its colour.
  const outer=shell.children.find(m=>m.material?.name==='jacket'&&m.geometry.attributes.color);
  const shared=outer.material;
  outer.material=shared.clone();
  outer.material.onBeforeCompile=shared.onBeforeCompile;
  // Pattern-cut coordinates remain stationary while the waist twists.
  outer.geometry.setAttribute('cut',outer.geometry.attributes.position.clone());
  mount.traverse(m=>{
    if(!m.isMesh||seen.has(m.material))return;
    const mat=m.material,visor=mat.color.getHex()===0xd84a04;
    if(mat.color.getHex()===0xfcb12c){m.visible=false;return}
    if(mat.color.getHex()===0x192831)mat.roughness=.91;
    const cloth=m.geometry.attributes.color&&mat.color.getHex()!==0xffffff;
    const jacket=mat.name==='jacket';
    // The hood and rounded joints share the matte finish of the sleeves.
    if(jacket){mat.roughness=.88;mat.metalness=0}
    if(!cloth&&!visor&&!jacket)return;
    seen.add(mat);
    const previous=mat.onBeforeCompile,coat=m===outer,pattern=!!m.geometry.attributes.cut;
    mat.userData.finish=coat?'shell':pattern?'arm':jacket?(cloth?'sleeve':'hood'):visor?'visor':'cloth';
    mat.onBeforeCompile=function(shader,renderer){
      previous.call(this,shader,renderer);
      if(jacket){
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',shellLight+'\n#include <opaque_fragment>');
        if(!cloth)return;
      }
      if(visor){
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',lens+'\n#include <opaque_fragment>');
        return;
      }
      shader.vertexShader=(pattern?'attribute vec3 cut;':'')+'varying vec3 tailor;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ntailor='+(pattern?'cut;':'position;'));
      shader.fragmentShader='varying vec3 tailor;\n'+shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n'+(coat?textile+panel:jacket?sleeve:textile));
    };
  });
  // One mesh per foot. Buckles follow the binding through flex and yaw.
  const metal=new T.MeshStandardMaterial({color:0x87919f,roughness:.43,metalness:.44});
  for(const name of ['ski-boot','binding','shoe']){
    const boots=mount.getObjectsByProperty('name',name);
    if(!boots.length)continue;
    const pieces=[];
    for(let j=0;j<2;j++){
      const y=name==='shoe'?.058:name==='binding'?.165:.149;
      pieces.push(new T.BoxGeometry(.112,.008,.013).translate(0,y+.008*j,-.116+.057*j));
      pieces.push(new T.BoxGeometry(.025,.019,.022).translate(.047,y+.008*j,-.116+.057*j));
    }
    const geometry=mergeGeometries(pieces);
    for(const boot of boots)boot.add(new T.Mesh(geometry,metal));
  }
}
