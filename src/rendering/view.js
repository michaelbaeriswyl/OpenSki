import {raceView} from '../race/view.js';
import {snowShadows} from './snow-shadows.js';
import {bushes} from './bushes.js';
import {settings,uniforms} from './look.js';
import {frameRider} from './framing.js';
import {baseSnow} from './trunk-snow.js';
import {lightTracks} from './track-light.js';
import {immersion} from './immersion.mjs';
import {holdsSnow} from './snow-contact.js';
import {outerwear} from './outerwear.mjs';
import {branchShadows} from './branch-shadows.js';
import {buildingGLSL} from './building-shadow.js';
import {actorLight,actorLightGLSL} from './actor-light.js';
import {cameraClearance} from './camera-clearance.js';
import {structureShadows,structureGLSL} from './structure-shadows.js';
import {filmGrade} from './grade.js';
import {technicalGear} from '../athletes/technical-gear.js';
import {snowContact,powderDepth} from './snow-contact.js';
import {summitCamera} from '../app/summit.js';
import {chaseCamera,speedCamera,flightDrop} from './chase.js';
import {sprayLight} from './spray-light.js';
import {equipmentPose,jumpPose} from "../athletes/equipment.js";
import {daylight,defaultHour,defaultDate} from './daylight.js';
import {forestLight,forestDelay} from './tree-shade.js';
import {glassRider} from './glass.js';
import {paintJacket} from '../athletes/outfit.js';
import {optics} from './flare.js';
import {sun,horizon,shadowRig,raceShadows,bodyShadowGLSL} from './sun.js';
import * as T from 'three';
import {makeSpeed} from '../athletes/speed.js';
import {makeBoard} from '../athletes/board.js';
import {wingOffset} from '../physics/flight.js';
import {makeWing,prepareCanopy,wingShadowGLSL} from '../athletes/wing.js';
import {makeRider} from '../athletes/rider.js';
import {runningBases} from './track-front.js';
import {bakeSky,expandSky} from './sky-data.js';
import {sampleSky,snowReturn} from './sky-probe.js';
import {trail} from './trail.js';
import {landscape} from './landscape.js';
import {objects,sceneryClock} from './objects.js';
import {makeStance} from '../athletes/stance.js';

