import {actorLight,actorLightGLSL} from './actor-light.js';
import {cameraClearance} from './camera-clearance.js';
import {structureShadows,structureGLSL} from './structure-shadows.js';
import {filmGrade} from './grade.js';
import {technicalGear} from '../athletes/technical-gear.js';
import {snowContact,powderDepth} from './snow-contact.js';
import {fitJacket} from '../athletes/fit.js';
import {summitCamera} from '../app/summit.js';
import {chaseCamera,speedCamera,flightDrop} from './chase.js';
import {sprayLight} from './spray-light.js';
import {equipmentPose,jumpPose} from "../athletes/equipment.js";
import {daylight,defaultHour,defaultDate} from './daylight.js';
import {forestLight,distantHorizon} from './tree-shade.js';
import {paintJacket} from '../athletes/outfit.js';
import {optics} from './flare.js';
import {sun,horizon,shadowRig,bodyShadowGLSL} from './sun.js';
import * as T from 'three';
import {makeSpeed} from '../athletes/speed.js';
import {makeBoard} from '../athletes/board.js';
import {wingOffset} from '../physics/flight.js';
import {makeWing,wingShadowGLSL} from '../athletes/wing.js';
import {makeRider} from '../athletes/rider.js';
import {runningBases} from './track-front.js';
import {trail} from './trail.js';
import {landscape} from './landscape.js';
import {objects,sceneryClock} from './objects.js';
import {makeStance} from '../athletes/stance.js';

