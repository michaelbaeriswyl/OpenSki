import {visibleStream} from './visible-stream.js';
import {staticTexture} from './static-texture.js';
import {refitNormals} from './indexed-normals.js';
import {ridgeDetail} from './ridge-detail.js';
import {snowHistory,ploughedEdges} from './snow-history.js';
import {snowDisplacement} from './snow-shadows.js';
import {snowSurface} from './snow-surface.js';
import {buildingGLSL} from './building-shadow.js';
import {wallContact,wallContactGLSL} from './wall-contact.js';
import {alpineSky,cirrus,powderRipples,alpineGrade} from './alpine.js';
import {snowGrain,rockCover} from './snow-contact.js';
import {ridgeSplits,ridgeTile,ridgeLight} from './ridges.js';
import {deformation} from './deformation.js';
import {detailEdges,transitionGrid,stitchBackdrop} from './seams.js';
import {treeShadeGLSL,crownShade} from './tree-shade.js';
import {roadGLSL} from '../world/roads.js';
import {feather,pisteGrid,segments} from '../world/pistes.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from 'three';
import {clamp} from '../world/terrain.js';
import {mountain} from '../world/region.js';
import {structureGLSL} from './structure-shadows.js';
import {shadowGLSL} from './sun.js';
import {waterGLSL} from './water.js';

const skyColor=(alpine,dome=false)=>`
uniform vec3 sun;
uniform float noon;
vec3 sky(vec3 ray){
  float elevation=max(ray.y,0.);
  float l=clamp(dot(sun,ray),0.,1.);
  float glow=pow(l,8.);
  vec3 horizon=mix(vec3(.64,.43,.45),vec3(1.,.49,.24),glow);
  vec3 col=mix(horizon,vec3(.061,.185,.39),smoothstep(.005,.48,elevation));
  vec3 clear=mix(vec3(.39,.68,.94),vec3(.021,.188,.411),smoothstep(-.055,.35,elevation));
  // The visible sky adds its solar disc after the clouds. Keep the
  // original illumination for the terrain haze and optional alpine view.
  ${dome&&!alpine?`
  col+=vec3(.108,.049,.028)*pow(l,44.);
  clear+=vec3(.048,.032,.019)*pow(l,21.);`:`
  col+=vec3(.57,.365,.141)*pow(l,44.);
  col+=vec3(1.2,.84,.57)*pow(l,880.)+vec3(2.)*smoothstep(.99988,.99996,l);
  clear+=vec3(.38,.32,.22)*pow(l,21.)+vec3(1.,.87,.59)*pow(l,400.)+vec3(2.)*smoothstep(.99988,.99996,l);`}
  ${alpine?alpineSky:""}
  // Hold the warm solar halo at sunset. Away from it the sky
  // still receives blue skylight, even with the sun low.
  float blue=noon*.96+(1.-noon)*(.34*noon+.22*(1.-smoothstep(.4,.8,l)));
  vec3 litSky=mix(col,clear,blue);
  // Clear twilight without a solar disc below the geometric horizon.
  vec3 twilightSky=mix(vec3(.53,.59,.78)+glow*vec3(.41,.02,-.17),vec3(.018,.21,.68),smoothstep(.0,.414,elevation));
  return mix(twilightSky,litSky,smoothstep(0.,.035,sun.y));
}
`;
// The sky and the ground sample one moving layer in mountain coordinates.
// Intersect the ray first, then project from the summit to preserve the
// original sky scale. Turning the camera cannot move the shadow.
const cloudField=`uniform float edSpeed;
uniform vec3 cloudOrigin;
const mat2 twist=mat2(.80,.60,-.60,.80);
vec2 coverageAt(sampler2D clouds,vec3 point,vec3 ray,float t,out vec2 lower,out float billow){
  const float height=1650.;
  vec3 relative=point-cloudOrigin;
  vec2 hit=relative.xz+ray.xz*((height-relative.y)/max(.015,ray.y));
  vec2 plane=hit/(height+.105*length(vec3(hit,height)));
  // Slow both decks together so their shadows stay in step.
  vec2 wind=vec2(.000078,-.000022)*(edSpeed*t*.25);
  vec2 upper=plane*vec2(.007,.020)+wind;
  float warp=texture2D(clouds,twist*upper*.59).r-.5;
  upper.y+=.0045*warp;
  float ice=texture2D(clouds,upper).r*.48+texture2D(clouds,twist*upper*2.65).r*.32
       +texture2D(clouds,upper*7.7).r*.20;
  lower=twist*(plane*vec2(.011,.007))+wind*1.65+vec2(.31,.43);
  lower+=.004*vec2(ice-.5,warp);
  float base=texture2D(clouds,lower).r;
  billow=.54*base+.29*texture2D(clouds,twist*lower*2.8).r+.17*texture2D(clouds,lower*7.1).r;
  float heightFade=smoothstep(.015,.137,ray.y);
  float silk=smoothstep(.43,.77,ice+.13*warp)*heightFade;
  float layer=smoothstep(.54,.81,billow)*heightFade;
  return vec2(silk,layer);
}
`;

// Evaluate at terrain vertices. The snow patch and terrain tiles use
// world positions, including the elevation of each ridge.
export const cloudShadow=cloudField+`
float cloudShade(sampler2D clouds,vec3 point,vec3 direction,float t){
  if(direction.y<=.015)return 0.;
  vec2 lower;
  float billow;
  vec2 layers=coverageAt(clouds,point,direction,t,lower,billow);
  float mask=dot(layers,vec2(.13,.33));
  // Keep diffuse skylight. Only the thicker parts of passing clouds
  // intercept an appreciable fraction of the beam on clear days.
  return smoothstep(0.,.37,mask)*.29;
}
`;

const cloudLight=`
      vec2 lower;
      float billow;
      vec2 layers=coverageAt(clouds,cameraPosition,ray,cloudTime,lower,billow);
      float silk=layers.x,layer=layers.y;
      // Sample toward the sun along the lower deck to separate a lit
      // edge from its cooler, denser centre.
      vec2 lightStep=twist*(sun.xz*vec2(.0023,.0015));
      float opening=1.-texture2D(clouds,lower+lightStep).r;
      float toward=clamp(dot(ray,sun),0.,1.);
      float halo=pow(toward,13.);
      float day=smoothstep(.10,.31,sun.y);
      float warmth=(1.-day)*smoothstep(-.085,.06,sun.y);
      float clearDay=smoothstep(.15,.30,sun.y)*(1.-smoothstep(.05,.46,halo));
      color*=mix(vec3(1.),vec3(.590,.746,.948),clearDay*smoothstep(-.044,.095,ray.y));
      vec3 pearl=mix(vec3(.67,.61,.69),vec3(.92,.94,1.),day);
      pearl+=warmth*vec3(.65,.043,-.29)*(.48+.52*halo);
      vec3 shade=mix(vec3(.24,.26,.43),vec3(.53,.64,.84),day);
      vec3 cloud=mix(pearl,shade,smoothstep(.57,.86,billow)*.85);
      float rim=smoothstep(.16,.82,opening)*(1.-smoothstep(.6,.88,billow));
      cloud+=vec3(.44,.30,.14)*rim*(.22+.78*halo);
      color=mix(color,pearl,edCloud*silk*(.20+.15*warmth));
      color=mix(color,cloud,edCloud*layer*.50);

      // Separate the bright disc from scattered light. Keep the sun's
      // angular size independent of the field of view and screen scale.
      float offset=1.-toward;
      float disc=sunEdge(offset,.000012,.000006);
      float scatter=pow(1./(1.+mix(1610.,2950.,day)*offset/(edGlowWidth*edGlowWidth)),edGlowFalloff);
      vec3 beam=mix(vec3(.95,.47,.43),vec3(.61,.47,.24),day);
      float through=max(0.,1.-edCloudCover*min(1.,edCloud)*(.13*silk+.33*layer));
      vec3 aureole=scatter*beam+scatter*scatter*warmth*vec3(.13,.10,.33);
      color+=smoothstep(0.,.018,sun.y)*through*(edSunGlow*skyTint(edGlowTint)*aureole+edDiscPower*skyTint(edDiscTint)*disc*vec3(1.1,.94,.74));
      color=mix(color,vec3(dot(color,vec3(.2126,.7152,.0722))),0.229*day);
      color*=1.-0.099*day;
`;

