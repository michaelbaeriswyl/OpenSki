import {wallContact,wallContactGLSL} from './wall-contact.js';
import {alpineSky,cirrus,powderRipples,alpineGrade} from './alpine.js';
import {snowGrain,rockCover} from './snow-contact.js';
import {ridgeSplits,ridgeTile,ridgeLight} from './ridges.js';
import {deformation} from './deformation.js';
import {detailEdges,transitionGrid,stitchBackdrop} from './seams.js';
import {treeShadeGLSL,crownShade} from './tree-shade.js';
import {roadGLSL} from '../world/roads.js';
import {feather,pisteGrid} from '../world/pistes.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from 'three';
import {clamp} from '../world/terrain.js';
import {mountain} from '../world/region.js';
import {structureGLSL} from './structure-shadows.js';
import {shadowGLSL} from './sun.js';
import {waterGLSL} from './water.js';

const skyColor=alpine=>`
uniform vec3 sun;
uniform float noon;
vec3 sky(vec3 ray){
  float elevation=max(ray.y,0.);
  float l=clamp(dot(sun,ray),0.,1.);
  float glow=pow(l,8.);
  vec3 horizon=mix(vec3(.64,.43,.45),vec3(1.,.49,.24),glow);
  vec3 col=mix(horizon,vec3(.061,.185,.39),smoothstep(.005,.48,elevation));
  col+=vec3(.57,.365,.141)*pow(l,44.);
  col+=vec3(1.2,.84,.57)*pow(l,880.)+vec3(2.)*smoothstep(.99988,.99996,l);
  vec3 clear=mix(vec3(.42,.705,1.),vec3(.026,.245,.745),smoothstep(-.075,.47,elevation));
  clear+=vec3(.38,.32,.22)*pow(l,21.)+vec3(1.,.87,.59)*pow(l,400.)+vec3(2.)*smoothstep(.99988,.99996,l);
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
function atmosphere(scene,grain,sky,alpine){
  const dome=new T.Mesh(new T.SphereGeometry(44000,48,24),new T.ShaderMaterial({
    depthWrite:false,side:T.BackSide,uniforms:{...sky,clouds:{value:grain}},
    vertexShader:`varying vec3 dir;
    void main(){dir=position;gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.);}`,
    fragmentShader:skyColor(alpine)+`varying vec3 dir;uniform sampler2D clouds;
    void main(){
      vec3 ray=normalize(dir);
      vec3 color=sky(ray);
      vec2 coord=ray.xz/max(.04,ray.y+.055)*vec2(.046,.018);
      float streaks=texture2D(clouds,coord).r*.54+texture2D(clouds,coord*2.7).r*.27;
      streaks+=texture2D(clouds,coord*6.).r*.13+texture2D(clouds,coord*16.).r*.06;
      float coverage=smoothstep(.39,.79,streaks)*smoothstep(.015,.17,ray.y);
      float glow=pow(max(0.,dot(ray,sun)),13.);
      ${alpine?"":`
      // A clearer upper sky away from the sun. Keep the horizon,
      // solar halo and low-angle light in their original colours.
      float clearDay=smoothstep(.15,.30,sun.y)*(1.-smoothstep(.05,.46,glow));
      color*=mix(vec3(1.),vec3(.78,.88,.96),clearDay*smoothstep(0.,.23,ray.y));`}
      color=mix(color,vec3(.48,.36,.43)+glow*vec3(.83,.37,.13),coverage*(.42-.29*noon)*(1.-pow(glow,4.)));
      ${alpine?cirrus:""}
      gl_FragColor=vec4(color,1.);
      #include <colorspace_fragment>
    }`
  }));
  dome.frustumCulled=false;dome.renderOrder=-10;scene.add(dome);
}

// Layer the lower valleys with blue skylight. Keep crests distinct
// through directional contrast, without softening their silhouettes.
const valleyLight=`
      float rangeFade=smoothstep(830.,4800.,dist)*smoothstep(.15,.30,sun.y);
      float valley=smoothstep(160.,1210.,summitHeight-p.y);
      float ridgeKey=smoothstep(.15,.79,diffuse);
      float facets=mix(exposure,.76,smoothstep(4800.,10500.,dist));
      col*=mix(vec3(1.),mix(vec3(.74,.84,.95),vec3(1.09,1.05,1.),ridgeKey),rangeFade*facets);
      fog=mix(fog,vec3(.34,.54,.81)+vec3(.19,.15,.12)*valley,rangeFade);
      haze=mix(haze,.13+.35*smoothstep(6000.,24000.,dist),rangeFade);
      haze+=valley*rangeFade*.15*(1.-haze);
