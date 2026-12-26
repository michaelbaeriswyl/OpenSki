import * as T from 'three';
import {crownLightGLSL} from './crown-light.js';

// One vertical card per survey tree, then small stands beyond the survey.
// Bake the groups from the same spruce as the individual crowns. The
// transparent gutters keep neighbouring groups apart through the mip chain.
function forestAtlas(image){
  const canvas=document.createElement('canvas');
  canvas.width=768;canvas.height=512;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(image,32,16,68,136);
  let seed=572;
  const draw=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let i=1;i<6;i++){
    const x=i%2*384,y=Math.floor(i/2)*160;
    ctx.save();
    ctx.beginPath();ctx.rect(x+6,y+7,372,146);ctx.clip();
    const stems=3+i%3;
    for(let j=0;j<stems;j++){
      const h=68+draw()*68,w=h*(.76+draw()*.27);
      const offset=x+192+(j-(stems-1)*.5)*66+(draw()-.5)*34;
      ctx.save();
      ctx.translate(offset,y+158-draw()*25);
      ctx.scale(draw()<.5?-1:1,1);
      ctx.drawImage(image,-w*.5,-h,w,h);
      ctx.restore();
    }
    ctx.restore();
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  return map;
}

// Map stand centres to 50 m woodland cells. Only estimate forest extent
// from terrain when no land cover was supplied. These trees are scenery.
export function backdrop(land,line,add){
  if(!land.horizon||(!land.woodland50&&line<0))return;
  const y=land.horizon;
  let seed=675;
  const draw=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  const mask=land.woodland50?atob(land.woodland50):null;
  const end=mask?900:901;
  for(let j=300;j<end;j++)for(let i=300;i<end;i++){
    const bit=(j-300)*600+i-300;
    if(mask&&!(mask.charCodeAt(bit>>3)&(1<<(bit&7))))continue;
    const x=i*50-27000,z=j*50-27000;
    const gap=Math.max(Math.abs(x-3000),Math.abs(z-3000))-3000;
    if(gap<50||gap>12000)continue;
    if(gap>4400&&draw()<.75*T.MathUtils.smoothstep(gap,4400,9400))continue;
    if(!mask){
      const k=j*1201+i,h=y[k];
      if(h>line-210)continue;
      const dx=y[k+1]-y[k-1],dz=y[k+1201]-y[k-1201],slope=dx*dx+dz*dz;
      if(slope<99||slope>6800)continue;
      const hollow=y[k-3]+y[k+3]+y[k-3603]+y[k+3603]-4*h;
      const belt=line-425+Math.max(-80,Math.min(80,hollow))+
        54*Math.sin(.004*x+.006*z)+35*Math.sin(.007*x-.003*z);
      if(h>belt+draw()*65||hollow< -50||draw()>.90)continue;
    }
    // Keep the first valley dense. Thin distant stands gradually to
    // avoid a visible density step along the edge of the survey.
    const n=1+Math.floor(2*T.MathUtils.smoothstep(4600-gap,0,2700)+draw());
    for(let m=0;m<n;m++){
      const u=x+(mask?draw()*50:draw()*79-39.5),v=z+(mask?draw()*50:draw()*79-39.5);
      const size=18+draw()*15;
      // At the seam the mesh interpolates across 100 m between
      // the survey and backdrop. Keep out of that transition.
      if(Math.max(Math.abs(u-3000),Math.abs(v-3000))<3100)continue;
      add(u,land.far(u,v),v,-size);
    }
  }
}