function atmosphere(scene,grain,sky,alpine,cloudTime){
  const dome=new T.Mesh(new T.SphereGeometry(44000,48,24),new T.ShaderMaterial({
    depthWrite:false,side:T.BackSide,uniforms:{...sky,cloudTime,clouds:{value:grain}},
    vertexShader:`varying vec3 dir;
    void main(){dir=position;gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.);}`,
    fragmentShader:'uniform float edPublicSky,edCloud,edSkyWet;\n'+skyColor(alpine,true)+"\nuniform float edDiscPower,edDiscSize,edDiscSoft,edDiscTint,edSunGlow,edGlowWidth,edGlowFalloff,edGlowTint,edSunWarmth,edCloudCover;\nvec3 skyTint(float rgb){\n  vec3 tint=mod(floor(rgb/vec3(65536.,256.,1.)),256.)/255.;\n  return tint*vec3(1.+edSunWarmth*.45,1.-abs(edSunWarmth)*.12,1.-edSunWarmth*.64);\n}\nfloat sunEdge(float offset,float center,float spread){\n  float edge=spread*edDiscSoft;\n  return 1.-smoothstep(center-edge,center+edge,offset/(edDiscSize*edDiscSize));\n}\nfloat sunScatter(float light){\n  return pow(max(0.,light),edGlowFalloff/(edGlowWidth*edGlowWidth));\n}\n"+(alpine?'':cloudField)+`uniform float cloudTime;varying vec3 dir;uniform sampler2D clouds;
vec3 releaseSky(vec3 ray){
  float elevation=max(ray.y,0.);
  float l=clamp(dot(sun,ray),0.,1.);
  float glow=pow(l,8.);
  vec3 horizon=mix(vec3(.64,.43,.45),vec3(1.,.49,.24),glow);
  vec3 col=mix(horizon,vec3(.061,.185,.39),smoothstep(.005,.48,elevation));
  col+=vec3(.57,.365,.141)*pow(l,44.);
  col+=edSunGlow*skyTint(edGlowTint)*vec3(1.2,.84,.57)*sunScatter(pow(l,880.))+2.*edDiscPower*skyTint(edDiscTint)*sunEdge(1.-l,.00008,.00004);
  vec3 clear=mix(vec3(.42,.705,1.),vec3(.026,.245,.745),smoothstep(-.075,.47,elevation));
  clear+=vec3(.38,.32,.22)*pow(l,21.)+edSunGlow*skyTint(edGlowTint)*vec3(1.,.87,.59)*sunScatter(pow(l,400.))+2.*edDiscPower*skyTint(edDiscTint)*sunEdge(1.-l,.00008,.00004);

  // Hold the warm solar halo at sunset. Away from it the sky
  // still receives blue skylight, even with the sun low.
  float blue=noon*.96+(1.-noon)*(.34*noon+.22*(1.-smoothstep(.4,.8,l)));
  vec3 litSky=mix(col,clear,blue);
  // Clear twilight without a solar disc below the geometric horizon.
  vec3 twilightSky=mix(vec3(.53,.59,.78)+glow*vec3(.41,.02,-.17),vec3(.018,.21,.68),smoothstep(.0,.414,elevation));
  return mix(twilightSky,litSky,smoothstep(0.,.035,sun.y));
}
vec3 originalDome(vec3 ray){
vec3 color=releaseSky(ray);
      vec2 coord=ray.xz/max(.04,ray.y+.055)*vec2(.046,.018);
      float streaks=texture2D(clouds,coord).r*.54+texture2D(clouds,coord*2.7).r*.27;
      streaks+=texture2D(clouds,coord*6.).r*.13+texture2D(clouds,coord*16.).r*.06;
      float coverage=smoothstep(.39,.79,streaks)*smoothstep(.015,.17,ray.y);
      float glow=pow(max(0.,dot(ray,sun)),13.);

      // A clearer upper sky away from the sun. Keep the horizon,
      // solar halo and low-angle light in their original colours.
      float clearDay=smoothstep(.15,.30,sun.y)*(1.-smoothstep(.05,.46,glow));
      color*=mix(vec3(1.),vec3(.78,.88,.96),clearDay*smoothstep(0.,.23,ray.y));
      color=mix(color,vec3(.48,.36,.43)+glow*vec3(.83,.37,.13),edCloud*coverage*(.42-.29*noon)*(1.-pow(glow,4.)));

return color; }

    void main(){
      vec3 ray=normalize(dir);
      vec3 color=sky(ray);
${alpine?`
      vec2 coord=ray.xz/max(.04,ray.y+.055)*vec2(.046,.018);
      float streaks=texture2D(clouds,coord).r*.54+texture2D(clouds,coord*2.7).r*.27;
      streaks+=texture2D(clouds,coord*6.).r*.13+texture2D(clouds,coord*16.).r*.06;
      float coverage=smoothstep(.39,.79,streaks)*smoothstep(.015,.17,ray.y);
      float glow=pow(max(0.,dot(ray,sun)),13.);
      color=mix(color,vec3(.48,.36,.43)+glow*vec3(.83,.37,.13),coverage*(.42-.29*noon)*(1.-pow(glow,4.)));
${cirrus}`:cloudLight}
      if(edPublicSky>0.)color=mix(color,originalDome(ray),edPublicSky);
      // Thin moisture scatters forward. Reuse the cloud field for the
      // silver lining, with no additional sky texture or light pass.
      float mist=edSkyWet*smoothstep(-.025,.08,sun.y)*smoothstep(-.045,.04,ray.y);
      float facingSun=${alpine?'glow':'halo'};
      float silver=${alpine?'coverage*(1.-coverage)*3.':'edCloud*(layer*rim+.19*silk)'};
      vec3 pearlLight=mix(vec3(1.,.50,.22),vec3(.78,.90,1.),smoothstep(.06,.29,sun.y));
      color+=mist*pearlLight*(.22*facingSun+.10*facingSun*facingSun+.26*silver*(.36+.64*facingSun));
      gl_FragColor=vec4(color,1.);
      #include <colorspace_fragment>
    }`
  }));
  // Opaque terrain can reject hidden sky fragments before they sample
  // the cloud layers. Transparent spray and lens effects still draw last.
  dome.frustumCulled=false;dome.renderOrder=10;scene.add(dome);
}

// Skylight builds up in the valleys. Backlit ridges pick up the
// colour of the sky facing the sun, especially in the last light.
const valleyLight=`
      float rangeFade=smoothstep(770.,3600.,dist);
      float valley=smoothstep(140.,1210.,summitHeight-p.y);
      float day=smoothstep(.03,.30,sun.y);
      float forwardGlow=pow(max(0.,dot(ray,sun)),8.)*smoothstep(0.,.10,sun.y);
      float air=smoothstep(4000.,23500.,dist);
      float key=smoothstep(.05,.76,diffuse);
      vec3 airlight=mix(vec3(.33,.41,.65),vec3(.40,.56,.93),day);
      airlight+=valley*vec3(.096,.083,.05);
      airlight=mix(airlight,min(horizonLight,vec3(1.)),.46*forwardGlow);
      airlight+=vec3(.18,.064,.025)*forwardGlow*(1.-day);
      // Diffuse light from the open sky softens the blue edge of
      // distant rock and cools the sun-facing snow above the valleys.
      float high=rangeFade*(1.-valley)*day;
      col+=high*(vec3(.006,.021,.074)+key*vec3(.112,.103,.082));
      col+=vec3(.012,.012,.040)*rangeFade*day*(1.-key);
      col+=vec3(.006,.043,.114)*smoothstep(850.,2550.,dist)*day*exposure;
      fog=mix(fog,airlight,rangeFade);
      haze=mix(haze,.095+.43*air+(.145+.09*air)*valley+.16*forwardGlow,rangeFade);
      // Let the lowlands dissolve into the sky before the last survey
      // sample. Preserve high peaks farther into the haze.
      float boundary=smoothstep(mix(23400.,15500.,valley),30000.,surveyRange);
      haze=mix(haze,1.,boundary);
      fog=mix(fog,horizonLight,boundary);
      // Lose chroma with distance, preserving the low sun and foreground.
      float slate=day*smoothstep(170.,1900.,dist);
      vec3 weights=vec3(.2126,.7152,.0722);
      col=mix(col,vec3(dot(col,weights)),0.41*slate);
      fog=mix(fog,vec3(dot(fog,weights)),0.41*slate*(1.-boundary));
      col*=1.-0.153*slate;
`;

// Band-limited sky probes only need to be evaluated at terrain vertices.
// The spray pass samples individual positions using its own point shader.
const indirectSky=`
uniform sampler2D skyLoss;
vec2 skyTransfer(vec2 xz,vec3 key){
  float edge=max(abs(xz.x-3000.),abs(xz.y-3000.));
  if(edge>=3000.)return vec2(0.);
  vec4 field=textureLod(skyLoss,xz/6000.,0.);
  vec3 bank=field.gab-vec3(128./255.,0.,128./255.);
  return vec2(field.r,max(0.,dot(bank,key)))*(1.-smoothstep(2850.,3000.,edge));
}`;