export function view(land,canvas,alpine=false){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  const grade=filmGrade(renderer);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(53,1,.22,48000);
  const eveningFog=alpine?0x657592:0xb4b5c6;
  scene.fog=new T.FogExp2(eveningFog,.00042);
  const mask=horizon(land),rig=shadowRig(),flare=optics(scene,land);
  const sky={sun:{value:sun.clone().normalize()},noon:{value:0}};
  let hour,date,dir=sun;
  const structures=structureShadows(renderer,scene);
  Object.assign(rig.uniforms,structures.uniforms);
  const forest=forestLight(land);
  const sunlight=actorLight(land,forest,sky.sun);
  const {visibility}=sunlight.uniforms;
  const tiles=landscape(scene,land,mask,rig,forest,sky,alpine),trees=objects(scene,land,forest.firProfile,sky,forest.distant,tiles.surface.uniforms);
  const light=new T.DirectionalLight(0xffc293,3.1);
  light.position.copy(sun);
  const fill=new T.HemisphereLight(0xeff4ff,0xb0bcdd,2.1);
  scene.add(light,fill);
  function setTime(next=defaultHour,day=defaultDate){
    if(next===hour&&day===date)return;
    const {direction,high,clear,direct}=daylight(next,day);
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
    // Only rebuild the two horizon fields when selecting a new time.
    mask.set(horizon(land,0,dir));
    const far=forest.distant.value;
    far.image.data.set(distantHorizon(land,dir));far.needsUpdate=true;
    tiles.updateLight(mask);
  }
  const spray=trail(scene,land.height,Math.random,sprayLight(renderer,camera,tiles.surface,land.height),tiles.deform,snowContact(land,tiles.surface));
  const actors=new Map();
  let mount,animate,current;
  // Lazily create each athlete. Only the active model and its shadow
  // capsules are attached, even when switching in the same WebGL context.
  function select(sport){
    if(current===sport)return;
    if(mount)scene.remove(mount);
    current=sport;
    if(!actors.has(sport)){
      mount=new T.Group();
      const model={ski:makeRider,board:makeBoard,flight:makeWing,speed:makeSpeed}[sport];
      const binding=shadowRig();
      const pose=model(mount,binding.bind,'sun',land);
      // Equipment stays the same across landscape lighting presets.
      technicalGear(mount);
      const fit=sport==='flight'?null:fitJacket(mount,sport==='board');
      actors.set(sport,{mount,animate:pose,fit,parts:binding.parts,bases:runningBases(mount)});
      shadeActor(mount);
    }
    const actor=actors.get(sport);
    mount=actor.mount;animate=actor.animate;
    rig.select(actor.parts,sport==='flight'||sport==='speed');
    scene.add(mount);
  }
  function shadeActor(mount){
    const mats=new Set(),body=new Set();
    const wing=mount.getObjectByName('canopy')??mount.getObjectByName('speedwing');
    mount.traverse(m=>{
      if(m.material)mats.add(m.material);
      // Include the harness and shoes in the pilot's body shadow.
      if(m.isMesh&&(m.receiveShadow||wing&&m!==wing))body.add(m.material);
    });
    for(const material of mats){
      const previous=material.onBeforeCompile;
      material.onBeforeCompile=function(shader,renderer){
        previous.call(this,shader,renderer);
        Object.assign(shader.uniforms,structures.uniforms,sunlight.uniforms);
        if(wing){
          shader.uniforms.wingFrame={value:wing.matrixWorld};
          shader.uniforms.inflation=wing.userData.inflation;
          shader.fragmentShader='#define WING_SHADOWS\n'+wingShadowGLSL+shader.fragmentShader;
        }
        if(body.has(material)){
          const {caster,bones}=rig.uniforms;
          Object.assign(shader.uniforms,{caster,bones});
          shader.fragmentShader='#define RIDER_BODY\n'+bodyShadowGLSL+shader.fragmentShader;
        }
        shader.fragmentShader='#define ACTOR_SHADOWS\n'+structureGLSL+actorLightGLSL+shader.fragmentShader;
        shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`
          #include <lights_fragment_end>
          vec3 worldPoint=cameraPosition-vViewPosition*mat3(viewMatrix);
          float directSun=actorSun(worldPoint);
          #ifdef WING_SHADOWS
            if(directSun>0.)directSun*=1.-.81*wingShadow(worldPoint,sun);
          #endif
          #ifdef RIDER_BODY
            float daylightWeight=smoothstep(0.,.035,sun.y);
            reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(.66,.73,.81),daylightWeight);
            if(directSun>0.)directSun*=1.-.78*bodyShadow(worldPoint,sun);
            reflectedLight.directDiffuse*=vec3(1.14,1.10,1.02);
          #endif
          reflectedLight.directDiffuse*=directSun;
          reflectedLight.directSpecular*=directSun;`);
      };
      material.customProgramCacheKey=()=>previous.toString()+(material.userData.finish??"")+(body.has(material)?"body":"")+(wing?"wing":"");
    }
  }
  const origin=new T.Vector3(),stanceFor=makeStance(land);
  let width,height,density;
  function resize(cap,preview){
    density=cap;
    const target=preview?.height??innerHeight;
    const ratio=Math.min(devicePixelRatio,cap,preview?Math.sqrt(5200000/(innerWidth*target)):Math.sqrt(2500000/(innerWidth*innerHeight)));
    if(width===innerWidth&&height===target&&ratio===renderer.getPixelRatio())return;
    width=innerWidth;height=target;
    renderer.setDrawingBufferSize(width,height,ratio);
    camera.aspect=width/height;
  }

  const follow=chaseCamera(land,camera),speedFollow=speedCamera(land,camera),clearCamera=cameraClearance(land,camera);
  const scenery=sceneryClock();
  let yaw,drop;
  return (s,dt=0,cap=1.4,preview)=>{
    if(width!==innerWidth||height!==(preview?.height??innerHeight)||cap!==density)resize(cap,preview);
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
    mount.position.set(x,y+pose.air,z);mount.rotation.y=-heading;
    let halfTrack,poleTips;
    if(current==='ski'||current==='speed'){
      const stance=stanceFor(pose,dt,s.v<2.8);
      halfTrack=stance.halfTrack;
      if(current==='speed')animate({...pose,stance},dt);
      else poleTips=animate(origin,0,stance.pitch,stance.roll,{...pose,stance});
    }else animate(pose,dt);
    actor.fit?.(s);
    if(preview)summitCamera(camera,s,preview);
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
    sunlight.update(x,z);
    const packed=land.packed(x,z);
    const powder=preview?0:powderDepth(land,s,packed);
    rig.update(mount);
    const seconds=scenery(state,dt);
    const frustum=tiles(x,z,camera,seconds);
    const changed=trees(x,z,frustum,camera.position,state,seconds);
    structures.update(x,y,z,sky.sun.value,changed);
    flare(camera,canvas.height,dir,alpine?.39:1);
    spray({...s,packed,powder,halfTrack,poleTips,bases:actor.bases,v:s.fall?s.fall.speed*s.landing:s.v,d:-z,yaw:-heading,brake:s.brake+.85*s.skid});
    renderer.render(scene,camera);
    grade();
  };
}
