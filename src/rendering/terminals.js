import {reflectedAlps,riderGlass} from './glass.js';
import {settings} from './look.js';
import {castStructure} from './structure-shadows.js';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {liftLayout} from '../world/lifts.js';
import {contains} from '../world/footprint.js';

// Each side of the return deck needs a load path into a real roof
// facet. Some mapped terminals extend well past the edge of a roof.
function footings(faces,origin,local){
  const triangles=faces.map(face=>face.map(([x,z,y])=>
    new T.Vector3(x,y,z).sub(origin).applyMatrix4(local)));
  const hit=new T.Vector3(),ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0));
  const feet=[];
  for(const side of [-1,1]){
    const hits=[];
    for(let i=-14;i<=14;i++){
      ray.origin.set(1.18*side,20,i*.25);
      let high=-Infinity;
      for(const tri of triangles){
        if(ray.intersectTriangle(...tri,false,hit))high=Math.max(high,hit.y);
      }
      if(Number.isFinite(high))hits.push({x:ray.origin.x,z:ray.origin.z,y:high});
    }
    if(hits.length){
      const inset=Math.floor(hits.length/5);
      feet.push(hits[inset],hits[hits.length-1-inset]);
    }
  }
  return feet;
}

// A lift alignment by itself does not imply a building. Only dress endpoints
// that coincide with a surveyed roof. The machinery is illustrative.
export function stationSites(land){
  const sites=new Map(),{lines}=liftLayout(land);
  for(const {points,name} of land.lifts){
    for(const upper of [false,true]){
      const [x,z]=points.at(upper?-1:0),[nx,nz]=points.at(upper?-2:1);
      const id=land.roofs.findIndex(({rings})=>contains(rings,x,z,1));
      if(id<0)continue;
      const y=land.height(x,z);
      const angle=Math.atan2(nx-x,nz-z);
      // Pick a sampled cable joint beyond the roof edge. Keep the seat
      // clear of the snow and the existing collision envelope.
      const local=new T.Matrix4().makeRotationY(-angle);
      const origin=new T.Vector3(x,y,z);
      let grip;
      for(const vertex of lines){
        const p=vertex.clone().sub(origin).applyMatrix4(local);
        if(p.z<12||p.z>42||Math.abs(p.x-2.7)>.44||vertex.y-land.height(vertex.x,vertex.z)<7)continue;
        if(points.some(([u,v])=>Math.hypot(u-vertex.x,v-vertex.z)<4.8))continue;
        if(land.roofs.some(({rings})=>contains(rings,vertex.x,vertex.z,1.9)))continue;
        if(!grip||Math.abs(p.z-15)<Math.abs(grip.z-15))grip=p;
      }
      const feet=footings(land.roofs[id].faces,origin,local);
      sites.set(id,{name,upper,x,y,z,angle,grip,feet,roof:land.buildings[id][5]-y});
    }
  }
  return sites;
}