`;

function surface(land,mask,rig,forest,sky,relief,alpine,walls){
  const {dem,water}=land;
  const data=new Uint8Array(3000*3000*4);
  for(let z=0;z<3000;z++)for(let x=0;x<3000;x++){
    const i=z*3000+x;
    data[i*4]=clamp(128+(dem[x===2999?i:i+1]-dem[x===0?i:i-1])*.85,0,255);
    data[i*4+1]=clamp(128+(dem[z===2999?i:i+3000]-dem[z===0?i:i-3000])*.85,0,255);
    data[i*4+2]=mask[i];
  }
  crownShade(data,land.trees);
  const field=new T.DataTexture(data,3000,3000);
  const streets=new T.DataTexture(land.streets.data,land.streets.width,land.streets.height,T.RedFormat);
  const cord=new T.DataTexture(land.groom,pisteGrid.width,pisteGrid.height,T.RedFormat);
  const lake=new T.DataTexture(water.map(v=>v?255:0),3000,3000,T.RedFormat);
  const bytes=new Uint8Array(256*256);
  for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
  const grain=new T.DataTexture(bytes,256,256,T.RedFormat);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  for(const texture of [grain,field,lake,cord,streets]){
    texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
    texture.generateMipmaps=true;texture.needsUpdate=true;
  }
  return new T.ShaderMaterial({side:T.DoubleSide,uniforms:{...sky,...rig.uniforms,...forest,...walls.uniforms,field:{value:field},relief:{value:relief.tex},grain:{value:grain},
    summitHeight:{value:land.height(mountain.summit.x,mountain.summit.z)},
    snowCenter:{value:new T.Vector2(-100,-100)},streets:{value:streets},groom:{value:cord},lakeMask:{value:lake},seconds:{value:0}},
    vertexShader:`varying vec3 p,n;
    uniform vec2 snowCenter;
    void main(){
      p=position;n=normal;
      // Lower only the nine interior DEM vertices beneath the snow patch.
      if(n.y<1.5&&all(lessThan(abs(p.xz-snowCenter),vec2(3.))))p.y-=.28;
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
    fragmentShader:skyColor(alpine)+treeShadeGLSL+shadowGLSL+structureGLSL+wallContactGLSL+`
    uniform sampler2D field,grain,lakeMask,groom,streets,relief;
    uniform float summitHeight;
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
      float local=step(max(abs(p.x-3000.),abs(p.z-3000.)),2999.);
      vec3 up=mix(normalize(n+vec3(0.,.001,0.)),normalize(vec3(-g.x,1.,-g.y)),local);
      float rangeMix=smoothstep(3020.,3250.,max(abs(p.x-3000.),abs(p.z-3000.)));
      vec4 ridge=texture2D(relief,clamp((p.xz+27025.)/60050.,1.5/1201.,1199.5/1201.));
      vec2 grade=(ridge.rg*255.-128.)/84.;
      float crest=ridge.a-.5;
      up=normalize(mix(up,normalize(vec3(-grade.x,1.,-grade.y)),rangeMix));
      ${snowGrain}
      float crystal=noise(q*vec2(18.,42.));
      float crust=crystal+.58*noise(q*72.);
      float run=local*smoothstep(${feather[0]},${feather[1]},texture2D(groom,${pisteGrid.uv}).r);
      float ridges=sin(78.*(p.x*.48-p.z*.88))*(1.-smoothstep(3.,12.,dist));
      drift*=1.12-.98*run;
      fleck*=1.06-.78*run;
      crust=mix(crust,.68*ridges,run);
      float m=dot(up,sun)+.10*fleck+.052*crust;
      #ifdef SPRAY_SAMPLE
        vec2 shade=vec2(0.);
      #else
        vec2 shade=shadow(p);
      #endif
      shade.x=max(shade.x,structureShadow(p));
      float light=(1.-smoothstep(.0,.03922,tex.b)*local)*(1.-shade.x);
      light*=1.-rangeMix*smoothstep(.01,.84,ridge.b);
      // Detailed fir lighting
      float nearFir=local*(1.-smoothstep(44.,88.,dist));
      vec2 fir=vec2(0.);
      if(nearFir>0.){
        fir=firShade(p,dist);
        float skyOpen=1.-smoothstep(0.,.03922,textureLod(distant,p.xz/6000.,0.).r);
        light=mix(light,skyOpen*(1.-fir.x)*(1.-shade.x),nearFir);
      }
      light*=smoothstep(0.,.035,sun.y);
      // End fir lighting
      float diffuse=smoothstep(-.07,.75,m)*light;
      // Preserve gentle relief when near-vertical noon light saturates
      // the diffuse term. Use the surveyed gradient along the sun azimuth.
      float gentle=smoothstep(.90,.98,up.y);
      diffuse*=1.-rangeMix*noon*gentle*clamp(.095-1.08*dot(up.xz,sun.xz/max(length(sun.xz),.001)),0.,.34);
      float skyFill=.61+.39*up.y;
      vec3 snow=vec3(.265,.36,.55)*skyFill+vec3(.75,.407,.176)*diffuse;
      float reflection=dot(reflect(ray,up),sun);
      float sheen=pow(max(0.,reflection),12.);
      snow+=vec3(.18,.097,.052)*light*sheen*(.74+fleck);
      snow+=.139*fleck+.054*drift+.043*crust;
      ${rockCover}
      // Wind-scoured ribs expose rock. Snow collects in concave gullies.
      // Oblique bedding follows elevation. Two scales of frost break up
      // slopes without changing the surveyed silhouette or the contact map.
      float fold=noise(p.xz*.006)+.35*noise(q*.021);
      float level=p.y+.13*p.x-.21*p.z;
      vec2 bed=vec2(.84*p.x+.54*p.z,level+19.*fold);
      float strata=noise(bed*vec2(.018,.081))+.52*noise(bed*vec2(.039,.19));
      float slope=1.-up.y;
      float exposure=smoothstep(.025,.21,slope);
      float erosion=slope+.19*crest+.09*strata+.045*fold;
      float bare=smoothstep(.11,.34,erosion);
      // The first DHM25 ridges still cover many pixels. Pick out the
      // surveyed shoulders and gullies here, then fade the extra contrast
      // before the far skyline. Leave shallow snowfields unbroken.
      float ridgeDetail=1.-smoothstep(4300.,8900.,dist);
      float ribs=smoothstep(.045,.155,slope)*smoothstep(.035,.19,erosion+.055*strata);
      bare=max(bare,.53*ribs*ridgeDetail);
      rock=mix(rock,bare,rangeMix);
      // At flying distance, snow fills shallow breaks between outcrops.
      // Fade into the existing close rock and leave steep walls exposed.
      const float shelfSnow=1.;
      float shelf=shelfSnow*smoothstep(28.,150.,dist)*(1.-smoothstep(.30,.51,slope))
        *(1.-smoothstep(3500.,6500.,dist));
      rock*=1.-shelf*(.12+.13*(1.-rock));
      float reliefShade=.36*crest+.115*fold+.10*strata;
      reliefShade+=ridgeDetail*(.31*crest+.11*fold+.11*strata);
      snow*=1.+rangeMix*reliefShade;
      // Cool slate under skylight. Keep a hint of peach on lit ledges.
      vec3 stone=vec3(.045,.068,.11)+.052*drift+.084*fleck
        +mix(vec3(.198,.184,.166),vec3(.19,.205,.22),noon)*diffuse;
      stone*=1.+.38*strata*exposure+.14*fold;
      // Mid-distance snow settles on ledges. The texture mip chain
      // averages out the narrow seams toward the horizon.
      float band=smoothstep(.06,.42,strata-.18*fold);
      float ledges=band*exposure*smoothstep(18.,110.,dist);
      stone=mix(stone,snow,ledges*(.36+.22*up.y));
      #ifndef PLAIN_ROCK
      float fissure=1.-smoothstep(-.28,-.09,facet);
      float ledge=smoothstep(.09,.31,facet);
      if(stoneFade>0.){
        vec2 joints=vec2(.82*p.x+.57*p.z,level+.085*facet);
        float grain=noise(joints*vec2(18.,74.))+.47*noise(joints*vec2(53.,132.));
        stone+=stoneFade*(stone*(facet*1.06-.29*fissure+.04+.37*grain)
          +vec3(.057,.069,.089)*ledge+vec3(.003,.007,.015)
          +vec3(.023,.024,.026)*diffuse*(1.-smoothstep(.33,.48,slope)));
      }
      #endif
      vec3 col=mix(snow,stone,rock);
      // Outside the canopy survey there is elevation only. Keep the
      // snow and stone shading instead of painting the lowlands as forest.
      float woods=tex.a*local;
      // Introduce the broad canopy tint more gradually than the detailed
      // shadows fade. Skip the four crown samples on untinted near snow.
      #ifndef BARE_BANKS
      woods*=smoothstep(44.,132.,dist);
      #endif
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
          vec4 stem=texelFetch(stems,cell,0);
          if(stem.w>0.)cover=max(cover,1.-smoothstep(.20,.25,distance(p.xz,stem.xz)/stem.w));
        }
        woods*=mix(1.,cover,.34*nearFir);
      }
      // End crown gaps
      col=mix(col,vec3(.04,.071,.11)+.09*diffuse+.1*fleck,woods*mix(.79,.48,local*smoothstep(42.,140.,dist)));
      float snowDetail=1.-smoothstep(230.,850.,dist);
      // Fresh powder catches light in broad, wind-shaped pillows. Keep
      // the original hard flecks for stone, roads and compacted pistes.
      vec2 wind=vec2(.87*q.x+.49*q.y,.87*q.y-.49*q.x);
      float folds=noise(wind*vec2(.21,.73)+drift*.53);
      float ripple=noise(wind*vec2(.78,3.2)+folds*1.5);
      float detailFade=1.-smoothstep(8.,42.,dist);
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
      float cushion=softness*(1.-smoothstep(22.,mix(54.,210.,light),dist));
      contour*=1.-.68*cushion;
      contour*=1.-.82*aerial;
      float softLight=light*smoothstep(-.07,.75,dot(powderUp,sun)+contour+.012*crust*(1.-aerial));
      vec3 soft=powderLight(.61+.39*powderUp.y,softLight);
      soft+=vec3(.125,.085,.055)*light*sheen*(.72+.36*fleck*(1.-aerial));
      // Let fine wind pillows merge in open shade at flight distances.
      // Keep the slope lighting, tree shadows and close snow relief.
      float airShade=(1.-light)*smoothstep(18.,67.,dist)*(1.-smoothstep(320.,700.,dist));
      soft+=(.029*fleck+.009*crust)*detailFade+contour*mix(.78,.16,airShade);
      soft+=vec3(.022,.021,.016)*airShade;
      // Diffuse sky bounce lifts cool half-tones while preserving highlights.
      soft+=vec3(.066,.058,.044)*cushion*(1.-smoothstep(.42,.81,soft.g));
      float crystals=smoothstep(.49,.73,crust)*(1.-smoothstep(4.,15.,dist));
      soft+=vec3(.055,.062,.067)*crystals*light*(.4+sheen);
      ${alpine?powderRipples:""}
      // Snow fills small pockets of stone on gentler pitches. Retain
      // exposed cliffs, canopy shade and the original distant landscape.
      float coverage=local*(1.-run)*(1.-smoothstep(.14,.62,rock))*(1.-smoothstep(.16,.87,woods));
      col=mix(col,soft,coverage*snowDetail);
      up=mix(up,powderUp,coverage);
      // End powder
      // Snowcat passes smooth the surface. Use the same skylight and
      // sunlight as loose snow, fading into the same distant snow material.
      vec3 groomed=powderLight(skyFill,diffuse);
      groomed+=vec3(.125,.085,.055)*light*sheen*(.72+.36*fleck);
      // Under low sun the warm reflection gives way to shadow sooner.
      float scatter=1.-smoothstep(18.,mix(55.,125.,noon),dist);
      groomed+=vec3(.098,.093,.072)*(1.-smoothstep(.44,.82,groomed.g))*scatter;
      // A fine scattering layer brightens packed snow without flattening
      // shadows or blowing out the sunlit side of a run.
      groomed+=(vec3(.027,.026,.022)+vec3(.050,.127,.132)*diffuse)
        *(1.-smoothstep(.74,.96,groomed.g))*scatter;
      groomed+=.029*fleck+.015*drift+.035*crust;
      col=mix(col,mix(snow,groomed,snowDetail),run);
      col+=.022*4.*run*(1.-run)*(1.-smoothstep(10.,85.,dist));
      ${roadGLSL}
      float wet=texture2D(lakeMask,p.xz/6000.).r*local;
      float edge=wet+.16*fleck+.033*crust;
      if(wet>.02)col=mix(col,frozenLake(p,ray,dist,light),smoothstep(.04,.97,edge));
      #ifndef SPRAY_SAMPLE
      // Reuse the snow's mip-filtered grain. The brightest facets stay
      // fixed in the snow and catch more light near the reflection angle.
      float clearSnow=local*(1.-smoothstep(0.,.12,max(max(rock,woods),max(road,wet))));
      float glint=smoothstep(.37,.49,crystal)*light*smoothstep(.03,.38,dot(up,sun));
      glint*=clearSnow*(1.-smoothstep(4.,13.,dist))*(.12+.88*smoothstep(-.45,.96,reflection));
      col+=vec3(.15,.145,.135)*glint;
      #endif
      col*=1.-.34*shade.y;
      // Crossfade the compact root shade into textured snow up close.
      // Keep the original shade on bare surfaces and at a distance.
      float wallSnow=1.-smoothstep(.02,.4,max(wet,max(road,rock)*(1.-run)));
      float treeContact=.29*fir.y*(1.-wallSnow*(1.-smoothstep(30.,45.,dist)));
      col*=1.-nearFir*min(.44,treeContact+.09*fir.x*smoothstep(0.,.035,sun.y));
      // Open sky gives shaded snow a soft gradient even when the sun
      // has set. Tilted faces receive less of the bright upper hemisphere.
      float shelter=1.-smoothstep(.75,.995,up.y);
      float indirect=(1.-light)*(.135-.28*shelter+.095*dot(up.xz,sun.xz)
        +.24*(1.-smoothstep(.04,.155,sun.y)));
      col*=1.+indirect;
      col=mix(col,col*vec3(.86,.99,1.06)+vec3(.04,.065,.072),noon);

      // Ambient occlusion at the snow line, independent of cast shadows.
      // Share the wall fill, retaining the small, uneven root footprint.
      // Where masks overlap, use the strongest contact only.
      float rootFill=.94*sqrt(fir.y);
      float foundation=max(wallProfile(p.xz,dist),rootFill);
      if(foundation>0.&&dist<45.){
        float clumps=noise(p.xz*3.7)+.55*noise(p.xz*12.)+.24*noise(p.xz*29.);
        col+=wallSnow*snowLine(col,foundation,.67*clumps+.33*fleck,dist);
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
      vec3 fog=mix(mix(vec3(.24,.32,.53),vec3(.3,.51,.82),noon),sky(ray),.085+.38*pow(max(0.,dot(ray,sun)),5.)+.25*haze);
      ${alpine?alpineGrade:valleyLight}
      gl_FragColor=vec4(mix(max(col,vec3(.003)),fog,haze),1.);
      #include <colorspace_fragment>
    }`});
}
// Tiles share exact boundary samples at full detail. A vertical skirt
// hides the gap wherever two levels of detail meet.
function grid(x,z,size,step,height,skirt=0){
  const count=size/step,N=count+1+(skirt?2:0);
  const Index=N*N<=65535?Uint16Array:Uint32Array;
  const pos=new Float32Array(N*N*3),idx=new Index((N-1)*(N-1)*6);
  let k=0;
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const X=x+clamp(i-Number(!!skirt),0,count)*step,Z=z+clamp(j-Number(!!skirt),0,count)*step;
    const a=j*N+i;
    pos[a*3]=X;pos[a*3+1]=height(X,Z)-((i*j===0||i===N-1||j===N-1)?skirt:0);pos[a*3+2]=Z;
    if(i*j){
      idx[k++]=a-N-1;idx[k++]=a-1;idx[k++]=a-N;
      idx[k++]=a-N;idx[k++]=a-1;idx[k++]=a;
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(pos,3));
  geo.setIndex(new T.BufferAttribute(idx,1));
  if(!skirt)geo.computeVertexNormals();
  return geo;
}
// Partition the original grid indices into small patches. A single 250 m
// near tile can otherwise submit 32k triangles behind the chase camera.
function patches(geo){
  const pos=geo.attributes.position,N=Math.sqrt(pos.count),step=6;
  const out=[],v=new T.Vector3();
  for(let z=0;z<N-1;z+=step)for(let x=0;x<N-1;x+=step){
    const box=new T.Box3(),list=[];
    const end=Math.min(x+step,N-1);
    for(let j=z;j<=Math.min(z+step,N-1);j++){
      for(let i=x;i<=end;i++)box.expandByPoint(v.fromBufferAttribute(pos,j*N+i));
      if(j===z)continue;
      const start=((j-1)*(N-1)+x)*6;
      list.push(...geo.index.array.subarray(start,start+6*(end-x)));
    }
    out.push({box,indices:geo.index.array.constructor.from(list)});
  }
  return out;
}
export function visibleIndices(geo,entries){
  const index=geo.index;
  index.setUsage(T.DynamicDrawUsage);
  // Preserve draw order, but leave every patch already at the correct
  // offset in place. A camera turn often only changes a few edge rows.
  const offsets=new Int32Array(entries.length).fill(-1);
  return frustum=>{
    let start=Infinity,end=0,n=0;
    for(let i=0;i<entries.length;i++){
      const e=entries[i];
      e.show=(!e.tile||e.tile.step===25)&&(!e.edge||(e.edge.step===2)===e.full)&&
        frustum.intersectsBox(e.box);
      if(!e.show){offsets[i]=-1;continue}
      if(offsets[i]!==n){
        index.array.set(e.indices,n);
        offsets[i]=n;
        start=Math.min(start,n);
        end=n+e.indices.length;
      }
      n+=e.indices.length;
    }
    geo.setDrawRange(0,n);
    if(end<=start)return;
    // A hidden mesh may not have submitted the previous range yet.
    for(const range of index.updateRanges){
      start=Math.min(start,range.start);
      end=Math.max(end,range.start+range.count);
    }
    index.clearUpdateRanges();
    index.addUpdateRange(start,end-start);index.needsUpdate=true;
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
    for(const {cull} of groups)cull(frustum);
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
  mesh.frustumCulled=false;scene.add(mesh);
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
  const ridges=ridgeSplits(land.far),relief=ridgeLight(ridges,sky.sun.value);
  const walls=wallContact(land.roofs,land.lifts);
  const mat=surface(land,mask,rig,forest,sky,relief,alpine,walls),tiles=[],backdrop=[];
  atmosphere(scene,mat.uniforms.grain.value,sky,alpine);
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
  function draw(x,z,camera,t){
    mat.uniforms.seconds.value=t;
    walls.update(camera.position.x,camera.position.z);
    for(const tile of tiles){
      const d=Math.hypot(tile.x+125-x,tile.z+125-z);
      tile.next=d<(tile.step===2?280:239)?2:d<1350?10:25;
    }
    for(let i=0;i<tiles.length;i++){
      const tile=tiles[i],size=tile.next;
      const fine=size===10?detailEdges(tiles,i):0;
      if(size===tile.step&&fine===tile.fine)continue;
      tile.fine=fine;
      if(tile.mesh){tile.mesh.geometry.dispose();scene.remove(tile.mesh);tile.mesh=null}
      tile.cull=null;
      if(size!==25){
        const {geo,parts}=size===2?{geo:grid(tile.x,tile.z,250,size,land.height,48)}:
          transitionGrid(tile.x,tile.z,size,land.height,fine);
        tile.mesh=new T.Mesh(geo,mat);
        tile.cull=visibleIndices(geo,parts??patches(geo));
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
      if(mesh.visible&&cull)cull(frustum);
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