export function distantForest(scene,land,profile,sky,horizon,surface,multisampled){
  // One packed attribute per instance. The sign of the height selects
  // a clump or an individual stem in the same shader.
  const bins=new Map();
  let count=0;
  function add(x,y,z,h){
    const id=Math.floor(x/640)+64*Math.floor(z/640);
    let bin=bins.get(id);
    if(!bin){
      bin={box:new T.Box3(),data:[],visible:false,next:false,near:900};
      bins.set(id,bin);
    }
    const {min,max}=bin.box;
    min.x=Math.min(min.x,x-55);max.x=Math.max(max.x,x+55);
    min.z=Math.min(min.z,z-55);max.z=Math.max(max.z,z+55);
    min.y=Math.min(min.y,y-42);max.y=Math.max(max.y,y+64);
    if(h<0)bin.near=260;
    bin.data.push(x,y,z,h);count++;
  }
  for(const t of land.trees)if(t&&t.h>=9)add(t.x,t.y,t.z,t.h);
  backdrop(land,surface.treeLine.value,add);
  if(!count)return ()=>{};
  const cells=Array.from(bins.values());
  for(const b of cells)b.data=new Float32Array(b.data);
  const material=new T.ShaderMaterial({
    // On single-sample screens, blend the same filtered coverage instead
    // of switching an entire pixel on or off as a crown passes through it.
    name:'Distant spruce',alphaToCoverage:multisampled,
    transparent:!multisampled,depthWrite:multisampled,
    uniforms:{atlas:{value:forestAtlas(profile.value.image)},sun:sky.sun,noon:sky.noon,edFir:sky.edFir,
      horizon,relief:surface.relief},
    vertexShader:crownLightGLSL+`
      attribute vec4 tree;
      uniform vec3 sun;
      uniform float noon,edFir;
      uniform sampler2D horizon,relief;
      varying vec2 coord;
      varying mediump vec4 lighting;
      void main(){
        vec2 delta=tree.xz-cameraPosition.xz;
        float d=length(delta);
        bool group=tree.w<0.;
        float fade=(group?smoothstep(260.,650.,d):smoothstep(900.,1100.,d))*(1.-smoothstep(9200.,12000.,d));
        if(fade<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
        float seed=fract(dot(tree.xz,vec2(.073,.057)));
        float h=abs(tree.w);
        vec2 uv=vec2(position.x,-position.y)+.5;
        vec2 pixel;
        float width;
        float shade;
        vec2 gradient=vec2(0.);
        if(group){
          float tile=1.+floor(5.*seed);
          pixel=vec2(mod(tile,2.)*384.,floor(tile*.5)*160.)+vec2(4.,4.)+uv*vec2(376.,152.);
          width=1.26*h;
          vec3 hill=textureLod(relief,(tree.xz+27025.)/60050.,0.).rgb;
          gradient=(hill.rg*255.-128.)/84.;
          shade=hill.b;
        }else{
          pixel=vec2(32.,16.)+uv*vec2(68.,136.);
          width=(.54+.18*seed)*h;
          shade=smoothstep(.0,.055,textureLod(horizon,tree.xz/6000.,0.).r-.009*h);
        }
        coord=vec2(pixel.x/768.,1.-pixel.y/512.);
        vec3 right=vec3(viewMatrix[0].x,0.,viewMatrix[2].x);
        vec3 world=tree.xyz+right*(width*position.x);
        world.y+=h*(position.y*1.17+.37)+dot(gradient,right.xz)*width*position.x;
        gl_Position=projectionMatrix*(viewMatrix*vec4(world,1.));
        float daylight=smoothstep(0.,.035,sun.y);
        float facing=position.x*dot(right,sun);
        float direct=daylight*(1.-shade)*smoothstep(-.07,.75,sun.y+.25*facing);
        vec3 cap=crownLight(direct,daylight*shade,noon,sun.y);
        // Retain a shaded lower crown and variation across individual trees.
        float gain=(.64+.56*position.y)*(.81+.38*seed);
        lighting=vec4(cap*edFir*1.21*gain,fade);
      }`,
    fragmentShader:`
      uniform float noon;
      uniform sampler2D atlas;
      varying vec2 coord;
      varying mediump vec4 lighting;
      void main(){
        // A slightly coarser mip stabilizes subpixel branches. The broad
        // coverage ramp keeps the snow fringe from flashing against the sky.
        mediump vec4 tex=texture2D(atlas,coord,.14);
        mediump float cover=smoothstep(0.,.77,tex.a)*lighting.a;
        if(cover<.045)discard;
        float d=1./gl_FragCoord.w;
        float haze=.014+.49*smoothstep(1550.,9800.,d);
        // The filtered crown combines dark needles and bright snow. Recover
        // the covered area before shading it so the white tips survive at distance.
        mediump float tone=clamp(tex.g/max(.12,tex.a),0.,1.);
        mediump float snow=smoothstep(.085,.61,tone);
        mediump vec3 base=mix(vec3(.035,.058,.085),lighting.rgb*(.17+.72*tone),snow);
        base=mix(base,lighting.rgb*vec3(.53,.65,.78),.155+.46*(1.-cover));
        mediump vec3 color=mix(base,mix(vec3(.26,.30,.42),vec3(.32,.49,.75),noon),haze);
        gl_FragColor=vec4(color,cover);
        #include <colorspace_fragment>
      }`
  });
  // A visibility change moves only the following trees in its batch.
  // Keep the same sort centre and creation order for alpha blending.
  const quad=new T.PlaneGeometry(),batches=[];
  const limit=Math.max(32768,Math.ceil(count/6));
  for(let first=0;first<cells.length;){
    let end=first,capacity=0;
    do{
      capacity+=cells[end++].data.length;
    }while(end<cells.length&&capacity<4*limit);
    const geometry=new T.InstancedBufferGeometry();
    geometry.setIndex(quad.index);
    geometry.setAttribute('position',quad.attributes.position);
    const trees=new T.InstancedBufferAttribute(new Float32Array(capacity),4).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('tree',trees);
    const mesh=new T.Mesh(geometry,material);
    mesh.name='Distant forest';mesh.frustumCulled=false;
    mesh.renderOrder=multisampled?3:-1;
    mesh.visible=false;scene.add(mesh);
    batches.push({first,end,trees,mesh,geometry});
    first=end;
  }
  function upload({first,end,trees,mesh,geometry}){
    let start=0,n=0,changed=false;
    for(let i=first;i<end;i++){
      const bin=cells[i];
      if(bin.visible!==bin.next){changed=true;bin.visible=bin.next;}
      if(!bin.visible)continue;
      if(changed)trees.array.set(bin.data,n);
      else start+=bin.data.length;
      n+=bin.data.length;
    }
    geometry.instanceCount=n/4;
    mesh.visible=n>0;
    if(n>start){
      // Preserve a pending upload if the renderer skipped the last frame.
      if(trees.updateRanges.length)start=Math.min(start,trees.updateRanges[0].start);
      trees.clearUpdateRanges();
      trees.addUpdateRange(start,n-start);
      trees.needsUpdate=true;
    }
  }
  // A padded view lets small steering and camera movements reuse the
  // packed buffer. Scale the angular allowance with cell distance.
  const seen=new T.Frustum(),last=new T.Vector3(Infinity,0,0);
  return (frustum,camera)=>{
    if(last.distanceToSquared(camera)<144&&frustum.planes.every((plane,i)=>
      plane.normal.distanceToSquared(seen.planes[i].normal)<.007**2))return;
    last.copy(camera);seen.copy(frustum);
    // Include every cell that can enter view before the next update. Keep a
    // small extra strip at its edges to group nearby cell changes into
    // one upload, including on a reversal. No change to draw order.
    const margin=64;
    let refresh=false;
    for(const bin of cells){
      const {min,max}=bin.box;
      const dx=Math.max(camera.x-min.x,max.x-camera.x);
      const dy=Math.max(camera.y-min.y,max.y-camera.y);
      const dz=Math.max(camera.z-min.z,max.z-camera.z);
      // Plane normals can move by .007. The farthest corner bounds
      // their dot product error. Allow 12 m of camera travel plus
      // headroom for the tilted stand cards and projection rounding.
      const pad=32+.007*Math.sqrt(dx*dx+dy*dy+dz*dz);
      let gap=bin.box.distanceToPoint(camera)-12100;
      if(gap<2*margin)for(let i=0;i<6;i++){
        const {normal:p,constant}=frustum.planes[i];
        const d=p.x*(p.x>0?max.x:min.x)+p.y*(p.y>0?max.y:min.y)+p.z*(p.z>0?max.z:min.z)+constant;
        gap=Math.max(gap,-d-pad);
        if(gap>2*margin)break;
      }
      if(dx*dx+dz*dz<bin.near*bin.near)gap=Infinity;
      bin.next=gap<=margin;
      if(bin.visible?gap>2*margin:gap<=0)refresh=true;
    }
    if(refresh)for(const batch of batches)upload(batch);
  };
}