function surface(land,mask,rig,forest,sky,relief,alpine,walls){
  const {dem,water}=land;
  const data=new Uint8Array(3000*3000*4);
  for(let row=0;row<dem.length;row+=3000){
    const north=row===0?0:-3000,south=row+3000===dem.length?0:3000;
    const end=row+2999;
    for(let i=row;i<=end;i++){
      data[i*4]=clamp(128+(dem[i===end?i:i+1]-dem[i===row?i:i-1])*.85,0,255);
      data[i*4+1]=clamp(128+(dem[i+south]-dem[i+north])*.85,0,255);
      data[i*4+2]=mask[i];
    }
  }
  crownShade(data,land.trees);
  // Use mature stands to estimate the upper forest limit for this pack.
  // A treeless survey should also have a treeless backdrop.
  // A few isolated high trees should not raise the forest line of the
  // whole range. Estimate its 98th percentile in 25 m elevation bands.
  const bands=new Uint32Array(256);
  let mature=0,treeLine=-10000;
  for(const tree of land.scatter)if(tree.h>=18){
    bands[clamp(Math.floor(tree.y/25),0,bands.length-1)]++;
    mature++;
  }
  let remaining=mature*.02;
  for(let i=bands.length-1;i>=0;i--){
    remaining-=bands[i];
    if(remaining<0){treeLine=25*i+12.5;break;}
  }
  const field=new T.DataTexture(data,3000,3000);
  const streets=staticTexture(land.streets.width,land.streets.height,T.RedFormat,land.streets.raster);
  const cord=staticTexture(pisteGrid.width,pisteGrid.height,T.RGBAFormat,()=>ploughedEdges(land.groom,pisteGrid,segments));
  const lake=staticTexture(3000,3000,T.RedFormat,()=>{
    const pixels=new Uint8Array(water.length);
    for(let i=0;i<water.length;i++)pixels[i]=water[i]?255:0;
    return pixels;
  });
  let labSeed=713;const bytes=new Uint8Array(256*256);
  for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(((labSeed=Math.imul(labSeed,1664525)+1013904223>>>0)/4294967296)*256);
  const grain=new T.DataTexture(snowSurface(bytes),256,256);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  const historySnow=staticTexture(512,512,T.RGBAFormat,snowHistory);
  historySnow.wrapS=historySnow.wrapT=T.RepeatWrapping;
  for(const texture of [historySnow,grain,field,lake,cord,streets]){
    texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
    texture.generateMipmaps=true;texture.needsUpdate=true;
  }
  // The optional alpine sky uses a separate, static cloud pattern.
  const projected=alpine?'float cloudShade(sampler2D tex,vec3 p,vec3 d,float t){return 0.;}':cloudShadow;
  return new T.ShaderMaterial({side:T.DoubleSide,uniforms:{...sky,...rig.uniforms,...forest,...walls.uniforms,field:{value:field},relief:{value:relief.tex},grain:{value:grain},historySnow:{value:historySnow},
    summitHeight:{value:sky.cloudOrigin.value.y},
    treeLine:{value:treeLine},
    snowCenter:{value:new T.Vector2(-100,-100)},streets:{value:streets},groom:{value:cord},lakeMask:{value:lake},seconds:{value:0}},
    vertexShader:snowDisplacement+projected+indirectSky+`varying vec3 p,n;
    uniform sampler2D grain;
    uniform float seconds;
    uniform vec3 sun;
    varying float cloudAmount;
    varying vec2 skyFlux;
    uniform vec2 snowCenter;

    void main(){
      p=position;n=normal;
      // The contact patch shares this shader. Unpack its static grid
      // and dynamic samples before lighting or terrain displacement.
      if(normal.y==-2.){
        p.xz=snowCenter+normal.xz;
        n=vec3(position.x,2.,position.z);
      }
      displaceSnow(p,n,cameraPosition);
      cloudAmount=cloudShade(grain,p,sun,seconds);
      skyFlux=skyTransfer(p.xz,sun);
      // Lower only the nine interior DEM vertices beneath the snow patch.
      if(n.y<1.5&&all(lessThan(abs(p.xz-snowCenter),vec2(3.))))p.y-=.28;
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
    fragmentShader:'uniform float edGrainNear,edGrainRange,edCliffRock,edCliffStart,edCliffSoft,edRidgeStrength,edGullyShade,edChannelDetail,edChannelSize,edRidgeReach,edPublicSky,edCloud,edCloudShadow,edGrooves,edPowder,edWind,edGlint,edScatter,edContact,edRuts,edOcclusion,edBounce,edHouse,edHaze;\n'+skyColor(alpine)+treeShadeGLSL+shadowGLSL+structureGLSL+buildingGLSL+wallContactGLSL+`
    uniform float edLakeLight,edRiderShade,edPisteWet,edPowderWet,edStoneWet;
    uniform sampler2D field,grain,lakeMask,groom,streets,relief,historySnow;
    uniform float summitHeight,treeLine;
    #ifdef SPRAY_SAMPLE
      ${projected}
      ${indirectSky}
    #else

      varying float cloudAmount;
      varying vec2 skyFlux;
    #endif
    varying vec3 p,n;
    float noise(vec2 q){return texture2D(grain,q/256.).r-.5;}
    `+waterGLSL+`
    void main(){
      vec3 eye=p-cameraPosition;
      float dist=length(eye);
      vec3 ray=eye/dist;
      vec4 tex=texture2D(field,p.xz/6000.);
      vec2 g=(tex.rg*255.-128.)/34.;
      if(n.y>1.5)g+=n.xz;
      float surveyRange=max(abs(p.x-3000.),abs(p.z-3000.));
      float local=step(surveyRange,2999.);
      vec3 up=mix(normalize(n+vec3(0.,.001,0.)),normalize(vec3(-g.x,1.,-g.y)),local);
      float rangeMix=smoothstep(3020.,3250.,surveyRange);
      // Local snow uses the full survey. Only the outer ranges need
      // the horizon normal, curvature and occlusion sample.
      vec4 ridge=vec4(128./255.,128./255.,0.,.5);
      if(rangeMix>0.)ridge=textureLod(relief,clamp((p.xz+27025.)/60050.,1.5/1201.,1199.5/1201.),0.);
      vec2 grade=(ridge.rg*255.-128.)/84.;
      float crest=ridge.a-.5;
      up=normalize(mix(up,normalize(vec3(-grade.x,1.,-grade.y)),rangeMix));
      ${snowGrain}
      float crystal=noise(q*vec2(18.,42.));
      vec4 pass=texture2D(groom,${pisteGrid.uv});
      float packedLevel=pass.r;
      float run=local*smoothstep(${feather[0]},${feather[1]},packedLevel);
      // The map mask still rounds off at each station. The ribs go
      // straight through the centre and feather out at forks.
      float lane=(255.*pass.g-128.)*.1;
      float alignment=smoothstep(.60,.98,pass.b);
      float phase=62.*lane;
      float ridges=edGrooves*sin(phase)*alignment*(1.-smoothstep(4.,11.,dist));
      #ifndef SPRAY_SAMPLE
        ridges*=1.-smoothstep(1.1,3.14,fwidth(phase));
      #endif
      vec2 grooves=vec2(10.*lane,.18*(p.x-p.z));
      float cuts=run>0.?noise(grooves)*alignment:fleck;
      float crust=crystal+.58*cuts*(1.-run);
      drift*=1.12-.98*run;
      fleck*=1.06-.78*run;
      crust=mix(crust,.68*ridges,run);
      float m=dot(up,sun)+(.10*fleck+.052*crust)*(1.-.8*rangeMix);
      #ifdef SPRAY_SAMPLE
        vec2 shade=vec2(0.);
      #else
        vec2 shade=shadow(p,up);
      #endif
      float centerDist=distance(p,structureCenter);
      float occlusionByHouse=buildingShade(p,centerDist);
      shade.x=max(shade.x,max(occlusionByHouse,structureShadow(p,centerDist)));
      // The horizon drives the broad sky fill. A passing rider, tree or
      // tower can block sunlight without adding light back to the snow.
      float exposureToSky=1.-smoothstep(.0,.03922,tex.b)*local;
      exposureToSky*=1.-rangeMix*smoothstep(.04,.96,ridge.b);
      // Keep relief shadows, but let individual crowns replace the
      // broad shadow cast by a filtered stand on the distant snow.
      float standBlend=local*smoothstep(520.,1440.,dist);
      if(standBlend>0.){
        float blocked=textureLod(distant,p.xz/6000.,0.).r;
        exposureToSky=mix(exposureToSky,1.-smoothstep(.0,.04,blocked),.69*standBlend);
      }
      // Detailed fir lighting

      float treeDist=firReach>0.?centerDist:dist;
      float nearFir=local*(1.-(firReach>0.?smoothstep(.74*firReach,firReach,treeDist):smoothstep(44.,88.,dist)));
      vec2 fir=vec2(0.);
      float treeShadow=0.;
      if(nearFir>0.){
        float openHeight;
        if(firReach>0.){
          fir.x=firMask(p);
          if(dist<60.)fir.y=firShade(p,dist,true).y;
          openHeight=branchClearance(p.xz);
        }else{
          fir=firShade(p,dist,false);
          openHeight=textureLod(distant,p.xz/6000.,0.).r;
        }
        // The map stores height above the snow as a fraction of
        // 63.75 m. Retain the broad 2.5 m transition, but let small
        // nearby crests block some of the beam over the first 68 cm.
        float skyOpen=1.-smoothstep(0.,.03922,openHeight);
        skyOpen*=1.-.22*smoothstep(0.,.68/63.75,openHeight);
        exposureToSky=mix(exposureToSky,skyOpen,nearFir);
        treeShadow=nearFir*skyOpen*fir.x;
      }
float daylight=smoothstep(0.,.035,sun.y);
      float horizonLightLevel=exposureToSky*daylight;
      float light=max(0.,exposureToSky-treeShadow)*(1.-shade.x)*daylight;
      // End fir lighting
      // The plume samples the surface with a separate point vertex shader.
      #ifdef SPRAY_SAMPLE
        float cloudAmount=cloudShade(grain,p,sun,seconds);
        vec2 skyFlux=skyTransfer(p.xz,sun);
      #endif
      float openLight=light;
      light*=1.-edCloud*(1.-edPublicSky)*edCloudShadow*cloudAmount;
      float diffuse=smoothstep(-.07,.75,m)*light;
      // Preserve gentle relief when near-vertical noon light saturates
      // the diffuse term. Use the surveyed gradient along the sun azimuth.
      float gentle=smoothstep(.90,.98,up.y);
      diffuse*=1.-rangeMix*noon*gentle*clamp(.11-1.36*dot(up.xz,sun.xz/max(length(sun.xz),.001)),0.,.34);
      float skyFill=.61+.39*up.y;
      vec3 snow=vec3(.265,.36,.55)*skyFill+vec3(.75,.407,.176)*diffuse;
      float reflection=dot(reflect(ray,up),sun);
      float sheen=pow(max(0.,reflection),12.);
      snow+=vec3(.18,.097,.052)*light*sheen*(.74+fleck);
      snow+=.139*fleck+.054*drift+.043*crust;
      ${rockCover}
      float slope=1.-up.y;
      float exposure=smoothstep(.025,.21,slope);
      vec3 col=snow;
      float ridgeShade=0.;
      float woods=tex.a*local*(1.-.52*standBlend);
      if(rock>0.||local<.5){
        // Wind-scoured ribs expose rock. Snow collects in concave gullies.
        // Oblique bedding follows elevation. Two scales of frost break up
        // slopes without changing the surveyed silhouette or the contact map.
        float fold=noise(p.xz*.006)+.35*noise(q*.021);
        float level=p.y+.13*p.x-.21*p.z;
        vec2 bed=vec2(.84*p.x+.54*p.z,level+19.*fold);
        float strata=noise(bed*vec2(.018,.081))+.52*noise(bed*vec2(.039,.19));
        float erosion=slope+.21*crest+.12*strata+.048*fold;
        float bare=smoothstep(.11,.34,erosion);
        // The first DHM25 ridges still cover many pixels. Pick out the
        // surveyed shoulders and gullies here, then fade the extra contrast
        // before the far skyline. Leave shallow snowfields unbroken.
        float ridgeDetail=1.-smoothstep(5400.,15300.,dist);
        float ribs=smoothstep(.03,.142,slope)*smoothstep(.035,.19,erosion+.055*strata);
        bare=max(bare,.57*ribs*ridgeDetail);
        rock=mix(rock,bare,rangeMix);
        // At flying distance, snow fills shallow breaks between outcrops.
        // Fade into the existing close rock and leave steep walls exposed.
        const float shelfSnow=1.;
        float shelf=shelfSnow*smoothstep(28.,150.,dist)*(1.-smoothstep(.30,.51,slope))
          *(1.-smoothstep(3500.,6500.,dist));
        rock*=1.-shelf*(.12+.13*(1.-rock));
        float reliefShade=.45*crest+.018*fold+.028*strata;
        reliefShade+=ridgeDetail*(.11*crest+.018*fold+.02*strata);
        // A shallow lee slope receives less skylight where the ground
        // folds in. Use the same measured curvature as the exposed ribs.
        float hollow=smoothstep(.005,.24,-crest)*(1.-exposure);
        snow*=1.+rangeMix*(reliefShade-.16*hollow);
        // Cool slate under skylight. Keep a hint of peach on lit ledges.
        vec3 stone=vec3(.045,.068,.11)+.052*drift+.084*fleck
          +mix(vec3(.198,.184,.166),vec3(.19,.205,.22),noon)*diffuse;
        stone*=1.+.38*strata*exposure+.14*fold;
        // Mid-distance snow settles on ledges. The texture mip chain
        // averages out the narrow seams toward the horizon.
        float band=smoothstep(.06,.42,strata-.18*fold);
        float ledges=band*exposure*smoothstep(18.,110.,dist);
        stone=mix(stone,snow,ledges*(.36+.22*up.y));
        float fissure=1.-smoothstep(-.28,-.09,facet);
        float ledge=smoothstep(.09,.31,facet);
        if(stoneFade>0.){
          vec2 joints=vec2(.82*p.x+.57*p.z,level+.085*facet);
          float grain=noise(joints*vec2(18.,74.))+.47*noise(joints*vec2(53.,132.));
          stone+=stoneFade*(stone*(facet*1.06-.29*fissure+.04+.37*grain)
            +vec3(.057,.069,.089)*ledge+vec3(.003,.007,.015)
            +vec3(.023,.024,.026)*diffuse*(1.-smoothstep(.33,.48,slope)));
        }
        // Meltwater darkens the slate between snow ledges. The sky
        // reflects at a shallow angle, with tighter sun glints on ridges.
        float wetStone=edStoneWet*(1.-smoothstep(190.,980.,dist))*(1.-.7*ledges);
        if(wetStone>0.){
          float face=clamp(.78+.58*strata+.83*fleck,.22,1.);
          face*=1.+stoneFade*(.43*ledge-.75*fissure);
          float grazing=1.-clamp(-dot(ray,up),0.,1.);
          float rim=grazing*grazing;
          float gloss=sheen*sheen;
          float beam=light*smoothstep(.0,.22,m)*(.12*sheen+.44*gloss*gloss);
          float skyReturn=(.012+.16*rim*rim)*skyFill*(.25+.75*daylight);
          vec3 shine=vec3(.49,.72,1.)*skyReturn+mix(vec3(1.,.61,.34),vec3(1.,.95,.86),noon)*beam;
          stone+=wetStone*face*(shine-stone*vec3(.28,.24,.18));
        }
        col=mix(snow,stone,rock);
        ${ridgeDetail}
      }
      // Introduce the broad canopy tint more gradually than the detailed
      // shadows fade. Skip the four crown samples on untinted near snow.
      woods*=smoothstep(44.,132.,dist);
      // A forest texel follows the nearest stems. Resolve gaps between actual
      // crowns near the camera, retaining direct and contact shadows.
      if(nearFir>0.&&woods>0.){
        ivec2 base=ivec2(floor(p.xz/12.-.5));
        float cover=0.;
        // Each stem is at least 2 m inside its cell, so no other cell
        // can cast a crown wider than the 8 m search radius here.
        for(int j=0;j<2;j++)for(int k=0;k<2;k++){
          ivec2 cell=base+ivec2(j,k);
          if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,ivec2(500))))continue;
          vec4 stem=stemAt(cell);
          if(stem.w>0.)cover=max(cover,1.-smoothstep(.20,.25,distance(p.xz,stem.xz)/stem.w));
        }
        woods*=mix(1.,cover,.34*nearFir);
      }
      // End crown gaps
      float tint=mix(.79,.45,smoothstep(42.,140.,dist));
      vec3 firColor=vec3(.04,.071,.11)+.09*diffuse;
      col=mix(col,firColor+.1*fleck,woods*tint);
      float snowDetail=1.-smoothstep(230.,850.,dist);
      float coverage=local*(1.-run)*(1.-smoothstep(.14,.62,rock))*(1.-smoothstep(.16,.87,woods));
      // Pixel footprint in metres. Keep broad banks and old ski cuts at every
      // distance. Fade only the small ridges and grain, including grazing views.
      float sourceFade=1.-smoothstep(8.,42.,dist);
      float fine=1.-smoothstep(5.6,16.5,dist/edGrainRange);
      #ifndef SPRAY_SAMPLE
        vec2 footprint=fwidth(p.xz);
        fine*=1.-smoothstep(.025,.135,max(footprint.x,footprint.y)/edGrainRange);
      #endif
      float enabled=min(edGrainNear,1.);
      float detailFade=mix(sourceFade,fine,enabled);
      float powderMix=edPowder*coverage*snowDetail;
      float ripple=0.,rim=0.;
      if((coverage>0.&&snowDetail>0.)||(run>0.&&run<1.&&detailFade>0.)){
        // Fresh powder catches light in broad, wind-shaped pillows. Keep
        // the original hard flecks for stone, roads and compacted pistes.
        vec2 wind=vec2(.87*q.x+.49*q.y,.87*q.y-.49*q.x);
        // Recover roughness and slope from the same filtered wind sample.
        vec4 windPatch=texture2D(grain,(wind+.22*drift)/16.)-.502;
        float folds=.52*windPatch.a+.42*drift;
        ripple=windPatch.r;

        // Let the sun pick out a broad snow surface as the camera climbs.
        // Only filter the lighting normal. Keep the DEM, shadow visibility,
        // exposed stone, trees and groomed edges at their original resolution.
        const float aerialSoftness=1.;
        float aerial=aerialSoftness*local*smoothstep(23.,68.,-eye.y)
          *(1.-smoothstep(300.,750.,dist))*(1.-smoothstep(.13,.27,slope));
        vec3 powderUp=up;
        if(aerial>0.){
          vec2 broad=(textureLod(field,p.xz/6000.,1.65).rg*255.-128.)/34.;
          powderUp=normalize(mix(up,normalize(vec3(-broad.x,1.,-broad.y)),.65*aerial));
        }
        float contour=(.069+.053*detailFade)*folds+.011*ripple*detailFade+.034*drift;
        // Keep the broad slope normal. Suppress the painted wind streaks,
        // especially under grazing light where they also perturb the diffuse term.
        const float softness=1.;
        float cushion=softness*(1.-smoothstep(22.,mix(54.,210.,daylight),dist));
        contour*=1.-.68*cushion;
        contour*=1.-.82*aerial;
        float softLight=light*smoothstep(-.07,.75,dot(powderUp,sun)+contour+.012*crust*(1.-aerial));
        vec3 soft=powderLight(.61+.39*powderUp.y,softLight);
        soft+=vec3(.125,.085,.055)*light*sheen*(.72+.36*fleck*(1.-aerial));
        // Let fine wind pillows merge in open shade at flight distances.
        // Keep the slope lighting, tree shadows and close snow relief.
        float airShade=(1.-daylight)*smoothstep(18.,67.,dist)*(1.-smoothstep(320.,700.,dist));
        // Reuse the filtered snow grains. Wind breaks the crests into
        // short ridges. Smooth them into the broad snowfield at distance.
        // Favour shallow hollows over bright dots on every crest.
        rim=smoothstep(.12,.48,ripple+.30*fleck+.16*crystal);
        float textureFade=detailFade*(1.-aerial);
        // Model the two sides of a tiny wind lip with the existing filtered
        // noise channels. Shadow and light change together, without glitter.
        float textureFacing=dot(windPatch.gb,vec2(.87*sun.x+.49*sun.z,.87*sun.z-.49*sun.x));
        float crustDetail=.14*textureFacing+.07*ripple+.046*crystal;
        soft+=edGrainNear*textureFade*clamp(crustDetail,-.112,.086)*(.50+.50*light);
        soft+=textureFade*(.046*fleck+.044*crust+.024*ripple+.012*(rim-.12))
          +contour*mix(.78,.16,airShade);
        soft+=vec3(.022,.021,.016)*airShade;
        // Diffuse sky bounce lifts cool half-tones while preserving highlights.
        soft+=vec3(.044,.042,.033)*cushion*(1.-smoothstep(.42,.81,soft.g));
        // A continuous wind crust runs through the shaded and sunlit snow.
        vec3 crustField=windPatch.gba;
        vec2 lee=vec2(.87*sun.x+.49*sun.z,.87*sun.z-.49*sun.x);
        float windLight=dot(lee,crustField.xy);
        float reliefFade=cushion*(1.-aerial)*mix(1.,.40+.60*fine,enabled);
        float leeShade=.166*min(0.,windLight)+.079*max(0.,windLight);
        soft+=edWind*reliefFade*(leeShade*(.52+.48*light)+.047*crustField.z-.019);
        float crystals=smoothstep(.56,.76,crust)*(1.-smoothstep(3.,11.,dist));
        soft+=vec3(.102,.098,.091)*edGlint*crystals*(.56+light*(.28+sheen));
        ${alpine?powderRipples:""}
        // Snow fills small pockets of stone on gentler pitches. Retain
        // exposed cliffs, canopy shade and the original distant landscape.

        col=mix(col,soft,powderMix);
        up=mix(up,powderUp,coverage);
      }
      // End powder
      if(run>0.){
        // Snowcat passes smooth the surface. Use the same skylight and
        // sunlight as loose snow, fading into the same distant snow material.
        vec3 groomed=powderLight(skyFill,diffuse);
        groomed+=vec3(.125,.085,.055)*light*sheen*(.72+.36*fleck);
        // Under low sun the warm reflection gives way to shadow sooner.
        float scatter=1.-smoothstep(18.,mix(55.,125.,noon),dist);
        groomed+=vec3(.065,.065,.052)*(1.-smoothstep(.44,.82,groomed.g))*scatter;
        // A fine scattering layer brightens packed snow without flattening
        // shadows or blowing out the sunlit side of a run.
        groomed+=(vec3(.020,.019,.015)+vec3(.043,.10,.115)*diffuse)
          *(1.-smoothstep(.74,.96,groomed.g))*scatter;
        groomed+=.029*fleck+.015*drift+.038*crust;
        groomed+=edGrainNear*fine*(.086*fleck+.047*crystal+.018*cuts)*(.52+.48*light);
        float lip=4.*run*(1.-run);
        // Overlapping snowcat passes leave broad seams as well as fine ribs.
        float grooming=alignment*smoothstep(.20,.49,abs(fract(.22*lane)-.5));
        groomed+=detailFade*(.164*edGrooves*cuts+.037*crystal)-scatter*(.046*grooming+.005);
        col=mix(col,mix(snow,groomed,snowDetail),run);
        // Uneven snow gathers at the edge of the last pass.
        col+=lip*detailFade*(.103*ripple+.133*fleck+.044*crystal+.028*(rim-.16));
      }
      // Shallow paths through snow favour the incoming ray direction.
      // Approximate their exit radiance with the incidence / escape
      // factor of a half-space. Resolve neither individual grains nor
      // the singular grazing limit. Keep the existing sun visibility.
      float facingSun=dot(up,sun);
      float entry=max(facingSun,0.);
      float escape=max(-dot(up,ray),.055);
      float forwardSnow=clamp(dot(ray,sun),0.,1.);
      float transport=.313*forwardSnow*entry/((1.06-forwardSnow)*(entry+escape));
      float snowLayer=(coverage+.48*run)*snowDetail*light;
      col+=vec3(.093,.112,.107)*min(transport,1.35)*edScatter*snowLayer;
      ${roadGLSL}
      float wet=texture2D(lakeMask,p.xz/6000.).r*local;
      float edge=wet+.16*fleck+.033*crust;

      if(wet>.02){
        // Fade the near snow response over the same distances as the
        // bank. Keep a slight cool tint on the level, wind-packed ice.
        vec3 shelf=snow*vec3(.982,.992,1.005);
        vec3 crustLight=frozenLake(p,ray,dist,light,daylight,shelf,edLakeLight*(1.-snowDetail));
        col=mix(col,crustLight,smoothstep(.04,.97,edge));
      }
      #ifndef SPRAY_SAMPLE
      // Reuse the snow's mip-filtered grain. The brightest facets stay
      // fixed in the snow and catch more light near the reflection angle.
      float clearSnow=local*(1.-smoothstep(0.,.12,max(max(rock,woods),max(road,wet))));
      float glint=smoothstep(.432,.498,crystal)*light*smoothstep(.03,.38,facingSun);
      glint*=clearSnow*(1.-smoothstep(4.,13.,dist))*(.12+.88*smoothstep(-.45,.96,reflection));
      col+=vec3(.104,.099,.093)*edGlint*glint;
      #endif
      // Thin cloud scatters light over open snow. Blend into the broader
      // sky fill used on distant slopes as the local snow detail fades.
      float fill=(openLight-light)*smoothstep(-.07,.75,m)*(1.-max(rock,woods));
      col+=vec3(.275,.195,.118)*fill*(.2+.8*smoothstep(12.,145.,dist));
      col*=1.-.34*shade.y;
      col*=1.-min(.285,riderContact)*edRiderShade*(1.-.77*light);
      // The coarse horizon already dims direct sun. Give nearby eaves the
      // same cool return as tree shade only while the sun clears the ridge.
      if(occlusionByHouse>0.){
        float overhead=textureLod(distant,p.xz/6000.,0.).r*63.75;
        float reliefSun=daylight*(1.-smoothstep(7.,12.,overhead));
        float incident=smoothstep(.01,.31,facingSun);
        col*=1.-edHouse*vec3(.21,.184,.15)*occlusionByHouse*reliefSun*incident*(1.-nearFir*fir.x);
      }

      // Crossfade the compact root shade into textured snow up close.
      // Keep the original shade on bare surfaces and at a distance.
      float wallSnow=1.-smoothstep(.02,.4,max(wet,max(road,rock)*(1.-run)));
      float treeContact=.29*fir.y*(1.-wallSnow*(1.-smoothstep(30.,45.,dist)));
      col*=1.-nearFir*min(.44,treeContact+.09*fir.x*smoothstep(0.,.035,sun.y));
      // A ridge blocks the sun. It cannot add skylight to a patch of
      // snow while the adjacent, exposed patch gets none of that fill.
      float shelter=1.-smoothstep(.75,.995,up.y);
      float twilight=(1.-daylight)*(.375-.28*shelter+.095*dot(up.xz,sun.xz));
      float blocked=daylight-horizonLightLevel;
      col*=1.+twilight-blocked*(.062+.14*shelter);
      col=mix(col,col*vec3(.86,.99,1.06)+vec3(.04,.065,.072),noon);

      // Powder and grooming cover some of the stone. Keep the same snow
      // fraction for shadows and reflections so shaded ledges have no halo.
      float snowFraction=1.-rock*(1.-powderMix)*(1.-run);
      float drySnow=min(snowFraction,1.-smoothstep(.02,.4,road*(1.-run)));
      float surfaceSnow=min(drySnow,1.-smoothstep(.02,.4,wet));
      float litSnow=mix(surfaceSnow,drySnow,edLakeLight*step(.0001,wet));
      // Overlapping silhouettes interrupt the same beam only once.
      float occluded=max(blocked,max(nearFir*fir.x,shade.x)*daylight);
      col*=1.-litSnow*vec3(.272,.248,.217)*occluded;
      // Snow returns part of the sunlight seen by nearby banks. Keep it
      // separate from local direct visibility so a cast shadow cannot
      // switch this fill on. Constrain bounce to the available sky budget.
      float returned=min(skyFlux.x,skyFlux.y)*daylight;
      vec3 skyCut=vec3(.82,.84,.90)*skyFlux.x;
      vec3 bankFill=vec3(.73,.57,.43)*returned;
      col*=1.-(edOcclusion*skyCut-edBounce*bankFill)*(1.-.74*diffuse);
      // Moderate the brightest midday fill. Preserve warm direct glints.
      col*=1.-.113*noon*litSnow*(1.-smoothstep(.83,1.24,col.g));
      // Ambient occlusion at the snow line, independent of cast shadows.
      // Share the wall fill, retaining the small, uneven root footprint.
      // Where masks overlap, use the strongest contact only.
      float rootFill=.94*sqrt(fir.y);
      float foundation=max(wallProfile(p.xz,dist)*(1.-smoothstep(30.,45.,dist)),rootFill);
      if(n.y>2.){
        float cap=smoothstep(.035,.22,n.y-2.);
        foundation*=1.-.8*cap;
        float flank=smoothstep(.04,1.4,dot(n.xz,n.xz));
        col*=1.+.11*cap-.23*flank;
      }
      if(foundation>0.&&dist<45.){
        float clumps=noise(p.xz*3.7)+.55*noise(p.xz*12.)+.24*noise(p.xz*29.);
        col+=edContact*wallSnow*snowLine(col,foundation,.67*clumps+.33*fleck,dist);
      }

      // Reconstruct past traffic in mountain space. Each lattice follows
      // one horizontal axis. Blend based on the broad downhill direction.
      #ifndef SPRAY_SAMPLE
      float closeSnow=local*wallSnow*(1.-smoothstep(35.,123.,dist));
      vec2 dpX=dFdx(p.xz),dpY=dFdy(p.xz);
      float lod=.5*log2(max(.00001,max(dot(dpX,dpX),dot(dpY,dpY))))+3.83;
      vec2 change=vec2(dFdx(pass.a),dFdy(pass.a));
      if(closeSnow>.001){
        vec2 uv=p.xz+.10*vec2(drift,drift+.22*fleck);
        vec2 fallLine=textureLod(field,p.xz/6000.,3.).rg-.502;
        float alongX=smoothstep(-.04,.04,abs(fallLine.x)-abs(fallLine.y));
        float shoulder=smoothstep(.00,.20,packedLevel)*(1.-run);
        float lip=4.*run*(1.-run);
        vec4 bank=textureLod(historySnow,uv/27.,lod)-.502;
        vec4 cut=textureLod(historySnow,uv.yx/32.+.41,lod-.26)-.502;
        vec2 grooves=mix(bank.rg,cut.rg,alongX);
        float edgeLight=mix(sun.x,sun.z,alongX)*grooves.x;
        float imprint=.53*grooves.y+.61*edgeLight*(.31+.69*light);
        float lay=clamp(.48+1.4*drift+.55*fleck,0.,1.);
        float traffic=.03+.19*lay+.85*shoulder;
        // Keep old turns in the powder only. Live tracks are a separate layer.
        float crossCut=mix(cut.g,bank.g,alongX);
        float crossed=.67*crossCut*(1.1*shoulder+.71*smoothstep(.08,.38,drift));
        float chips=dot(bank.ba+.57*cut.ab,sun.xz);
        vec4 fine=textureLod(historySnow,uv/11.6,lod+1.37)-.502;
        vec2 small=fine.ba;
        float bankShadow=dot(small,sun.xz);
        // Flat lift aprons are compacted. Loose snow collects in the
        // berm of a descent. Keep the open powder between them smooth.
        float steep=smoothstep(.035,.20,dot(fallLine,fallLine)*56.);
        float apron=.49+.51*steep;
        float roughness=.22+.40*lay+1.48*shoulder+.82*lip+min(1.5,foundation*4.);
        float broken=(1.06*chips+.74*bankShadow)*mix(.69,1.,light)*roughness;
        float ruts=(1.-.65*run)*broken;
        ruts+=(imprint*traffic+crossed+(.40*fine.g+.26*fine.r*sun.x)*(.14+.72*shoulder))*(1.-smoothstep(.06,.50,run));
        ruts+=.068*crystal*(1.-smoothstep(6.,15.,dist));
        // Recover the bank gradient from the height channel.
        float area=dpX.x*dpY.y-dpX.y*dpY.x;
        vec2 slope=(change.x*dpY.yx-change.y*dpX.yx)*vec2(-1.,1.);
        if(abs(area)>1e-8)ruts+=clamp(dot(slope,sun.xz)/area,-.38,.38)*(.24+.73*light);
        ruts+=.18*pass.a-.125*lip;
        ruts+=lip*(.12*fleck+.15*drift-.11);
        float worked=mix(.68+.32*light,1.,max(run,shoulder));
        float clumped=mix(worked,1.14,clamp(foundation*3.,0.,1.));
        col*=1.+edRuts*closeSnow*apron*clumped*clamp(ruts,-.52,.40);
      }
      #endif

      // Direct exposure separates sunlit banks from cast shade. The
      // high snowline stays white and distant ridges fall into blue air.
      float winter=smoothstep(.035,.26,sun.y);
      float iceShade=1.-smoothstep(.04,.63,diffuse);
      float reflectance=litSnow*(1.-woods)*winter;
      col*=1.+reflectance*(vec3(.245,.228,.202)*diffuse-vec3(.11,.107,.095)*iceShade);
      col*=1.-winter*occluded*vec3(.145,.130,.121);
      col+=winter*smoothstep(160.,830.,dist)*litSnow*(1.-woods)*vec3(.08,.084,.135)*diffuse;
      // A compressed piste carries a tighter reflection than powder.
      // Filter the film with the existing snow grain and piste mask.
      float film=surfaceSnow*(1.-woods)*(1.-smoothstep(85.,370.,dist))*mix(edPowderWet,edPisteWet,run);
      if(film!=0.){
        float glancing=1.-clamp(-dot(ray,up),0.,1.);
        float fresnel=glancing*glancing;
        fresnel*=fresnel;
        float lobe=sheen*sheen;
        float streak=mix(.26*sheen+.07*lobe,.15*sheen+.62*lobe*lobe,run);
        float grainMask=clamp(1.+.68*drift+.42*fleck+.29*run*cuts,.55,1.35);
        vec3 wetSun=mix(vec3(1.,.56,.29),vec3(1.,.94,.83),winter);
        vec3 wetSky=vec3(.53,.74,1.)*(.24+.76*winter)*(.48+.52*light);
        vec3 specularFilm=wetSky*(.018+fresnel*mix(.145,.27,run))+wetSun*light*streak;
        // Compress the added specular light on already bright snow.
        // Keep detail in the reflection even at the top of the slider.
        float headroom=clamp(1.17-dot(col,vec3(.213,.715,.072)),.19,1.);
        vec3 reflectionGain=film*specularFilm*grainMask;
        col+=reflectionGain*headroom/(headroom+reflectionGain)-col*film*mix(.083,.125,run);
      }
      // Roll off bright spring snow gradually, keeping surface detail
      // in full sun. Leave the original late-afternoon grade intact.
      vec3 bright=max(col-.78,vec3(0.));
      col-=noon*bright*bright/(bright+.19);
      float haze=1.-exp(-dist*.000113);
      // Limit airlight to preserve sunlit snow and shaded relief on
      // the plateau as well as on high peaks.
      haze=mix(haze,.49*(1.-exp(-dist*.000095)),smoothstep(1700.,5800.,dist));
      // Thin the veil over distant slopes except in the low sun.
      haze*=mix(.82,.92,(1.-noon)*smoothstep(.5,.88,dot(ray,sun)));
      vec3 horizonLight=sky(ray);
      vec3 fog=mix(mix(vec3(.24,.32,.53),vec3(.3,.51,.82),noon),horizonLight,.085+.38*pow(max(0.,dot(ray,sun)),5.)+.25*haze);
      ${alpine?alpineGrade:valleyLight}
      // Wind cuts into exposed high faces. Mip-filtered bands separate
      // snow ribs and slate outcrops even beyond the playable survey.
      float crag=smoothstep(.034,.16,1.-up.y)*smoothstep(170.,780.,dist);
      col*=1.+crag*(.21*drift+.33*fleck+.17*(diffuse-.5));
      col*=1.-vec3(1.39,.98,.47)*ridgeShade;
      float layers=smoothstep(95.,1370.,dist)*winter*(1.-smoothstep(3400.,11000.,dist));
      fog=mix(fog,vec3(.59,.68,.81),.68*layers);
      haze+=.07*layers*smoothstep(140.,1210.,summitHeight-p.y)*(1.-haze);
      // Cut the pale veil above valleys. Existing terrain curvature and
      // sunlight separate exposed snow ribs from the shaded channels.
      if(dist>900.){
        float reliefGain=smoothstep(900.,2800.,dist)*(1.-smoothstep(13500.,24000.,dist))*daylight;
        float crown=1.-smoothstep(160.,1150.,summitHeight-p.y);
        float spine=clamp(3.8*crest,-1.,1.)*rangeMix;
        float slopeKey=clamp(diffuse*1.5+.34*spine,0.,1.);
        haze*=1.-reliefGain*(.12+.22*crown);
        col*=1.+reliefGain*(.135*spine-.11*(1.-slopeKey));
        // Low-angle light warms the exposed upper slopes, limited by
        // available highlight headroom. A blocked sun contributes nothing.
        float rim=crown*litSnow*light*smoothstep(-.04,.38,m)*(.66+.34*slopeKey);
        vec3 glow=mix(vec3(.39,.185,.065),vec3(.24,.22,.19),winter);
        col+=reliefGain*rim*glow*max(vec3(0.),1.05-col);
      }
      // Sky light stays blue on the lee side, while distant layers
      // converge on the horizon colour without bleaching the middle ridge.
      if(rangeMix>0.){
        float daylightSnow=rangeMix*winter*litSnow*(1.-woods);
        float cool=daylightSnow*(1.-diffuse);
        float flank=daylightSnow*light*smoothstep(.035,.405,.237-dot(up.xz,sun.xz)-.94*crest);
        col*=1.-vec3(.55,.34,.115)*flank;
        col*=1.-vec3(.36,.144,.012)*cool;
      }
      if(dist>2500.){
        float depth=smoothstep(2500.,14000.,dist)*winter;
        fog=mix(fog,vec3(.225,.42,.745),.88*depth*(1.-smoothstep(15000.,26500.,surveyRange)));
        haze+=.45*depth*(1.-haze);
      }
      gl_FragColor=vec4(mix(max(col,vec3(.003)),fog,min(1.,haze*edHaze)),1.);
      #ifdef SPRAY_SAMPLE
        gl_FragColor.a=smoothstep(.04,.41,diffuse);
      #endif
      #include <colorspace_fragment>
    }`});
}
// Tiles share exact boundary samples at full detail. A vertical skirt
// hides the gap wherever two levels of detail meet.
function grid(x,z,size,step,height,skirt=0,reuse=false){
  const count=size/step,N=count+1+(skirt?2:0);
  const Index=N*N<=65535?Uint16Array:Uint32Array;
  const pos=new Float32Array(N*N*3),idx=new Index((N-1)*(N-1)*6);
  let k=0;
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const X=x+clamp(i-Number(!!skirt),0,count)*step,Z=z+clamp(j-Number(!!skirt),0,count)*step;
    const a=j*N+i;
    pos[a*3]=X;pos[a*3+1]=height(X,Z)-((i*j===0||i===N-1||j===N-1)?skirt:0);pos[a*3+2]=Z;
    if(!reuse&&i*j){
      idx[k++]=a-N-1;idx[k++]=a-1;idx[k++]=a-N;
      idx[k++]=a-N;idx[k++]=a-1;idx[k++]=a;
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(pos,3));
  geo.setIndex(new T.BufferAttribute(idx,1));
  if(!skirt)refitNormals(geo);
  return geo;
}
// Partition the original grid indices into small patches. A single 250 m
// near tile can otherwise submit 32k triangles behind the chase camera.
function patches(geo,layout){
  const pos=geo.attributes.position,N=Math.sqrt(pos.count),step=6;
  const out=[],values=pos.array,bounds=layout?new T.Box3():null;
  for(let z=0;z<N-1;z+=step)for(let x=0;x<N-1;x+=step){
    const box=new T.Box3(),end=Math.min(x+step,N-1),bottom=Math.min(z+step,N-1);
    // Each strip is contiguous. Write it directly into its final typed
    // array so crossing a tile boundary doesn't box thousands of indices.
    const row=(end-x)*6,shared=layout?.[out.length];
    const indices=shared??new geo.index.array.constructor(row*(bottom-z));
    // Grid x and z increase monotonically, including the skirt.
    // Only the vertical bounds need a scan of the whole patch.
    let low=Infinity,high=-Infinity;
    for(let j=z;j<=bottom;j++){
      for(let i=x;i<=end;i++){
        const y=values[3*(j*N+i)+1];
        low=Math.min(low,y);high=Math.max(high,y);
      }
      if(shared||j===z)continue;
      const start=((j-1)*(N-1)+x)*6;
      indices.set(geo.index.array.subarray(start,start+row),(j-z-1)*row);
    }
    const a=3*(z*N+x),b=3*(bottom*N+end);
    box.min.set(values[a],low,values[a+2]);
    box.max.set(values[b],high,values[b+2]);
    bounds?.union(box);
    if(layout&&!shared)layout.push(indices);
    out.push({box,indices});
  }
  if(bounds){
    geo.boundingBox=bounds;
    // Reuse the tile bounds instead of scanning the position buffer
    // again for the sphere centre. Keep the same sort key and radius.
    const sphere=geo.boundingSphere=new T.Sphere();
    const center=bounds.getCenter(sphere.center);
    let radiusSq=0;
    for(let i=0;i<values.length;i+=3){
      const dx=center.x-values[i],dy=center.y-values[i+1],dz=center.z-values[i+2];
      radiusSq=Math.max(radiusSq,dx*dx+dy*dy+dz*dz);
    }
    sphere.radius=Math.sqrt(radiusSq);
  }
  return out;
}
export function visibleIndices(geo,entries){
  const stream=visibleStream(geo);
  // A bit per patch lets us skip rebuilding an unchanged draw. A group
  // inside one frustum plane needs no more tests against that plane.
  const groups=[];
  for(let first=0;first<entries.length;first+=16){
    const end=Math.min(first+16,entries.length),box=new T.Box3();
    let dynamic=false;
    for(let i=first;i<end;i++){
      box.union(entries[i].box);
      if(entries[i].tile||entries[i].edge)dynamic=true;
    }
    groups.push({first,end,box,dynamic,mask:-1});
  }
  function visibility(group,frustum){
    const {planes}=frustum,{first,end,box}=group;
    let mask=(1<<(end-first))-1;
    if(planes?.length===6){
      const lo=box.min,hi=box.max;
      for(let i=0;i<6;i++){
        const {normal:n,constant}=planes[i];
        const x=n.x<0,y=n.y<0,z=n.z<0;
        if(n.x*(x?lo.x:hi.x)+n.y*(y?lo.y:hi.y)+n.z*(z?lo.z:hi.z)+constant<0)return 0;
        if(n.x*(x?hi.x:lo.x)+n.y*(y?hi.y:lo.y)+n.z*(z?hi.z:lo.z)+constant>=0)continue;
        for(let j=first;j<end;j++){
          const {min:a,max:b}=entries[j].box;
          if(n.x*(x?a.x:b.x)+n.y*(y?a.y:b.y)+n.z*(z?a.z:b.z)+constant<0)mask&=~(1<<(j-first));
        }
        if(!mask)return 0;
      }
    }else{
      for(let j=first;j<end;j++)if(!frustum.intersectsBox(entries[j].box))mask&=~(1<<(j-first));
    }
    if(group.dynamic)for(let j=first;j<end;j++){
      const {tile,edge,full}=entries[j];
      if(tile&&tile.step!==25||edge&&(edge.step===2)!==full)mask&=~(1<<(j-first));
    }
    return mask;
  }
  return frustum=>{
    let changed=false;
    for(const group of groups){
      const mask=visibility(group,frustum);
      if(mask===group.mask)continue;
      changed=true;
      group.mask=mask;
      for(let j=group.first;j<group.end;j++)entries[j].show=!!(mask&(1<<(j-group.first)));
    }
    if(!changed)return;
    for(const {first,end,mask} of groups){
      if(!mask)continue;
      for(let j=first;j<end;j++)if(entries[j].show)stream.push(entries[j].indices);
    }
    stream.commit();
  };
}
// Bound the part of the stream invalidated by a patch entering the
// frustum. Chunks use 16-bit indices, reserving 0xffff for restart.
export function terrainBatches(scene,mat,entries){
  const groups=[],bounds=new T.Box3();
  let first=0,count=0;
  for(let i=0;i<entries.length;i++){
    const pos=entries[i].geo.attributes.position;
    if(i>first&&count+pos.count>65535){
      groups.push(batch(scene,mat,entries.slice(first,i)));
      first=i;count=0;
    }
    count+=pos.count;
    entries[i].geo.computeBoundingBox();
    bounds.union(entries[i].geo.boundingBox);
  }
  groups.push(batch(scene,mat,entries.slice(first)));
  // Preserve each original mesh's sort centre and thus its draw order.
  const sphere=bounds.getBoundingSphere(new T.Sphere());
  for(const {mesh} of groups)mesh.geometry.boundingSphere=sphere;
  return frustum=>{
    for(const {mesh,cull} of groups){cull(frustum);mesh.visible=mesh.geometry.drawRange.count>0;}
  };
}
function batch(scene,mat,entries){
  const staticGrid=mergeGeometries(entries.map(e=>e.geo));
  const Index=staticGrid.index.array.constructor;
  let vertex=0;
  const parts=[];
  for(const entry of entries){
    for(const patch of entry.parts??patches(entry.geo)){
      if(!(patch.indices instanceof Index))patch.indices=Index.from(patch.indices);
      for(let i=0;i<patch.indices.length;i++)patch.indices[i]+=vertex;
      patch.tile=entry.tile;
      parts.push(patch);
    }
    vertex+=entry.geo.attributes.position.count;
    entry.geo=null;
  }
  const mesh=new T.Mesh(staticGrid,mat);
  // Let opaque scenery and close snow fill depth before shading the
  // coarse survey and the much larger background meshes.
  mesh.frustumCulled=false;mesh.renderOrder=entries[0].tile?2:3;scene.add(mesh);
  return {mesh,cull:visibleIndices(staticGrid,parts)};
}
export function backdropGrid(i,j,height,tiles,ridges){
  const ring=Math.max(Math.abs(i),Math.abs(j));
  if(ring>1)return ridgeTile(i,j,ridges);
  const geo=grid(1+6000*i,1+6000*j,6000,50,height);
  return Math.abs(i)!==Math.abs(j)?
    stitchBackdrop(geo,patches(geo),i,j,height,tiles):{geo,parts:patches(geo)};
}
export function landscape(scene,land,mask,rig,forest,sky,alpine){
  const ridges=ridgeSplits(land.far,land.horizon),relief=ridgeLight(ridges,sky.sun.value);
  const walls=wallContact(land.roofs,land.lifts);
  const peak=mountain.summit;
  const origin=new T.Vector3(peak.x,land.height(peak.x,peak.z),peak.z);
  const light={...sky,cloudOrigin:{value:origin}};
  const mat=surface(land,mask,rig,forest,light,relief,alpine,walls),tiles=[],backdrop=[];
  atmosphere(scene,mat.uniforms.grain.value,light,alpine,mat.uniforms.seconds);
  const frustum=new T.Frustum(),vp=new T.Matrix4();
  const far=(x,z)=>{
    const d=Math.max(Math.abs(x-3001),Math.abs(z-3001))-3000;
    return T.MathUtils.lerp(land.height(x,z),land.far(x,z),clamp(d/100,0,1));
  };
  for(let z=1;z<6001;z+=250)for(let x=1;x<6001;x+=250){
    tiles.push({x,z});
  }
  for(let j=-5;j<=5;j++)for(let i=-5;i<=5;i++){
    if(i||j)backdrop.push(backdropGrid(i,j,far,tiles,ridges));
  }
  const distant=terrainBatches(scene,mat,backdrop);
  const coarse=terrainBatches(scene,mat,tiles.map(tile=>({tile,...transitionGrid(tile.x,tile.z,25,land.height)})));
  // All 2 m tiles share one immutable patch layout. Keep the bounds
  // and visible draw buffer local to each tile. Backdrop batches rebase
  // their indices in place and must never share this layout.
  const nearLayout=[];
  function draw(x,z,camera,t){
    mat.uniforms.seconds.value=t;
    walls.update(camera.position.x,camera.position.z);
    for(const tile of tiles){
      const dx=tile.x+125-x,dz=tile.z+125-z,d=dx*dx+dz*dz;
      tile.next=d<(tile.step===2?280*280:239*239)?2:d<1350*1350?10:25;
    }
    for(let i=0;i<tiles.length;i++){
      const tile=tiles[i],size=tile.next;
      const fine=size===10?detailEdges(tiles,i):0;
      if(size===tile.step&&fine===tile.fine)continue;
      tile.fine=fine;
      if(tile.mesh){tile.mesh.geometry.dispose();scene.remove(tile.mesh);tile.mesh=null}
      tile.cull=null;
      if(size!==25){
        const {geo,parts}=size===2?{geo:grid(tile.x,tile.z,250,size,land.height,48,nearLayout.length>0)}:
          transitionGrid(tile.x,tile.z,size,land.height,fine);
        tile.mesh=new T.Mesh(geo,mat);
        tile.mesh.renderOrder=1;
        tile.cull=visibleIndices(geo,parts??patches(geo,nearLayout));
        scene.add(tile.mesh);
      }
      tile.step=size;
    }
    // The default sphere overestimates the visible part of the thin,
    // mostly horizontal terrain meshes, especially high above the valley.
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    distant(frustum);coarse(frustum);
    for(const {mesh,cull} of tiles){
      if(!mesh)continue;
      const geo=mesh.geometry;
      if(!geo.boundingBox)geo.computeBoundingBox();
      mesh.visible=frustum.intersectsBox(geo.boundingBox);
      if(mesh.visible&&cull){cull(frustum);mesh.visible=geo.drawRange.count>0;}
    }
    return frustum;
  }
  draw.surface=mat;
  draw.deform=deformation(scene,mat,land.height,land);
  draw.updateLight=mask=>{
    relief.update(sky.sun.value);
    const field=mat.uniforms.field.value;
    for(let i=0;i<mask.length;i++)field.image.data[i*4+2]=mask[i];
    field.needsUpdate=true;
  };
  return draw;
}