// Local +Z faces the next support. The hauls pass through the roller
// crowns at +/-2.7 m and wrap around a horizontal wheel at the last roller.
export function terminal(site,sky,strip){
  const {x,y,z,angle,upper,name,roof}=site;
  const parts=[],steel=0x56616b,iron=0x26323d,snow=0xe7eef5,glass=0x355467;
  // Keep the carrier and lower terminals on their existing finishes.
  let housing=upper;
  const add=(g,color,a,b,c)=>{
    g.translate(a,b,c);
    const rgb=new T.Color(color),count=g.attributes.position.count;
    const tint=new T.BufferAttribute(new Float32Array(3*count),3);
    for(let i=0;i<count;i++)tint.setXYZ(i,rgb.r,rgb.g,rgb.b);
    g.setAttribute('color',tint);
    // Per-piece finish, independent of the tint and the shared draw.
    const kind=color===glass||color===0x456277?(housing?4:2):
      color===steel||color===iron?(housing?3:1):color===0xe89832?5:0;
    g.setAttribute('finishKind',new T.Uint8BufferAttribute(new Uint8Array(count).fill(kind),1));
    parts.push(g);
  };
  const box=(color,a,b,c,w,h,d)=>add(new T.BoxGeometry(w,h,d),color,a,b,c);
  const length=upper?12:16;
  // Raised cap with rolled side cheeks and a shallow snow load.
  box(iron,0,12.02,0,7.45,.38,length);
  box(snow,0,12.31,0,7.48,.24,length+.08);
  for(const side of [-1,1]){
    add(new T.BoxGeometry(.75,.19,length).rotateZ(-side*.67),steel,side*3.94,11.84,0);
    box(iron,side*4.18,11.1,0,.13,1.05,length);
    box(steel,side*4.18,10.49,0,.23,.22,length);
    const count=upper?9:12;
    for(let i=0;i<count;i++){
      const bay=length/count;
      box(i%2?glass:0x456277,side*4.25,11.14,(i+.5)*bay-length/2,.04,.88,bay-.085);
    }
    box(steel,side*1.18,(roof+11)/2,0,.38,12-roof,3.6);
    box(iron,side*1.18,10.23,0,.62,.3,length);
    for(const u of [-1,1]){
      box(0xffca79,side*1.18,10.05,u*(length/2-.5),.32,.09,.62);
      box(iron,side*1.18,(roof+10)/2,u*1.55,.55,10.5-roof,.36);
    }
  }
  add(new T.TorusGeometry(2.7,.135,6,32).rotateX(Math.PI/2),0xbc4928,0,11.25,-.745);
  for(let i=0;i<5;i++)add(new T.BoxGeometry(5.32,.17,.15).rotateY(i*Math.PI/5),steel,0,11.25,-.745);
  add(new T.CylinderGeometry(.45,.45,1.05,12),iron,0,11.35,-.745);
  // Service walkway under the wheel, guardrails and a contrasting edge.
  const deck=length-1;
  box(steel,0,roof+.14,0,7.75,.28,deck);
  box(snow,0,roof+.31,0,7.74,.1,deck);
  box(iron,0,roof-.19,0,4.1,.4,deck-.1);
  for(const foot of site.feet){
    const bottom=foot.y-.24;
    // Precast pier, with a steel bearing just below the deck.
    box(0x98938b,foot.x,(roof+bottom)/2,foot.z,.62,roof-bottom,.53);
    box(steel,foot.x,roof-.09,foot.z,.86,.16,.78);
  }
  // Connect the lift head to the upper floor with a glazed service core.
  box(iron,0,(roof+10.16)/2,0,3,10.16-roof,deck*.61);
  for(let i=-2;i<=2;i++){
    for(const side of [-1,1]){
      box(i===1?0x456277:glass,side*1.52,(roof+10.24)/2,i*deck*.118,.06,9.32-roof,deck*.11);
    }
  }
  for(const side of [-1,1]){
    // Continue the glass across the exposed ends of the service core.
    if(upper&&roof<8.7)for(const offset of [-.71,.71])
      box(glass,offset,(roof+10.24)/2,side*(deck*.305+.02),1.34,9.32-roof,.06);
    for(let i=-4;i<=4;i++)box(steel,side*3.79,roof+.83,deck*i/8,.08,1.16,.08);
    for(const k of [-1,1]){
      box(steel,side*3.79,(roof+10.5)/2,k*(deck/2-.64),.18,10.5-roof,.23);
      box(steel,side*2.46,roof-.34,k*deck*.32,2.5,.49,.23);
    }
    for(const h of [.79,1.38])box(steel,side*3.79,roof+h,0,.08,.07,deck);
    box(upper?0xe89832:0xc44725,side*3.86,roof+.17,0,.12,.17,deck);
  }
  if(site.grip){
    housing=false;
    const {x:a,y:b,z:c}=site.grip;
    box(steel,a,b,c,.25,.23,.52);
    box(iron,a,b-1.02,c,.11,2.02,.12);
    box(steel,a,b-2,c,2.54,.12,.13);
    for(const sign of [-1,1]){
      box(steel,a+sign*1.22,b-2.72,c,.095,1.55,.1);
      box(iron,a+sign*1.22,b-3.4,c,.12,.18,.83);
    }
    for(const i of [-1.5,-.5,.5,1.5]){
      box(iron,a+i*.59,b-3.4,c,.56,.15,.73);
      box(glass,a+i*.59,b-3.01,c-.29,.56,.65,.12);
    }
    box(steel,a,b-2.87,c+.32,2.54,.075,.075);
  }
  const mesh=new T.Mesh(mergeGeometries(parts),new T.MeshStandardMaterial({vertexColors:true,metalness:.18,roughness:.48}));
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.alpineStrip={value:strip.tex};
    shader.uniforms.stripCount={value:strip.rows};
    shader.uniforms.stripRow={value:site.glassRow};
    shader.uniforms.glassSun=sky.sun;
    shader.uniforms.glassNoon=sky.noon;
    shader.uniforms.glassAmount=sky.edGlass;
    // Both lift heads share one program. Only their finish controls differ.
    shader.uniforms.edStationFinish=upper
      ? sky?.edStationFinish??{value:settings.stationFinish??1}
      : sky?.edBaseWet??{value:settings.baseWet??1};
    shader.vertexShader='attribute float finishKind; varying vec3 panel;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n panel=vec3(uv,finishKind);');
    shader.fragmentShader=reflectedAlps+riderGlass(shader,sky)+'uniform vec3 glassSun; uniform float glassNoon,stripRow,glassAmount; varying vec3 panel; uniform float edStationFinish;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        float polish=edStationFinish*(1.-smoothstep(50.,126.,length(vViewPosition)));
        roughnessFactor-=polish*(panel.z>2.5?.22:min(.115,.076*panel.z));
      `).replace('#include <opaque_fragment>',`
        // The strip of windows under the return hood catches a broad
        // snow reflection. Recess the perimeter behind the metal seals.
        if(panel.z>.5 && panel.z<1.5){
          vec3 reflectedRay=reflect(-normalize(vViewPosition),normal);
          float horizon=smoothstep(-.18,.28,dot(reflectedRay,viewMatrix[1].xyz));
          outgoingLight+=polish*(mix(vec3(.076,.084,.098),vec3(.012,.031,.065),horizon)-.14*outgoingLight);
        }
        if(panel.z>2.5 && polish>0.){
          // The upper wall sits well above eye level. Cant the glazing
          // toward the piste so its reflection crosses the local skyline.
          vec3 look=normalize(vViewPosition);
          vec3 n=normal*mat3(viewMatrix);
          vec3 ray=reflect(-look,normal)*mat3(viewMatrix);
          float grazing=1.-saturate(dot(look,normal));
          float rim=grazing*grazing;
          if(panel.z>3.5 && panel.z<4.5){
            vec2 inset=min(panel.xy,1.-panel.xy);
            float edge=min(inset.x,inset.y);
            float seal=smoothstep(.012,.068,edge);
            ray.y-=(1.-abs(n.y))*(.14+.012*(panel.y-.5)+.008*(1.-seal));
            ray=normalize(ray);
            vec3 scene=alpineGlass(ray,stripRow,glassSun,glassNoon,.005);
            scene=riderGlass(scene,cameraPosition-vViewPosition*mat3(viewMatrix),ray);
            vec3 pane=mix(outgoingLight*.35,scene*vec3(.72,.87,1.),.42+.40*rim);
            outgoingLight=mix(outgoingLight,pane*(.36+.64*seal),saturate(glassAmount*polish));
          }else{
            // Broad reflections on coated steel and a softer sheen on paint.
            vec3 scene=alpineGlass(ray,stripRow,glassSun,glassNoon,.005);
            float coat=panel.z>4.5?.09:.07+.68*diffuseColor.g;
            outgoingLight=mix(outgoingLight,scene,saturate(polish*(coat+.18*rim)));
          }
        }else if(panel.z>1.5 && panel.z<2.5){
          vec3 look=normalize(vViewPosition);
          vec3 ray=reflect(-look,normal)*mat3(viewMatrix);
          float grazing=1.-saturate(dot(look,normal));
          vec2 inset=min(panel.xy,1.-panel.xy);
          float seal=smoothstep(.0,.11,min(inset.x,inset.y));
          vec3 reflected=alpineGlass(ray,stripRow,glassSun,glassNoon);
          reflected=riderGlass(reflected,cameraPosition-vViewPosition*mat3(viewMatrix),ray);
          float fresnel=.19+.42*pow(grazing,5.);
          vec3 glazed=mix(.62*outgoingLight,reflected*vec3(.60,.82,.99),fresnel);
          outgoingLight=mix(outgoingLight,glazed*(.65+.35*seal),saturate(glassAmount*polish));
        }
        #include <opaque_fragment>`);
  };
  mesh.position.set(x,y,z);mesh.rotation.y=angle;
  mesh.name=name+(upper?' upper terminal':' lower terminal');
  castStructure(mesh);
  return mesh;
}
