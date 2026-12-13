import {branchPowder} from './branch-powder.js';
import {powderLightGLSL} from './water.js';
import {rootRadius,crownScale} from '../world/spruce.js';
import {threshold,bark} from './detail.js';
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
      const width=(.184-.157*f)*(.67+random()*.58)*(.99+.11*exposure);
      const y=level+random()*.038+.014*Math.sin(3*a+j);
      const drop=width*(.19+random()*.30-.15*f+.065*exposure);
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
  const frames=matrices.array.slice(),tints=colors.array.slice();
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
    for(const b of bins.values())if(b.show)for(const i of b.indices){
      matrices.array.set(frames.subarray(16*i,16*i+16),16*n);
      colors.array.set(tints.subarray(3*i,3*i+3),3*n++);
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

// Light only the powder shelves. Evaluate once per vertex using the
// mountain horizon (the local horizon would include the stem itself).
function lightCaps(shader,sky,horizon,near){
  Object.assign(shader.uniforms,{firSun:sky.sun,firNoon:sky.noon,firHorizon:horizon});
  shader.vertexShader=powderLightGLSL+`
    uniform vec3 firSun;
    uniform float firNoon;
    uniform sampler2D firHorizon;
    varying vec3 capLight;
  `+shader.vertexShader.replace('#include <project_vertex>',`
    float obstruction=textureLod(firHorizon,centre.xz/6000.,0.).r*63.75;
    // Near stems start .4 m below ground. Cards are centered .45 h
    // above it with vertical scale 1.1 h.
    float height=${near?'instanceMatrix[1].y*transformed.y-.4':'instanceMatrix[1].y*(position.y+.45/1.1)'};
    float daylight=smoothstep(0.,.035,firSun.y)*(1.-smoothstep(0.,2.5,obstruction-max(0.,height)));
    vec2 side=(mat3(instanceMatrix)*transformed).xz;
    float facing=dot(side,firSun.xz)/max(.01,.19*instanceMatrix[1].y);
    float direct=daylight*smoothstep(-.07,.75,firSun.y+.17*clamp(facing,-1.,1.));
    vec3 snow=powderLight(1.,direct);
    snow+=vec3(.066,.058,.044)*(1.-smoothstep(.42,.81,snow.g));
    snow*=1.+(1.-daylight)*(.135+.24*(1.-smoothstep(.04,.155,firSun.y)));
    snow=mix(snow,snow*vec3(.86,.99,1.06)+vec3(.04,.065,.072),firNoon);
    vec3 bright=max(snow-.78,vec3(0.));
    capLight=snow-firNoon*bright*bright/(bright+.19);
    #include <project_vertex>`);
  shader.fragmentShader='varying vec3 capLight;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
    // Atlas values are linear here. Keep the painted powder relief,
    // green sprays and dark undersides beneath each shelf.
    float cap=smoothstep(.14,.56,min(diffuseColor.r,diffuseColor.b));
    float relief=clamp(diffuseColor.g,0.,1.)*(${near?'.55+.55':'.805+.38'}*vColor.g);
    #include <color_fragment>
    diffuseColor.rgb=mix(diffuseColor.rgb,capLight*relief,cap);`);
}

export function firs(scene,land,profile,sky,horizon){
  let seed=54;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const branch=sprigs(),far=silhouette(branch.image,random);
  if(profile)profile.value=far;
  const {geometry:sprig,map}=cards(far.image,branch.image);
  const distant=new T.MeshBasicMaterial({name:'fir',map,alphaTest:.25,side:T.DoubleSide});
  const foliage=new T.MeshBasicMaterial({name:'fir',map:branch,alphaTest:.23,alphaToCoverage:true,side:T.DoubleSide,vertexColors:true});
  // Give neighboring branches a continuous screen-door fade around the
  // line of sight. Both ends of each branch use the same coverage.
  const viewport={value:new T.Vector4()};
  for(const mat of [distant,foliage]){
    mat.onBeforeRender=renderer=>renderer.getCurrentViewport(viewport.value);
    mat.onBeforeCompile=(shader,renderer)=>{
      const gl=renderer.getContext();
      const samples=mat.alphaToCoverage?gl.getParameter(gl.SAMPLES):0;
      const reject=mat===distant?'screenNoise>=blend*coverage':
        samples>1?'screenNoise<blend':'screenNoise<blend || screenNoise>=coverage';
      shader.uniforms.treeViewport=viewport;
      shader.vertexShader='uniform vec4 treeViewport; flat varying vec2 origin,habit; varying float blend,coverage;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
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
        origin=vec2(0.);
        if(blend>0.&&blend<1.){
          vec4 clip=projectionMatrix*(viewMatrix*vec4(centre,1.));
          origin=treeViewport.xy+treeViewport.zw*(.5+.5*clip.xy/max(.01,clip.w));
        }
        coverage=1.-smoothstep(1450.,1800.,rangeXZ);`);
      shader.fragmentShader='flat varying vec2 origin,habit; varying float blend,coverage;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        diffuseColor.rgb/=max(${mat===foliage?'.7':'.22'},diffuseColor.a);
        float screenNoise=${threshold};
        // Give each crown a shared moving pattern. Continuous offsets
        // avoid snapping the entire pattern when crossing a pixel.
        if(blend>0.&&blend<1.){
          vec2 p=gl_FragCoord.xy-origin;
          vec2 phase=fract(vec2(dot(p,vec2(.034,-.197)),dot(p,vec2(.061,.145))));
          screenNoise=fract(dot(p,vec2(.058,.165))+dot(phase*(1.-phase),vec2(1.75,1.5)));
        }
        if(${reject})discard;`);
      if(mat===distant){
        // Remap the vertical silhouettes. Keep the overhead tile and
        // the foot of the trunk fixed, including at the atlas seam.
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
          vec2 card=vMapUv;
          if(card.y>1./3.){
            float h=card.y*1.5-.5;
            card.y-=(.01+.055*habit.y)*(1.-h)*smoothstep(.0,.18,h);
            card.x+=.63*(.43-h)*habit.x*(card.x-.5);
          }
          diffuseColor*=texture2D(map,card);
          if(abs(card.x-.5)>.5)discard;`);
        shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
          vec3 sight=cameraPosition-centre;
          float elevation=sight.y/max(.01,length(sight));
          // The slivers of side foliage form an X at steep angles.
          coverage*=position.y==0.?smoothstep(.28,.85,elevation):1.-smoothstep(.80,.965,elevation);
          #include <project_vertex>`);
        // Echo the lighter tips and shaded lower whorls of the close
        // geometry. Ease back to the existing distant hillside palette.
        shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`
          #include <color_vertex>
          float relief=1.-smoothstep(100.,400.,distance(instanceMatrix[3].xyz,cameraPosition));
          vColor.rgb*=mix(vec3(1.),vec3(.92,.98,1.)*(1.075+.95*position.y),relief);`);
      }
      if(mat===foliage){
        // Soften needle edges when MSAA is available. Divide the near-camera
        // fade over MSAA samples and dither only the fractional sample.
        shader.fragmentShader='varying float nearFan;\n'+shader.fragmentShader.replace('#include <alphatest_fragment>',`
          float edgeCoverage=smoothstep(.12-.08*nearFan,.91-.19*nearFan,diffuseColor.a);
          if(edgeCoverage<${samples>1?'.03':'.5'})discard;
          diffuseColor.a=edgeCoverage*${samples>1?'floor(coverage*'+samples+'.+screenNoise)/'+samples+'.':'1.'};`);
        shader.vertexShader='varying float nearFan;attribute float sideSpray;attribute vec3 twigRoot,twigTip;\n'+shader.vertexShader.replace('#include <project_vertex>',`
          // Vary whole boughs per stem. Each corner and its camera-fade
          // segment share the same transform, even as the viewer moves.
          float phase=fract(dot(instanceMatrix[3].xz,vec2(.0791,.1367)));
          float reach=.91+.18*fract(phase+dot(twigTip,vec3(3.7,9.1,5.3)));
          vec3 root=twigRoot;
          root.y+=(.015+.0825*habit.y)*(1.-root.y);
          float taper=1.+.63*(twigRoot.y-.43)*habit.x;
          vec3 shape=vec3(taper,1.+.14*habit.x,taper);
          transformed=root+reach*shape*(transformed-twigRoot);
          #include <project_vertex>
          float branchDistance=max(rangeXZ,abs(cameraPosition.y-centre.y)-.56*instanceMatrix[1].y);
          nearFan=1.-smoothstep(12.,24.,branchDistance);
          if(branchDistance<24.){
            mat4 frame=modelViewMatrix*instanceMatrix;
            vec3 a=(frame*vec4(root,1.)).xyz;
            vec3 b=(frame*vec4(root+reach*shape*(twigTip-twigRoot),1.)).xyz;
            a.y-=.16*a.z;
            b.y-=.16*b.z;
            vec2 along=b.xy-a.xy;
            float u=clamp(-dot(a.xy,along)/max(.00001,dot(along,along)),0.,1.);
            vec3 closest=mix(a,b,u);
            // Include the spread of needles beyond the shorter spine.
            float radius=1.02+.20*length(a-b);
            float clear=smoothstep(radius-.35,radius+2.2,length(closest.xy));
            float behind=smoothstep(6.5,8.5,-max(a.z,b.z));
            coverage=mix(clear,1.,behind);
            coverage=smoothstep(.25,.84,coverage);
            // Fade the thinnest views of the textured planes as the
            // lateral sprays fade in. Undo nonuniform scale for normals.
            mat3 basis=mat3(instanceMatrix);
            vec3 scale2=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
            vec3 n=normalize(basis*(normal/(shape*scale2)));
            vec3 eye=normalize(cameraPosition-(instanceMatrix*vec4(transformed,1.)).xyz);

            coverage*=mix(1.,smoothstep(.17,.32,abs(dot(n,eye))),nearFan);
            if(sideSpray>.5)coverage*=nearFan;
          }else if(sideSpray>.5)coverage=0.;`);
      }
      if(sky&&horizon)lightCaps(shader,sky,horizon,mat===foliage);
    };
    mat.customProgramCacheKey=()=>(mat===distant?'distant':'branches')+(sky&&horizon?'-lit':'');
  }
  const groups=new Map();
  // Infill must not reshuffle established trees or the crown model.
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
      const sample=t.infill?extra:random;
      t.width=crownScale*(.8+sample()*.32);t.yaw=sample()*Math.PI;
    });
    const list=[];
    for(const t of group){
      const shade=.23+(t.infill?extra():random())*.27;
      if(!land.trees[Math.floor(t.x/12)+500*Math.floor(t.z/12)])continue;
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
  const savedSeed=seed;
  const needles=new T.InstancedMesh(crown(random),foliage,400);
  // Replay the primary crown seed so the branches line up without changing
  // their geometry or the release anchors used by falling powder.
  seed=savedSeed;
  const fans=new T.InstancedMesh(crown(random,true),foliage,36);
  fans.name='Spruce side sprays';fans.frustumCulled=false;
  const trunks=new T.InstancedMesh(firTrunk(),bark(),400);
  trunks.name='Fir trunks';
  trunks.frustumCulled=needles.frustumCulled=false;
  scene.add(needles,trunks,fans);
  const shed=sky&&horizon&&branchPowder(scene,needles.geometry,sky,horizon),nearby=[];
  let lastX=Infinity,lastY=Infinity,lastZ=Infinity;
  return (frustum,camera,time=0)=>{
    // The flight camera can trail the pilot by more than the overlap
    // between the card fade and the high-detail instance radius.
    const {x,z}=camera;
    for(const b of batches){
      b.mesh.visible=Math.hypot(b.x-camera.x,b.z-camera.z)<2160;
      if(b.mesh.visible)b.cull(frustum,camera);
    }
    if(Math.hypot(x-lastX,z-lastZ)<4&&Math.abs(camera.y-lastY)<4)return shed?.(nearby,frustum,camera,time);
    nearby.length=0;
    lastX=x;lastY=camera.y;lastZ=z;
    let n=0,fanCount=0,crowns=0;
    for(const b of batches){
      const d=Math.hypot(b.x-x,b.z-z);
      if(d>470)continue;
      for(const t of b.list){
        const radial=(t.x-x)**2+(t.z-z)**2;
        if(radial>98**2)continue;
        if(shed&&radial<41**2)nearby.push(t);
        o.position.set(t.x,t.y-.4,t.z);o.scale.set(t.h*t.width,t.h*1.06,t.h*t.width);
        o.rotation.set(0,t.yaw,0);o.updateMatrix();
        // Beyond 80 m every fragment of the detailed crown is discarded
        // by the card blend. Count altitude, and allow for 4 m horizontal
        // and 4 m vertical camera movement before the next repack.
        const vertical=camera.y-t.y-.45*t.h;
        if(radial+vertical**2<86**2)needles.setMatrixAt(crowns++,o.matrix);
        // Include the four metres the camera can travel before repacking.
        if(radial<28**2&&Math.abs(vertical)<28+.6*t.h)fans.setMatrixAt(fanCount++,o.matrix);
        o.rotation.y=t.yaw;o.position.y=t.y+t.h*.43;o.scale.set(t.h,t.h*1.05,t.h);o.updateMatrix();trunks.setMatrixAt(n++,o.matrix);
      }
    }
    fans.visible=fanCount>0;fans.count=fanCount;fans.instanceMatrix.needsUpdate=true;
    trunks.count=n;needles.count=crowns;
    trunks.instanceMatrix.needsUpdate=needles.instanceMatrix.needsUpdate=true;
    shed?.(nearby,frustum,camera,time);
  };
}
