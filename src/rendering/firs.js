import {winterTexture,winterCrown} from './winter-spruce.js';
import {branchPowder} from './branch-powder.js';
import {powderLightGLSL} from './water.js';
import {rootRadius,crownScale} from '../world/spruce.js';
import {bark} from './detail.js';
import * as T from 'three';
// Four profiles of pendulous needle sprays. Build dark twigs first so
// intermittent snow pockets shade the needles immediately beneath them.
function sprigs(){
  const drift=1;
  const atlas=document.createElement('canvas');
  // Draw in the original logical units at double density. This keeps
  // branch attachment points unchanged and gives fine needles more samples.
  atlas.width=2048;atlas.height=1024;
  const ctx=atlas.getContext('2d');
  ctx.scale(2,2);
  let seed=200;
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  function line(x,y,u,v,w,c){
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);
    ctx.strokeStyle=c;ctx.lineWidth=w;ctx.stroke();
  }
  ctx.lineCap='round';
  for(let i=0;i<4;i++){
    ctx.save();ctx.translate(i%2*512,i>1?256:0);
    ctx.beginPath();ctx.rect(0,0,512,256);ctx.clip();
    // Keep the painted stem endpoints fixed, but let loaded boughs bow
    // and bare twigs turn upwards at the tip.
    const spine=t=>79+53*t+(18+i*6+6*Math.sin(8*t+i))*Math.sin(Math.PI*t);
    const snow=[];
    for(let j=0;j<45;j++){
      const t=j/45,x=5+422*t,y=spine(t),r=1-.56*t;
      line(x,y,x+11,spine(t+1/45),8*r,'#382f2c');
      const top=j%2===0;
      const X=x+(38+65*rand())*r,Y=y+(top?rand()*54-41:25+rand()*97)*r;
      line(x,y,X,Y,5*r,'#192d26');
      for(let k=0;k<17;k++){
        const u=rand(),a=x+u*(X-x),b=y+u*(Y-y);
        const c=a+r*(rand()*30+3),d=b+r*(rand()*44-9);
        line(a,b,c,d,3*r,'#283f37');
        // Keep the deep spine dark and let scattered needles catch
        // more skylight. Preserve the original alpha and snow shelves.
        for(let m=0;m<9;m++){
          const f=rand(),px=a+f*(c-a),py=b+f*(d-b);
          line(px,py,px+r*(rand()*15-4),py+r*(rand()*15-1),(1.24+.52*(1-f))*1.6,rand()<.6?'#314844':'#567268');
        }
      }
      if(rand()<(top?.89:.29)-i*.045)snow.push({x,y,X,Y,r:r*(.6+.53*rand())});
    }
    // Soften the green sprays before adding the sharper snow shelves.
    // The canvas clip keeps the four profiles independent.
    ctx.save();ctx.filter='blur(3.4px)';
    const ox=i%2*1024,oy=i>1?512:0;
    ctx.drawImage(atlas,ox,oy,1024,512,0,0,512,256);
    ctx.restore();
    for(const {x,y,X,Y,r} of snow){
      // Taper irregular snow shelves towards the tips. A common gradient
      // follows the whole twig so individual brush stamps disappear.
      const dx=X-x,dy=Y-y,len=Math.hypot(dx,dy),nx=-dy/len,ny=dx/len;
      const crest=(22+7*drift)*r;
      const col=ctx.createLinearGradient(x-crest*nx,y-crest*ny,x+9*r*nx,y+9*r*ny);
      col.addColorStop(0,'#fffcf6');col.addColorStop(.4,'#e3edf7');
      col.addColorStop(.82,'#9faec9');col.addColorStop(1,'#526580');
      const hanging=Math.max(0,dy/len);
      const bend=dy*drift*hanging*.18*Math.sin(x*.97+y);
      let load=.95;
      for(let k=0;k<26;k++){
        const t=k/26;
        load=.76*load+.24*(.32+1.32*rand());
        // Broader caps hang over the fans of needles. Keep the same
        // shelf positions and seeded gaps, including the dark undersides.
        const w=17.2*r*(1-.55*t)*load*(.93+.17*Math.sin(x*.21+9*t));
        const a=x+t*dx;
        // Only the hanging tips bend. Each twig carries its own load.
        const b=y+t*dy-4+bend*t*t;
        // Accumulate upwards, leaving the heavy green fringe hanging
        // underneath. Hold the lower edge still and round each loaded tip.
        const depth=drift*Math.max(0,1-a/425)*(51+10*Math.cos(a*.048+2*i)+5*Math.sin(a*.085+i));
        const cap=Math.max(0,Math.min(depth*(1-.56*hanging*t),b-w*1.5-3));
        ctx.fillStyle=col;ctx.beginPath();
        ctx.ellipse(a,b-w*.32-cap*.5,Math.min(w*1.38+cap*.42,a-1,511-a),w*1.18+cap*.5,0,0,Math.PI*2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  const tex=new T.CanvasTexture(atlas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  return tex;
}



// Bake the same snow-covered branches used by the close trees into a
// distant silhouette. Draw inward-facing boughs over the trunk as well.
function silhouette(branch,random){
  const c=document.createElement('canvas');c.width=384;c.height=768;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#372e2b';ctx.fillRect(187,24,10,744);
  // Project six sprays per whorl. Inward sprays cover the trunk and
  // droop farther than side-facing boughs. Keep the original 144 draws.
  for(let i=0;i<24;i++){
    const f=i/24,y=595-585*f+6*Math.sin(i*2.13);
    for(let j=0;j<6;j++){
      const side=j%2?1:-1,front=j>>1;
      const bend=Math.sin(i*1.4+side*2.7);
      const reach=(171-143*f)*(.72+random()*.46)*(.98+.11*bend);
      ctx.save();ctx.translate(192-side*4,y+random()*22+side*7);
      ctx.scale(side*(1.-front*.16),1);
      ctx.rotate(random()*.32+.035+.115*bend-.14*f+front*.13);
      const tile=(i+j+front)%4;
      ctx.drawImage(branch,tile%2*1024,tile>1?512:0,1024,512,0,-reach*.245,reach,reach*.64);
      ctx.restore();
    }
  }
  const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;return tex;
}

export function crown(random,sideSprays=false){
  const pos=[],uv=[],index=[],col=[],roots=[],tips=[];
  for(let j=0;j<20;j++){
    const f=j/20,theta=random()*6;
    const level=.182+.80*f+.006*Math.sin(2.2*j);
    for(let b=0;b<9;b++){
      const a=theta+(b+random()*.4)*Math.PI*2/9;
      const dx=Math.cos(a),dz=Math.sin(a);
      // Sheltered sectors retain long sprays. Mix dominant boughs with
      // shorter shoots in the gaps between tiers.
      const exposure=Math.cos(a+f*3.7);
      const width=(.184-.157*f)*(.67+random()*.58)*(.99+.16*exposure)
        *(1.+.085*Math.sin(Math.PI*f)+.055*Math.sin(3*a+theta));
      const y=level+random()*.038+.014*Math.sin(3*a+j);
      const drop=width*(.23+random()*.29-.19*f+.08*exposure);
      const light=.36+.46*f+random()*.29-.14*dx-.08*dz;
      // Pivot where the painted stem meets the trunk. Alternate the
      // inclination so a whole whorl never turns edge-on at once.
      const roll=.67+.32*Math.sin(theta+b*2.4);
      // Fade against the painted spine (5 to 427 px). The remaining
      // width carries the sprays of needles beyond that spine.
      const tip=width*422/512;
      // Two pairs of short sprays emerge from each long bough. Reuse the
      // parent segment for the camera fade and per-tree branch variations.
      if(sideSprays){
        for(let q=0;q<4;q++){
          const along=q<2?.28:.70;
          const angle=a+(q%2?1:-1)*(1.19+.21*Math.sin(a*4+j));
          const side=width*.49,start=pos.length/3;
          for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
            const rise=(v-.59)*side*.89,len=side*(u-.06);
            pos.push(dx*tip*along+Math.cos(angle)*len,y-drop*along-.38*len+rise+.022*width,
              dz*tip*along+Math.sin(angle)*len);
            const variant=(j+b+q)%4;
            uv.push((variant%2+u)*.5,((variant>>1)+v)*.5);
            const shade=light*(.36+.37*u+.4*v);
            col.push(shade*.88,shade*.96,shade);
            roots.push(0,y,0);tips.push(dx*tip,y-drop,dz*tip);
          }
          index.push(start,start+1,start+2,start+2,start+3,start);
        }
        continue;
      }
      const first=pos.length/3;
      for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
        roots.push(0,y,0);tips.push(dx*tip,y-drop,dz*tip);
        const reach=(u*512-5)/422;
        const offset=(v-(1-(79+53*reach)/256))*width*.82;
        const cross=offset*Math.sin(roll);
        const span=width*(u-5/512);
        pos.push(dx*span-dz*cross,y-drop*reach+offset*Math.cos(roll),dz*span+dx*cross);
        const variant=(j+3*b+(exposure>0?1:0))%4;
        uv.push((variant%2+u)*.5,((variant>>1)+v)*.5);
        const shade=light*(.22+.47*u+.46*v);
        col.push(shade*.88,shade*.96,shade);
      }
      index.push(first,first+1,first+2,first+2,first+3,first);
    }
  }
  const g=new T.BufferGeometry();
  for(const [key,data,n] of [['position',pos,3],['uv',uv,2],['color',col,3],['twigRoot',roots,3],['twigTip',tips,3]])
    g.setAttribute(key,new T.Float32BufferAttribute(data,n));
  g.setIndex(index);g.computeVertexNormals();
  const layer=new Float32Array(pos.length/3);
  if(sideSprays)layer.fill(1);
  g.setAttribute("sideSpray",new T.BufferAttribute(layer,1));
  return g;
}

// Two vertical silhouettes disappear directly beneath a pilot. An
// overhead crown shares their draw call and fades in as the view steepens.
// Keep the separate vertical texture for the sunlight and shadow probes.
function cards(side,branch){
  const canvas=document.createElement('canvas');
  canvas.width=384;canvas.height=1152;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(side,0,0);
  ctx.translate(192,960);
  for(let j=0;j<8;j++)for(let k=0;k<10;k++){
    const tile=(k+3*j)%4;
    const size=(170-17*j)*(.9+.15*Math.sin(17*k+5*j));
    ctx.save();
    ctx.rotate(k*Math.PI/5+2.4*j+.13*Math.sin(j*4+k));
    ctx.drawImage(branch,tile%2*1024,tile>1?512:0,1024,512,-6,-size*.22,size,size*.49);
    ctx.restore();
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const geometry=new T.BufferGeometry();
  const position=[],uv=[],index=[];
  for(let side=0;side<3;side++){
    for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
      const x=u-.5,y=v-.5;
      if(side===0)position.push(x,y,0);
      if(side===1)position.push(0,y,x);
      if(side===2)position.push(x,0,y);
      uv.push(u,side===2?v/3:(1+2*v)/3);
    }
    const i=4*side;
    index.push(i,i+1,i+2,i+2,i+3,i);
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(index);
  return {geometry,map};
}

// One matrix and tint per stem. Only repack on subcell visibility changes.
function cardVisibility(mesh,list){
  const bins=new Map();
  for(const [i,t] of list.entries()){
    const key=Math.floor(t.x/80)+75*Math.floor(t.z/80);
    if(!bins.has(key))bins.set(key,{box:new T.Box3(),indices:[]});
    // Include rotated corners of the horizontal card in aerial views.
    const {box,indices}=bins.get(key),r=.235*Math.SQRT2*t.h*t.width+.02;
    box.min.min(new T.Vector3(t.x-r,t.y-.1*t.h-.02,t.z-r));
    box.max.max(new T.Vector3(t.x+r,t.y+t.h+.02,t.z+r));
    indices.push(i);
  }
  const matrices=mesh.instanceMatrix,colors=mesh.instanceColor;
  // Pack once in bin order so a visibility change copies whole spans.
  const frames=new Float32Array(matrices.array.length),tints=new Float32Array(colors.array.length);
  let offset=0;
  for(const bin of bins.values()){
    const begin=offset;
    for(const i of bin.indices){
      frames.set(matrices.array.subarray(i*16,i*16+16),offset*16);
      tints.set(colors.array.subarray(i*3,i*3+3),offset*3);
      offset++;
    }
    bin.matrices=frames.subarray(begin*16,offset*16);
    bin.colors=tints.subarray(begin*3,offset*3);
    bin.count=offset-begin;
    bin.indices=null;
  }
  mesh.frustumCulled=false;
  return (frustum,camera)=>{
    let dirty=false;
    for(const bin of bins.values()){
      const show=frustum.intersectsBox(bin.box)&&Math.max(0,bin.box.min.x-camera.x,camera.x-bin.box.max.x)**2+
        Math.max(0,bin.box.min.z-camera.z,camera.z-bin.box.max.z)**2<1801**2;
      if(show!==bin.show){bin.show=show;dirty=true}
    }
    if(!dirty)return;
    let n=0;
    for(const b of bins.values())if(b.show){
      matrices.array.set(b.matrices,16*n);
      colors.array.set(b.colors,3*n);
      n+=b.count;
    }
    mesh.count=n;
    for(const attr of [matrices,colors]){
      attr.clearUpdateRanges();
      if(n){attr.addUpdateRange(0,mesh.count*attr.itemSize);attr.needsUpdate=true}
    }
  };
}

// The instance is centred at .43 h, scaled by 1.05 h. Keep the
// stem vertical and widen the lowest few percent at the snow line.
function firTrunk(){
  const rings=[[rootRadius,-.5],[rootRadius,-.41],[.0129,-.38],[.0118,-.34],[.002,.5]];
  const stem=new T.LatheGeometry(rings.map(([r,y])=>new T.Vector2(r,y)),13);
  const {uv,position}=stem.attributes;
  // Preserve the grain scale despite the denser rings at the base.
  for(let i=0;i<uv.count;i++)uv.setY(i,.5+position.getY(i));
  return stem;
}

// Use the bark's existing bump normals and physical sun reflection.
// The raised plates catch the light while the dark fissures stay rough.
function wetBark(sky,horizon){
  const mat=bark();
  if(!sky||!horizon)return mat;
  const fade=mat.onBeforeCompile,key=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>key+'-wet-bark';
  mat.onBeforeCompile=(shader,renderer)=>{
    fade.call(mat,shader,renderer);
    Object.assign(shader.uniforms,{edBarkWet:sky.edBarkWet,barkSun:sky.sun,barkHorizon:horizon});
    shader.vertexShader=`
      uniform float edBarkWet;
      uniform vec3 barkSun;
      uniform sampler2D barkHorizon;
      varying vec2 barkLight;
    `+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      float block=textureLod(barkHorizon,instanceMatrix[3].xz/6000.,0.).r*63.75;
      float height=max(0.,instanceMatrix[1].y*(position.y+.43/1.05));
      float wet=edBarkWet*smoothstep(-.04,.09,barkSun.y)*(1.-smoothstep(17.,55.,length(mvPosition.xyz)));
      barkLight=vec2(wet,wet*(1.-smoothstep(0.,2.5,block-height)));
    `);
    shader.fragmentShader='varying vec2 barkLight;\n'+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      float plate=smoothstep(.018,.16,diffuseColor.r);
      roughnessFactor=max(.31,roughnessFactor-barkLight.y*(.27+.34*plate));
      diffuseColor.rgb*=1.-.27*barkLight.x;
    `).replace('#include <opaque_fragment>',`
      float edge=1.-saturate(dot(geometryViewDir,normal));
      outgoingLight+=vec3(.055,.083,.126)*barkLight.x*(.17+.83*plate)*(.10+edge*edge);
      #include <opaque_fragment>`);
  };
  return mat;
}

// Share sun and sky exposure between needles and snow. Use the
// mountain horizon (the local horizon would include the stem itself).
function lightCrown(shader,sky,horizon,near){
  Object.assign(shader.uniforms,{edFirFinish:sky.edFirFinish,edFir:sky.edFir,edPine:sky.edPine,firSun:sky.sun,firNoon:sky.noon,firHorizon:horizon,firShelter:sky.skyLoss});
  const film=near?'varying vec4 wetBough;\n':'';
  shader.vertexShader=film+powderLightGLSL+`
    uniform vec3 firSun;uniform float edFir,edPine,edFirFinish;
    uniform float firNoon;
    uniform sampler2D firHorizon,firShelter;
    varying vec3 capLight; varying vec4 canopyLight;
  `+shader.vertexShader.replace('#include <project_vertex>',`
    float obstruction=textureLod(firHorizon,centre.xz/6000.,0.).r*63.75;
    // Near stems start .4 m below ground. Cards are centered .45 h
    // above it with vertical scale 1.1 h.
    float height=${near?'instanceMatrix[1].y*transformed.y-.4':'instanceMatrix[1].y*(position.y+.45/1.1)'};
    float daylight=smoothstep(0.,.035,firSun.y)*(1.-smoothstep(0.,2.5,obstruction-max(0.,height)));
    vec2 side=(mat3(instanceMatrix)*transformed).xz;
    float facing=dot(side,firSun.xz)/max(.01,.19*instanceMatrix[1].y);
    float direct=daylight*smoothstep(-.07,.75,firSun.y+.17*clamp(facing,-1.,1.));
    // Share the powder's skylight, noon grade and terrain shadow.
    float blocked=smoothstep(0.,.035,firSun.y)-daylight;
    vec3 snow=powderLight(1.,direct);
    snow+=vec3(.044,.042,.033)*(1.-smoothstep(.42,.81,snow.g));
    snow*=1.+.32*(1.-smoothstep(0.,.035,firSun.y))-.07*blocked;
    snow=mix(snow,snow*vec3(.86,.99,1.06)+vec3(.04,.065,.072),firNoon);
    snow*=1.-vec3(.272,.248,.217)*blocked;
    snow*=1.-.113*firNoon*(1.-smoothstep(.83,1.24,snow.g));
    vec3 bright=max(snow-.78,vec3(0.));
    capLight=snow-firNoon*bright*bright/(bright+.19);
    // The capped branches receive less skylight inside a shaded stand.
    // Attenuate the material's reflection along with the diffuse return.
    capLight*=mix(vec3(1.),vec3(1.07,1.,.913),direct);
    capLight*=1.-blocked*(vec3(.166,.21,.285)+.066*(1.-firNoon));
    // A branch near the crown or the outer edge sees more sky. Estimate
    // exposure once per vertex in tree space. Use the same sun as the snow.
    vec2 radial=side/instanceMatrix[1].y;
    float radius=length(radial);
    float level=clamp(height/instanceMatrix[1].y,0.,1.);
    float projected=dot(radial,firSun.xz);
    float toward=projected/max(radius,.02);
    // A distant card spans the entire tree. Use the mean radius of
    // its branches rather than lighting the full width like a tip.
    ${near?'':'radius*=.47; projected*=.47;'}
    float sunAccess=clamp(9.08*radius+level*(2.26-.34*level)-1.5+7.67*projected,0.,.9);
    float openSky=clamp(6.23*radius+level*(1.07+.26*level)-.81,0.,.9);
    float aboveSnow=clamp(3.72*radius+level*(.72+.115*level)-.43+2.42*max(.32-level,0.),0.,.9);
    float beam=daylight*sunAccess*(.46+.54*smoothstep(-.68,.52,toward));
    // Muted blue spruce in open shade, a warmer needle edge in sun.
    vec3 ambient=vec3(.194,.238,.26)+vec3(.214,.26,.298)*openSky+vec3(.158,.17,.173)*aboveSnow;
    vec3 key=mix(vec3(.97,.73,.60),vec3(.57,.57,.48),firNoon);
    float stand=textureLod(firShelter,centre.xz/6000.,0.).r*(1.-level*.84);
    vec3 needleLight=ambient*(1.-.64*stand)+beam*key;
    // A thin spray transmits a little warm light against the sun.
    vec3 sightLine=centre-cameraPosition;
    float rangeToTree=length(sightLine);
    float through=smoothstep(.54,.985,dot(sightLine,firSun)/max(.01,rangeToTree));
    float transmit=through*daylight*openSky*(.4+.6*sunAccess);
    needleLight+=vec3(.78,.62,.46)*transmit;
    float closeTree=1.-smoothstep(130.,550.,rangeToTree);
    float weight=smoothstep(0.,.055,firSun.y)*closeTree;
    // Sunlit rims and cooler creases on the snow. Keep the distant
    // silhouette close to the value of the detailed crown.
    vec3 shelter=vec3(.67,.72,.80)+.29*openSky+vec3(.15,.11,.075)*beam;
    shelter+=vec3(.12,.064,.035)*transmit*(1.-.65*firNoon);
    capLight*=mix(vec3(1.),shelter,weight)*(1.-.36*stand*(1.-beam));
    ${near?`
    // Resolve a clear coat on the individual lobes below. A branch's
    // facing and sky access vary smoothly over the supporting cards.
    vec3 lookFir=cameraPosition-(instanceMatrix*vec4(transformed,1.)).xyz;
    lookFir*=inversesqrt(max(.001,dot(lookFir,lookFir)));
    vec3 halfFir=firSun+lookFir;
    halfFir*=inversesqrt(max(.001,dot(halfFir,halfFir)));
    vec3 boughNormal=normalize(vec3(radial.x,.122,radial.y));
    float rimFir=1.-clamp(dot(boughNormal,lookFir),0.,1.);
    float slopeFir=dot(boughNormal,halfFir);
    float sunFilm=daylight*(.12+.88*sunAccess)*(.22+.78*smoothstep(.06,.91,slopeFir));
    float skyFilm=(.28+.72*openSky)*(.28+.72*rimFir)*(1.-.69*stand);
    float wetFir=edFirFinish*(1.-smoothstep(29.,82.,rangeToTree))*smoothstep(-.04,.09,firSun.y);
    // The baked crest tops out at about .72 in linear green.
    float crest=clamp(.49+.19*halfFir.y-.095*lookFir.y+.055*slopeFir,.43,.695);
    wetBough=vec4(wetFir,skyFilm,sunFilm,crest);
    `:''}
    capLight*=edFir*${near?'1.59':'1.21'};
    canopyLight=vec4(mix(vec3(1.),needleLight,weight*edPine)*
        (1.-vec3(.35,.29,.25)*blocked),weight*edPine);
    #include <project_vertex>`);
  shader.fragmentShader=film+'uniform float firNoon; varying vec3 capLight; varying vec4 canopyLight;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
    // Atlas values are linear here. Keep the painted powder relief,
    // green sprays and dark undersides beneath each shelf.
    float cap=smoothstep(${near?'.165,.39':'.14,.56'},min(diffuseColor.r,diffuseColor.b));
    float branchTone=diffuseColor.g;
    float relief=clamp(diffuseColor.g,0.,1.)*(${near?'.55+.55':'.805+.38'}*vColor.g);
    #include <color_fragment>
    // Subpixel shelves include a mixture of snow and dark needles.
    // Keep the undersides dark even in a filtered view of the crown.
    float under=canopyLight.a*(1.-smoothstep(.28,.75,relief));
    cap*=1.-.81*under;
    diffuseColor.rgb*=canopyLight.rgb*(1.-.49*under);
    diffuseColor.rgb=mix(diffuseColor.rgb,capLight*relief,cap);
    ${near?`
    // The atlas gradients run from the underside of each snow lip to
    // its crest. Follow that curvature with a moving, filtered highlight.
    // Add reflection after the dark needles have absorbed diffuse light.
    float offsetFir=abs(branchTone-wetBough.w);
    float band=1.-smoothstep(.018,.137,offsetFir);
    float core=1.-smoothstep(.005,.047,offsetFir);
    float tips=smoothstep(.073,.153,branchTone)*(1.-smoothstep(.195,.355,branchTone));
    float exposed=clamp(.22+.88*vColor.g,.0,1.);
    vec3 silver=vec3(.54,.74,1.)*wetBough.y;
    vec3 glint=mix(vec3(1.,.53,.25),vec3(1.,.95,.83),firNoon)*wetBough.z;
    vec3 pineSpec=tips*(.185*silver+.34*glint);
    float snowFace=smoothstep(.21,.53,branchTone);
    // A darkened base and broad cool reflection surround a tighter sun
    // streak. Compress the reflected light into the remaining headroom.
    float filmFir=wetBough.x;
    vec3 coat=filmFir*exposed*snowFace*((.018+.17*band)*silver+
      (.055+.52*band+2.5*core)*glint);
    vec3 baseFir=diffuseColor.rgb*(1.-.24*filmFir/(.85+filmFir));
    vec3 sheen=baseFir+max(vec3(.985)-baseFir,vec3(0.))*coat/(1.+coat);
    vec3 needles=diffuseColor.rgb*(1.-.11*filmFir)+.44*filmFir*exposed*pineSpec;
    diffuseColor.rgb=mix(needles,sheen,cap);
    `:''}
    float veil=.18*smoothstep(24.,240.,gl_FragCoord.z/gl_FragCoord.w);
    diffuseColor.rgb=mix(diffuseColor.rgb,capLight*vec3(.53,.65,.78),veil);`);
}

export function firs(scene,land,profile,sky,horizon){
  let seed=54;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const branch=sprigs(),far=silhouette(branch.image,random);
  if(profile)profile.value=far;
  const {geometry:sprig,map}=cards(far.image,branch.image);
  const distant=new T.MeshBasicMaterial({name:'fir',map,alphaTest:.25,alphaToCoverage:true,side:T.DoubleSide});
  // Ray from the camera to the rider's chest, in metres. This also works
  // for off-centre framing, orbit views and an airborne rider.
  const riderRay={value:new T.Vector4(0,0,0,0)},riderScale={value:1};
  const foliage=new T.MeshBasicMaterial({name:'fir',map:winterTexture(),alphaTest:.23,alphaToCoverage:true,side:T.DoubleSide,vertexColors:true});
  // Hand off whole snow shelves to the distant silhouette. Screen-space
  // dithering creates horizontal holes where the two profiles disagree.
  for(const mat of [distant,foliage]){
    mat.onBeforeCompile=(shader,renderer)=>{
      const gl=renderer.getContext();
      const samples=gl.getParameter(gl.SAMPLES);
      shader.vertexShader='flat varying vec2 habit; varying float blend,coverage;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float rangeXZ=distance(instanceMatrix[3].xz,cameraPosition.xz);
        // Match the centre of the crown on cards and full trees. Vary
        // changeover by stem so a row never dissolves in unison.
        vec3 centre=instanceMatrix[3].xyz;
        ${mat===foliage?'centre.y+=.4+.45*instanceMatrix[1].y/1.06;':''}
        // Vary taper and lower whorl height independently per tree.
        // Sampling the same stem in both representations preserves its profile.
        habit=2.*fract(vec2(dot(centre.xz,vec2(.1027,.0593)),dot(centre.xz,vec2(.1741,.0851))))-1.;
        float onset=fract(dot(centre.xz,vec2(.073,.057)))*10.;
        blend=smoothstep(40.+onset,70.+onset,distance(centre,cameraPosition));
        coverage=1.-smoothstep(1450.,1800.,rangeXZ);`);
      shader.fragmentShader='flat varying vec2 habit; varying float blend,coverage;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        diffuseColor.rgb/=max(${mat===foliage?'.24':'.22'},diffuseColor.a);`);
      if(mat===distant){
        // Remap the vertical silhouettes. Keep the overhead tile and
        // the foot of the trunk fixed, including at the atlas seam.
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
          vec2 card=vMapUv;
          if(card.y>1./3.){
            float h=card.y*1.5-.5;
            card.y-=(-.012+.067*habit.y)*(1.-h)*smoothstep(.0,.18,h);
            card.x+=.63*(.43-h)*habit.x*(card.x-.5);
          }
          diffuseColor*=texture2D(map,card);
          if(abs(card.x-.5)>.5)discard;`).replace('#include <alphatest_fragment>',`
          float shape=smoothstep(.105,.395,diffuseColor.a);
          float visibility=coverage*smoothstep(0.,.69,blend);
          ${samples>1?'diffuseColor.a=shape*visibility; if(diffuseColor.a<.025)discard;':
            'float priority=.67+.32*clamp(diffuseColor.g,0.,1.); if((diffuseColor.a-.25)*priority < .751*(1.-visibility))discard; diffuseColor.a=1.;'}`);
        shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
          vec3 sight=cameraPosition-centre;
          float elevation=sight.y/max(.01,length(sight));
          // The slivers of side foliage form an X at steep angles.
          coverage*=position.y==0.?smoothstep(.28,.85,elevation):1.-smoothstep(.80,.965,elevation);
          #include <project_vertex>
          if(coverage*blend<.001)gl_Position=vec4(2.,2.,2.,1.);`);
        // Echo the lighter tips and shaded lower whorls of the close
        // geometry. Ease back to the existing distant hillside palette.
        shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`
          #include <color_vertex>
          float relief=1.-smoothstep(100.,400.,distance(instanceMatrix[3].xyz,cameraPosition));
          vColor.rgb*=mix(vec3(1.),vec3(.92,.98,1.)*(1.075+.95*position.y),relief);`);
      }
      if(mat===foliage){
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
          vec2 spruce=texture2D(map,vMapUv,-.15).rg;
          // Even the softest near branch discards all coverage below .04.
          // Reject empty texels before computing the snow and needle lobes.
          if(spruce.g<.04)discard;
          diffuseColor=vec4(vec3(spruce.r),spruce.g);`);
        shader.fragmentShader='varying float nearFan;\n'+shader.fragmentShader.replace('#include <alphatest_fragment>',`
          // Without multisampling, fade by branch tone and edge depth.
          // A flat alpha cutoff would drop every opaque texel at once.
          float edgeCoverage=smoothstep(.12-.08*nearFan,.91-.19*nearFan,diffuseColor.a);
          float visibility=coverage*(1.-smoothstep(.31,1.,blend));
          ${samples>1?'diffuseColor.a=edgeCoverage*visibility; if(diffuseColor.a<.025)discard;':
            'float priority=.31+.67*clamp(diffuseColor.g*1.38,0.,1.); float reach=.485+.135*nearFan; if((diffuseColor.a-1.+reach)*priority < reach*(1.-visibility))discard; diffuseColor.a=1.;'}`);
        Object.assign(shader.uniforms,{riderRay,riderScale});
        shader.vertexShader='uniform vec4 riderRay; uniform float riderScale; varying float nearFan;attribute vec4 sliceAxis;\n'+shader.vertexShader.replace('#include <project_vertex>',`
          vec3 delta=cameraPosition-centre;
          float rangeToCrown=length(delta);
          // Arrive at the identical coarse grid before instance reassignment.
          nearFan=1.-smoothstep(9.,15.,rangeToCrown);
          transformed+=sliceAxis.xyz*(sliceAxis.w*(1.-nearFan));
          transformed.xz*=1.+.35*(transformed.y-.48)*habit.x;
          transformed.y+=.054*habit.y*(1.-transformed.y);
          #include <project_vertex>
          vec3 face=mat3(instanceMatrix)*sliceAxis.xyz;
          float facingTree=dot(normalize(face),delta)/max(.001,rangeToCrown);
          float sideOn=mix(abs(facingTree),facingTree,sliceAxis.y);
          float visibleSlice=smoothstep(.34,.64,sideOn);
          coverage*=visibleSlice;

          // Only a whole slice may be culled by moving its vertices.
          // Interpolate partial coverage across the lower boughs instead.
          if(coverage<.025||blend>.999)gl_Position=vec4(2.,2.,2.,1.);
          if(riderRay.w>0. && rangeToCrown<riderRay.w+.85*instanceMatrix[1].y+2. && position.y<.6){
            vec3 offset=(instanceMatrix*vec4(transformed,1.)).xyz-cameraPosition;
            float depth=dot(offset,riderRay.xyz);
            vec3 lateral=offset-depth*riderRay.xyz;
            // Account for the width of the skier and coarse sampling of tall trees.
            float width=1.02*riderScale+.034*instanceMatrix[1].y;
            float clear=1.-smoothstep(width,width+1.04,length(lateral));
            float front=1.-smoothstep(riderRay.w-.94,riderRay.w+.15,depth);
            float lower=1.-smoothstep(.34,.57,position.y);
            // Keep interpolation on broad triangles from reaching a tree
            // whose footprint lies completely outside the camera path.
            vec2 path=riderRay.xz*riderRay.w;
            float u=clamp(dot(-delta.xz,path)/max(.0001,dot(path,path)),0.,1.);
            float gap=length(delta.xz+path*u);
            float span=.185*length(instanceMatrix[0].xyz);
            float overlaps=1.-smoothstep(.65*span,span+.2,gap);
            coverage*=1.-clear*front*lower*overlaps;
          }`);
      }
      if(sky&&horizon)lightCrown(shader,sky,horizon,mat===foliage);
    };
    mat.customProgramCacheKey=()=>(mat===distant?'frostDistant':'lowerBoughs')+(sky&&horizon?'-lit':'');
  }
  const groups=new Map();
  // Infill must not reshuffle established trees or the crown model.
  const widthFactor=land.crownWidth??1;
  let gapSeed=127;
  const extra=()=>((gapSeed=Math.imul(1664525,gapSeed)+1013904223|0)>>>0)/4294967296;
  for(const infill of [false,true])for(const tree of land.scatter){
    if(Boolean(tree?.infill)!==infill)continue;
    if(!tree)continue;
    const id=Math.floor(tree.x/500)+12*Math.floor(tree.z/500);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(tree);
  }
  const batches=[],o=new T.Object3D();
  for(const [id,group] of groups){
    group.forEach(t=>{
      if(t.supplemental){
        // A per-cell seed keeps the first new trees still when adding more.
        let seed=(Math.floor(t.x/12)+500*Math.floor(t.z/12))^0x14abc21;
        const draw=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
        t.width=crownScale*widthFactor*(.88+draw()*.47);
        t.yaw=draw()*Math.PI;t.shade=.23+draw()*.27;
        return;
      }
      const sample=t.infill?extra:random;
      t.width=crownScale*widthFactor*(.88+sample()*.47);t.yaw=sample()*Math.PI;
    });
    const list=[];
    for(const t of group){
      const shade=t.supplemental?t.shade:.23+(t.infill?extra():random())*.27;
      if(land.trees[Math.floor(t.x/12)+500*Math.floor(t.z/12)]!==t)continue;
      t.shade=shade;list.push(t);
    }
    if(!list.length)continue;
    const mesh=new T.InstancedMesh(sprig,distant,list.length);
    list.forEach(({x,y,z,h,width,yaw,shade},i)=>{
      o.position.set(x,y+h*.45,z);o.scale.set(h*.47*width,h*1.1,h*.47*width);
      o.rotation.set(0,yaw,0);o.updateMatrix();
      mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,new T.Color().setScalar(shade));
    });
    batches.push({mesh,cull:cardVisibility(mesh,list),x:id%12*500+250,z:Math.floor(id/12)*500+250,list});scene.add(mesh);
  }
  const needles=new T.InstancedMesh(winterCrown(false),foliage,400);
  const fans=new T.InstancedMesh(winterCrown(true),foliage,36);
  fans.name='Winter spruce · near';fans.frustumCulled=false;
  const trunks=new T.InstancedMesh(firTrunk(),wetBark(sky,horizon),400);
  trunks.name='Fir trunks';
  trunks.frustumCulled=needles.frustumCulled=false;
  scene.add(needles,trunks,fans);
  const shed=sky&&horizon&&branchPowder(scene,crown(random),sky,horizon),nearby=[];
  const seen=new T.Frustum(),bound=new T.Sphere();
  let lastX=Infinity,lastY=Infinity,lastZ=Infinity;
  function turned(f){
    // Compare all six planes so zoom and off-axis framing also invalidate the list.
    for(let i=0;i<6;i++)if(seen.planes[i].normal.distanceToSquared(f.planes[i].normal)>.0025)return true;
    return false;
  }
  return (frustum,camera,time=0,rider)=>{
    // The skier can move without the camera travelling far enough to
    // rebuild the visible instances. Update the ray on every frame.
    const ray=riderRay.value;
    if(rider){
      const p=rider.position;
      riderScale.value=rider.scale.y;
      const dx=p.x-camera.x,dy=p.y+.89*riderScale.value-camera.y,dz=p.z-camera.z;
      const d=Math.hypot(dx,dy,dz),inv=1/Math.max(.001,d);
      ray.set(dx*inv,dy*inv,dz*inv,d);
    }else ray.set(0,0,0,0);
    // The flight camera can trail the pilot by more than the overlap
    // between the card fade and the high-detail instance radius.
    const {x,z}=camera;
    for(const b of batches){
      b.mesh.visible=(b.x-camera.x)**2+(b.z-camera.z)**2<2160**2;
      if(b.mesh.visible){b.cull(frustum,camera);b.mesh.visible=b.mesh.count>0;}
    }
    if(Math.hypot(x-lastX,z-lastZ)<4&&Math.abs(camera.y-lastY)<4&&!turned(frustum))return shed?.(nearby,frustum,camera,time);
    seen.copy(frustum);nearby.length=0;
    lastX=x;lastY=camera.y;lastZ=z;
    let n=0,fanCount=0,crowns=0;
    for(const b of batches){
      const d=Math.hypot(b.x-x,b.z-z);
      if(d>470)continue;
      for(const t of b.list){
        const radial=(t.x-x)**2+(t.z-z)**2;
        if(radial>98**2)continue;
        if(shed&&radial<41**2)nearby.push(t);
        // Bound the full, tilted crown and account for up to 5.7 m of travel
        // plus .05 radians of camera rotation between repacks.
        bound.center.set(t.x,t.y+.47*t.h,t.z);
        bound.radius=.78*t.h+6.5+.05*bound.center.distanceTo(camera);
        if(!frustum.intersectsSphere(bound))continue;
        o.position.set(t.x,t.y-.4,t.z);o.scale.set(t.h*t.width,t.h*1.06,t.h*t.width);
        o.rotation.set(0,t.yaw,0);o.updateMatrix();
        // Beyond 80 m every fragment of the detailed crown is discarded
        // by the card blend. Count altitude, and allow for 4 m horizontal
        // and 4 m vertical camera movement before the next repack.
        const vertical=camera.y-t.y-.45*t.h;
        const distance2=radial+vertical**2;
        if(distance2<20.8**2&&fanCount<fans.instanceMatrix.count)fans.setMatrixAt(fanCount++,o.matrix);
        else if(distance2<86**2)needles.setMatrixAt(crowns++,o.matrix);
        o.rotation.y=t.yaw;o.position.y=t.y+t.h*.43;o.scale.set(t.h,t.h*1.05,t.h);o.updateMatrix();trunks.setMatrixAt(n++,o.matrix);
      }
    }
    trunks.count=n;needles.count=crowns;fans.count=fanCount;
    for(const batch of [trunks,needles,fans]){
      batch.visible=batch.count>0;
      if(!batch.visible)continue;
      const matrix=batch.instanceMatrix;
      matrix.clearUpdateRanges();matrix.addUpdateRange(0,batch.count*16);matrix.needsUpdate=true;
    }
    shed?.(nearby,frustum,camera,time);
  };
}