export function view(land,canvas,alpine=false,opt=settings,initialHour=defaultHour){
  let seed=412;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const values=uniforms(opt);

  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  const gl=renderer.getContext(),multisampled=gl.getParameter(gl.SAMPLES)>1;
  const grade=filmGrade(renderer,values);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(53,1,.22,48000);
  const eveningFog=alpine?0x657592:0xb4b5c6;
  scene.fog=new T.FogExp2(eveningFog,.00042);
  const firstSun=daylight(initialHour,defaultDate,opt).direction;
  const distant=new Uint8Array(land.dem.length);
  const branchField=opt.treeShadows?new Uint8Array(land.dem.length):null;
  function horizons(dir,output){
    const branch=branchField&&{mask:branchField,delay:156*Math.max(Math.abs(dir.x),Math.abs(dir.z))/Math.hypot(dir.x,dir.z)};
    return horizon(land,0,dir,output,{mask:distant,delay:forestDelay(dir)},branch);
  }
  const mask=horizons(firstSun);
  const rig=shadowRig(),flare=optics(scene,land);
  const transfer=new T.DataTexture(land.lightGrid?expandSky(land.lightGrid):bakeSky(land),375,375,T.RGBAFormat);
  transfer.magFilter=transfer.minFilter=T.LinearFilter;
  transfer.needsUpdate=true;
  const skyShelter={value:0},bankLight={value:new T.Vector3()};
  const sky={...values,glassRider:glassRider(rig),skyLoss:{value:transfer},sun:{value:firstSun.clone().normalize()},noon:{value:0}};
  let hour,date,dir=firstSun;
  const structures=structureShadows(renderer,scene);
  Object.assign(rig.uniforms,structures.uniforms);
  const forest=forestLight(land,firstSun,distant,opt.treeShadows);
  const sunlight=actorLight(land,forest,sky.sun,mask);
  const {visibility}=sunlight.uniforms;
  const tiles=landscape(scene,land,mask,rig,forest,sky,alpine);
  const light=new T.DirectionalLight(0xffc293,3.1);
  light.position.copy(sun);
  const fill=new T.HemisphereLight(0xeff4ff,0xb0bcdd,2.1);
  scene.add(light,fill);
  // Start linking the shared terrain program while building the scenery.
  // Compile a single tile with the lights used by the main pass.
  const tile=scene.children.find(o=>o.material===tiles.surface);
  if(tile)renderer.compile(tile,camera,scene);
  // Upload the static terrain textures once their data is ready.
  for(const key of ['field','groom','lakeMask','streets','historySnow','relief','grain']){
    renderer.initTexture(tiles.surface.uniforms[key].value);
  }
  const trees=objects(scene,land,forest.firProfile,sky,forest.distant,tiles.surface.uniforms,tiles.surface,multisampled);
  const branches=branchShadows(renderer,scene,land,branchField,structures.target);
  Object.assign(tiles.surface.uniforms,branches.uniforms);
  Object.assign(sunlight.uniforms,branches.uniforms);
  const shrubs=bushes(scene,land,tiles.surface.uniforms,undefined,alpine,branches.world);
  function setTime(next=defaultHour,day=defaultDate){
    if(next===hour&&day===date)return;
    sampleHour=undefined;
    const {direction,high,clear,direct}=daylight(next,day,opt);
    hour=next;date=day;
    const moved=!dir.equals(direction);
    dir=direction;
    sky.sun.value.copy(dir).normalize();
    sky.noon.value=clear;
    visibility.value=dir.y>0?1:0;
    light.position.copy(dir);
    light.color.setHex(0xffc293).lerp(new T.Color(0xfff6e8),high);
    light.intensity=(3.1-.75*high)*direct;
    scene.fog.color.setHex(eveningFog).lerp(new T.Color(0xb9d7f4),clear);
    fill.intensity=2.1+.22*clear;
    if(!moved)return;
    // Only rebuild the horizon fields when selecting a new time.
    horizons(dir,mask);
    branches.invalidate();
    forest.distant.value.needsUpdate=true;
    forest.stems.relight(dir);
    tiles.updateLight(mask);
  }
  const snowSamples=sprayLight(renderer,camera,tiles.surface,land.height);
  let sampleHour;
  const contact=snowContact(land,tiles.surface);
  const spray=trail(scene,land.height,random,snowSamples,tiles.deform,contact);
  const roots=baseSnow(scene,land,tiles.surface);
  const snowCast=snowShadows(scene,tiles.surface,camera.position);
  const tracks=scene.children.filter(o=>o.name==='Cut track');
  lightTracks(tracks,values.edTrackLight,sky);
  const actors=new Map();
  let mount,animate,current;
  // A prepared athlete stays detached until selected. Only the active
  // model and its shadow capsules belong to the scene.
  function select(sport){
    if(current===sport)return;
    if(mount)scene.remove(mount);
    current=sport;
    const actor=prepare(sport);
    mount=actor.mount;animate=actor.animate;
    rig.select(actor.parts,sport==='flight'||sport==='speed');
    sky.glassRider.select();
    scene.add(mount);
  }
  function createActor(sport,remote=false){
    const mount=new T.Group();
    const model={ski:makeRider,board:makeBoard,flight:makeWing,speed:makeSpeed}[sport];
    const binding=shadowRig();
    const animate=model(mount,binding.bind,'sun',land);
    technicalGear(mount);
    const fit=outerwear(mount,sport==='board',opt);
    const coverage=remote?{value:1}:null;
    shadeActor(mount,remote?binding:rig,coverage);
    return {mount,animate,fit,binding,coverage,parts:binding.parts,bases:runningBases(mount)};
  }
  function prepare(sport){
    if(!actors.has(sport))actors.set(sport,createActor(sport));
    return actors.get(sport);
  }
  // Both flight sports use the same canopy and pilot shaders. Start
  // linking them after the summit is visible, without drawing a second
  // scene or uploading geometry for an unselected sport.
  function prepareWings(canPrepare){
    const steps=[prepareCanopy,'speed','flight'];
    function run(){
      if(!canPrepare()||gl.isContextLost())return;
      const step=steps.shift();
      if(typeof step==='function')step();
      else if(!actors.has(step))renderer.compile(prepare(step).mount,camera,scene);
      if(steps.length)setTimeout(schedule,65);
    }
    function schedule(){
      if(window.requestIdleCallback)window.requestIdleCallback(run,{timeout:180});
      else run();
    }
    setTimeout(schedule,80);
  }
  function shadeActor(mount,shadows,coverage){
    const mats=new Set(),body=new Set();
    const wing=mount.getObjectByName('canopy')??mount.getObjectByName('speedwing');
    mount.traverse(m=>{
      if(m.material)mats.add(m.material);
      // Include the harness and shoes in the pilot's body shadow.
      if(m.isMesh&&(m.receiveShadow||wing&&m!==wing))body.add(m.material);
    });
    for(const material of mats){
      if(coverage)material.alphaToCoverage=true;
      const previous=material.onBeforeCompile;
      material.onBeforeCompile=function(shader,renderer){
        previous.call(this,shader,renderer);
        shader.uniforms.edRiderShade=values.edRiderShade;
        shader.uniforms.edGroundSnow={value:snowSamples.texture};
        shader.uniforms.edGroundUV=coverage?{value:new T.Vector2()}:snowSamples.groundSample;
        Object.assign(shader.uniforms,structures.uniforms,sunlight.uniforms,{skyShelter,bankLight});
        if(wing){
          shader.uniforms.edCanopyShade=values.edCanopyShade;shader.uniforms.wingFrame={value:wing.matrixWorld};
          shader.uniforms.inflation=wing.userData.inflation;
          shader.fragmentShader='#define WING_SHADOWS\n'+wingShadowGLSL+shader.fragmentShader;
        }
        if(body.has(material)){
          const {caster,bones}=shadows.uniforms;
          Object.assign(shader.uniforms,{caster,bones});
          shader.fragmentShader='#define RIDER_BODY\n'+bodyShadowGLSL+shader.fragmentShader;
        }
        shader.fragmentShader='uniform float skyShelter; uniform vec3 bankLight;\nuniform float edRiderShade; uniform sampler2D edGroundSnow; uniform vec2 edGroundUV;\n#define ACTOR_SHADOWS\n'+structureGLSL+buildingGLSL+actorLightGLSL+shader.fragmentShader;
        shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`
          #include <lights_fragment_end>
          vec3 worldPoint=cameraPosition-vViewPosition*mat3(viewMatrix);
          // A helmet can still catch the sun when the skis have entered shade.
          // Keep the horizon and local shadow from darkening the same ray twice.
          float directSun=actorSun(worldPoint);
          if(directSun>0.)directSun=min(directSun,1.-buildingShade(worldPoint,distance(worldPoint,structureCenter)));
          #ifdef WING_SHADOWS
            if(directSun>0.)directSun*=1.-.81*wingShadow(worldPoint,sun);
          #endif
          #ifdef RIDER_BODY
            float daylightWeight=smoothstep(0.,.035,sun.y);
            float shelter=1.-directSun*daylightWeight;
            float lowSun=1.-smoothstep(.055,.38,sun.y);
            float strength=edRiderShade;
            if(directSun>0.)directSun*=1.-.78*bodyShadow(worldPoint,sun);
            // A snowfield lights the underside of the sleeves. The open
            // sky reflects across the helmet and the shoulders as they turn.
            vec3 worldNormal=normal*mat3(viewMatrix);
            // Cosine-weighted solid angle below the local snow plane.
            float bounce=.5-.5*dot(worldNormal,snowLight.xyz);
            vec3 skyColor=vec3(.66,.88,1.14);
            vec3 snowColor=.81*skyColor+snowLight.w*vec3(.87,.78,.68);
            // Replace the flat hemisphere gradient already applied by Three.
            vec3 hemi=mix(vec3(.434,.503,.723),vec3(.863,.905,1.),.5+.5*worldNormal.y);
            vec3 fill=mix(skyColor,snowColor,bounce);
            // Skylight is strongest in the half of the sky facing the sun.
            vec3 skyAxis=normalize(sun+vec3(0.,.64,0.));
            float openSide=smoothstep(-.35,.95,dot(worldNormal,skyAxis));
            fill+=vec3(.49,.54,.46)*openSide*(1.-bounce)*(.58+snowLight.w);
            fill*=1.-skyShelter*(.72-.33*bounce);
            // Facing sleeves pick up snow reflected from a lit bank even
            // when a tree or chalet hides the immediate patch of snow.
            float returnLight=.58*bankLight.y+.92*max(0.,dot(worldNormal.xz,bankLight.xz));
            fill+=vec3(1.08,.87,.65)*returnLight*(1.-.54*bounce);
            fill/=hemi;
            reflectedLight.indirectDiffuse*=mix(vec3(1.),fill,daylightWeight);
            // The same terrain samples used for the spray light both sleeves.
            // Use the wider snow field for the airborne transition.
            vec3 underfoot=.5*(texture2D(edGroundSnow,vec2(edGroundUV.x,.125)).rgb+
                               texture2D(edGroundSnow,vec2(edGroundUV.x,.375)).rgb);
            float energy=dot(underfoot,vec3(.2126,.7152,.0722));
            vec3 chroma=clamp(underfoot/max(.12,energy),.55,1.48);
            float nearby=edGroundUV.y*smoothstep(.04,.14,energy);
            vec3 ground=mix(vec3(1.),chroma,nearby);
            float openSnow=mix(clamp(snowLight.w*2.,0.,1.),smoothstep(.21,.73,energy),nearby);
            float shadeMix=shelter*(1.-.52*openSnow);
            float warmth=lowSun*(1.-shadeMix);
            vec3 ambient=mix(vec3(.96,.96,.98),vec3(.89,.87,.86),shadeMix);
            // The hemisphere already contains the blue sky. Conserve the
            // total fill on coloured fabrics as that light bounces up.
            vec3 returnTint=ground/max(1.,max(ground.r,max(ground.g,ground.b)));
            ambient*=mix(vec3(1.),mix(ground,returnTint,.48*shadeMix),.09+.42*bounce);
            ambient*=mix(vec3(1.),vec3(1.06,.92,.73),warmth);
            vec3 look=normalize(vViewPosition);
            float edgeWeight=1.-clamp(dot(normal,look),0.,1.);
            vec3 mirror=reflect(-look,normal)*mat3(viewMatrix);
            float skyBand=smoothstep(.03,.92,mirror.y);
            float wrap=smoothstep(-.55,.6,dot(worldNormal,sun))*directSun;
            vec3 sheen=vec3(.41,.52,.65)*(.003+.030*skyBand+.031*edgeWeight*edgeWeight);
            float highlight=max(dot(mirror,skyAxis),0.);
            float lobe=highlight*highlight;
            lobe*=lobe;
            // Soften the reflection on woven fabric.
            float gloss=.35;
            #ifdef STANDARD
              gloss=1.-.8*smoothstep(.53,.89,roughnessFactor);
            #endif
            #ifdef COATED_FABRIC
              // A softer horizon than lacquer. Keep the sun highlight
              // inside the same terrain, harness and wing shadows.
              float skyView=smoothstep(-.29,.34,dot(mirror,snowLight.xyz));
              vec3 field=mix(ground*(.014+.036*openSnow),vec3(.015,.026,.044)*(.5+skyBand),skyView);
              float edge=edgeWeight*edgeWeight;
              float key=max(0.,dot(mirror,sun));
              key*=key;key*=key;key*=key;
              sheen=field*(.24+1.18*edge)*(1.-.52*skyShelter);
              sheen+=vec3(1.,.84,.68)*wrap*(.047*lobe*lobe+.12*key*key+.049*edge);
            #elif defined(SKI_HARDWARE)
              // A broad sky band and the local snow colour meet at the
              // reflected horizon. Only the real sun supplies a sharp glint.
              float skyView=smoothstep(-.13,.19,dot(mirror,snowLight.xyz));
              vec3 skyReturn=vec3(.011,.016,.023)*(.25+.75*skyBand);
              vec3 snowReturn=ground*(.013+.032*openSnow);
              float edge=edgeWeight*edgeWeight;
              sheen=mix(snowReturn,skyReturn,skyView)*(.18+.36*gloss+1.65*edge);
              // Sunlit sky around the direct reflection. A broad shoulder
              // keeps narrow shafts readable when the specular peak is subpixel.
              sheen+=vec3(.15,.13,.11)*lobe*lobe*gloss*wrap;
              sheen+=vec3(1.,.79,.56)*edge*wrap*.074;
            #else
            // The woven surface scatters snow reflection across the sleeve.
            sheen+=.020*(1.-gloss)*bounce*snowColor;
            sheen+=vec3(.16,.135,.11)*lobe*lobe*gloss*(max(0.,1.-.56*strength*shelter));
            sheen*=mix(vec3(1.),mix(vec3(.68,.80,.95),vec3(.94,.96,1.),gloss),strength*shadeMix);
            sheen+=strength*(1.-gloss)*bounce*ground*(.002+.012*openSnow);
            sheen+=vec3(1.,.73,.46)*wrap*(.014+.14*edgeWeight*edgeWeight);
            #endif
            reflectedLight.indirectSpecular+=daylightWeight*sheen*(.67+.22*gloss);
            reflectedLight.directDiffuse*=vec3(1.14,1.10,1.02);
            // Cloth scatters the coloured light returning from the snow.
            // Ease very saturated dyes while keeping dark kit and metal intact.
            vec3 fabric=reflectedLight.indirectDiffuse;
            float peak=max(max(fabric.r,fabric.b),fabric.g);
            float dye=smoothstep(.045,.24,peak-min(min(fabric.r,fabric.g),fabric.b));
            float neutral=dot(fabric,vec3(.27,.49,.24));
            vec3 weave=mix(fabric,vec3(neutral),dye*(.15+.13*warmth+.05*shadeMix));
            float excess=max(0.,peak-neutral);
            // Roll off a single dominant channel in skylight. Preserve
            // the dim folds of the jacket and the glint on hardware.
            float softPeak=1./(1.+.34*shadeMix*excess);
            reflectedLight.indirectDiffuse=mix(fabric,weave*ambient*softPeak,strength);
            // Skylight and the reflected snow outlast the direct beam.
            // Keep the twilight lobe broad and independent of the sun.
            float dusk=(1.-daylightWeight)*strength;
            vec3 skyReflection=vec3(.50,.68,.93)*(.003+.021*skyBand+.025*edgeWeight*edgeWeight);
            reflectedLight.indirectSpecular+=dusk*(skyReflection*(.46+.45*gloss)+.009*bounce*ground);
            reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(.84,.95,1.08),dusk*(1.-.45*bounce));
            reflectedLight.directDiffuse*=mix(vec3(1.),vec3(1.,.92,.74),warmth*strength);
          #endif
          reflectedLight.directDiffuse*=directSun;
          reflectedLight.directSpecular*=directSun;`);
        if(coverage){
          shader.uniforms.raceCoverage=coverage;
          shader.fragmentShader='uniform float raceCoverage;\n'+shader.fragmentShader.replace(
            '#include <opaque_fragment>','#include <opaque_fragment>\n gl_FragColor.a *= raceCoverage;');
        }
      };
      material.customProgramCacheKey=()=>(coverage?'race':'')+previous.toString()+(material.userData.finish??"")+(body.has(material)?"body":"")+(wing?"wing":"");
    }
  }
  // Opponents need their own joint history and shadow bones. Sharing the
  // local rig would make the last rider overwrite the player's lighting.
  function raceActor(root,sport,id){
    const actor=createActor(sport,true);
    const {mount,animate,fit,binding,coverage,bases}=actor;
    const stanceFor=makeStance(land);
    paintJacket(mount,id);
    mount.scale.setScalar(opt.riderSize);
    root.add(mount);
    return {
      mount, deck:bases[0],
      pose(state,dt,opacity){
        coverage.value=opacity;
        const s=equipmentPose(land,state),pose=jumpPose(s);
        const packed=land.packed(s.x,s.z);
        const settle=immersion(s,packed,opt.sink,opt);
        const depth=settle&&holdsSnow(land,s.x,s.z)?settle:0;
        mount.position.set(s.x,s.y+pose.air-depth,s.z);
        mount.rotation.y=-s.heading;
        let halfTrack;
        if(sport==='ski'){
          const stance=stanceFor(pose,dt,s.v<2.8,packed,s);
          halfTrack=stance.halfTrack*opt.riderSize;
          animate(origin,0,stance.pitch,stance.roll,{...pose,stance});
        }else animate(pose,dt,s,packed);
        fit?.(s,dt);
        binding.update(mount);
        opponents.add(binding,opacity);
        return halfTrack;
      }
    };
  }
  const opponents=RACE_ROUTES&&raceShadows(tiles.surface,renderer.capabilities.maxFragmentUniforms);
  const raceStyle={createActor:raceActor,light:line=>lightTracks([line],values.edTrackLight,sky)};
  const origin=new T.Vector3(),stanceFor=makeStance(land);
  let width,height,density,screenScale;
  function resize(cap,preview){
    density=cap;screenScale=devicePixelRatio;
    const target=preview?.height??innerHeight;
    const ratio=Math.min(devicePixelRatio,cap,preview?Math.sqrt(5200000/(innerWidth*target)):Math.sqrt(2500000/(innerWidth*innerHeight)));
    if(width===innerWidth&&height===target&&ratio===renderer.getPixelRatio())return;
    width=innerWidth;height=target;
    renderer.setDrawingBufferSize(width,height,ratio);
    camera.aspect=width/height;
  }

  const follow=chaseCamera(land,camera),speedFollow=speedCamera(land,camera),clearCamera=cameraClearance(land,camera);
  const scenery=sceneryClock();
  let yaw,drop,racers,firstFrame=true;
  return (s,dt=0,cap=1.4,preview)=>{
    if(!innerWidth||!innerHeight)return;
    if(screenScale!==devicePixelRatio||width!==innerWidth||height!==(preview?.height??innerHeight)||cap!==density)resize(cap,preview);
    if(!preview&&camera.view?.enabled){
      camera.clearViewOffset();camera.aspect=width/height;
    }
    const state=s;
    s=equipmentPose(land,state);
    const {x,z,y,air,heading}=s;
    setTime(s.hour,s.date);
    select(s.sport??'ski');
    const actor=actors.get(current),jacket=s.jacket??'Ember';
    if(actor.jacket!==jacket){
      paintJacket(mount,jacket);
      actor.jacket=jacket;
    }
    const pose=jumpPose(s);
    const packed=land.packed(x,z);
    // Seat the stationary portrait in powder without hiding the top
    // sheet or sinking the pole baskets too far into the snow.
    const settle=preview&&!s.summitPreview?0:immersion(s,packed,opt.sink,opt);
    const contactDepth=preview?Math.min(settle,current==='board'?.019:.042):settle;
    const depth=contactDepth&&holdsSnow(land,x,z)?contactDepth:0;
    mount.position.set(x,y+pose.air-depth,z);mount.rotation.y=-heading;
    const visualScale=current==='ski'||current==='board'?opt.riderSize:1;
    mount.scale.setScalar(visualScale);
    let halfTrack,poleTips;
    if(current==='ski'||current==='speed'){
      const stance=stanceFor(pose,dt,s.v<2.8,packed,s);
      halfTrack=stance.halfTrack*visualScale;
      if(current==='speed')animate({...pose,stance},dt);
      else poleTips=animate(origin,0,stance.pitch,stance.roll,{...pose,stance});
    }else animate(pose,dt,s,packed);
    actor.fit?.(s,dt);
    if(preview){camera.zoom=1;summitCamera(camera,s,preview)}
    else if(current==='speed')speedFollow(s,dt);
    else if(current==='flight'){
      const walking=T.MathUtils.smoothstep(s.walk?.activeTime??0,0,1.65);
      const chase=heading-.65*s.slip*(1-walking);
      yaw=dt&&yaw!==undefined?yaw+Math.atan2(Math.sin(chase-yaw),Math.cos(chase-yaw))*(1-Math.exp(-dt*8)):chase;
      // Fit both wingtips in portrait and preserve a view of the landing zone.
      camera.fov=camera.aspect<.9?68:54;
      const settle=T.MathUtils.smoothstep(s.walk?.age??0,.08,3.5);
      const orbit=Math.max(13.2-3.6*settle,(7.7-1.6*settle)/(camera.aspect*Math.tan(camera.fov*Math.PI/360)));
      // On uphill impacts the downhill tip can fall behind the HUD.
      const margin=s.walk?.outcome==='Hard landing'?4.5*T.MathUtils.smoothstep(s.walk.age,.05,1.8):0;
      const back=T.MathUtils.lerp(orbit+margin,5.1,walking);
      // Follow part of the crown displacement. The harness now crosses
      // the frame under the wing while the collision path stays at x,z.
      const shift=(3.4*Math.sin(s.bank)+.8*wingOffset(s).x)*(1-settle);
      const fx=x+Math.cos(heading)*shift,fz=z+Math.sin(heading)*shift;
      const angle=yaw+1.53*T.MathUtils.smoothstep(s.walk?.age??0,.04,1.85)*(1-walking);
      const cx=fx-Math.sin(angle)*back,cz=fz+Math.cos(angle)*back;
      drop=flightDrop(drop,s.vy,dt);
      const floor=land.height(cx,cz),alt=y+air+drop;
      // Pass below the wingtip during the orbit so it cannot obscure the pilot.
      const age=s.walk?.age??0;
      const dip=4.5*T.MathUtils.smoothstep(age,0,1.08)*(1-T.MathUtils.smoothstep(age,1.45,3.5));
      const camY=Math.max(floor+2.4,alt+4.1-2.45*settle+.46*back-dip-1.45*walking);
      camera.position.set(cx,camY,cz);
      camera.updateProjectionMatrix();
      const offset=1.6*settle*(1-walking);
      camera.lookAt(fx-offset*Math.sin(heading),alt+4.1-3.23*settle+.63*walking,fz+offset*Math.cos(heading));
      camera.rotateZ(-s.bank*.12*(1-settle));
    }else{
      follow(state,s,dt);
    }
    if(!preview)clearCamera(s,dt);
    if(!preview)frameRider(camera,s,pose,land,opt);

    branches.update(x,y,z,sky.sun.value,opt.treeShadows,s.sport==='flight'||s.sport==='speed',shrubs,camera.position,opt.shrubDensity);
    const reach=branches.uniforms.firReach.value;
    if(reach)forest.stems.update(x,z,reach);
    else forest.stems.update(camera.position.x,camera.position.z,88);
    sunlight.update(x,z,pose.air);
    const grounded=1-T.MathUtils.smoothstep(pose.air??0,2,28);
    skyShelter.value=opt.occlusion*sampleSky(transfer.image.data,x,z)*grounded;
    snowReturn(transfer.image.data,x,z,sky.sun.value,grounded,bankLight.value);bankLight.value.multiplyScalar(opt.bounce);

    const powder=preview?0:powderDepth(land,s,packed);
    rig.update(mount);
    sky.glassRider.update();
    const seconds=scenery(state,dt);
    const frustum=tiles(x,z,camera,seconds);
    const shrubBases=shrubs&&shrubs(camera.position,frustum);
    const changed=trees(x,z,frustum,camera.position,state,seconds,mount);
    roots(camera.position.x,camera.position.z,opt.trunkSnow,opt.liftSnow,opt.liftSnow,shrubBases,opt.shrubDensity);
    structures.update(x,y,z,sky.sun.value,changed,current==='flight'||current==='speed'?pose.air:0,snowCast);
    flare(camera,canvas.height,dir,opt);
    snowSamples.groundSample.value.y=s.sport==='flight'||(s.sport==='speed'&&(!s.launched||s.air))?0:1-T.MathUtils.smoothstep(pose.air,0,2);
    // A new run has no old spray. A time change while riding relights
    // the retained samples once, never on every menu frame.
    if(!state.t)snowSamples.reset();
    else if(hour!==sampleHour)snowSamples.refresh();
    sampleHour=hour;
    spray({...s,preview:!!preview,visualScale,edgeSpray:opt.edgeSpray,skiWidth:opt.skiWidth,skiSink:depth&&packed<.5&&actor.bases.length===2?depth:0,packed,powder,halfTrack,poleTips,bases:actor.bases,v:s.fall?s.fall.speed*s.landing:s.v,d:-z,yaw:-heading,brake:s.brake+.85*s.skid});
    if(RACE_ROUTES&&racers?.race!==state.race){
      racers?.dispose();
      racers=state.race?raceView(scene,land,state.race,contact,raceStyle):null;
    }
    if(RACE_ROUTES)opponents.begin(!!racers);
    racers?.update(state,dt);
    renderer.render(scene,camera);
    grade();
    if(firstFrame){
      firstFrame=false;
      if(preview?.canPrepare)prepareWings(preview.canPrepare);
      shrubs.prepare(renderer,camera);
    }
  };
}
