import {MathUtils} from 'three';

// Ease only the in-frame drop. The camera and its target move together,
// so the view keeps its angle while the pilot pulls the lines.
export function flightDrop(previous,vy,dt){
  const target=.95*MathUtils.smoothstep(-vy,3,6.5);
  return dt&&previous!==undefined ? MathUtils.damp(previous,target,5,dt) : target;
}

// Ground camera, separate from the free-flight and landing orbits.
export function chaseCamera(land,camera){
  let yaw,camY,offsetX=0,offsetZ=0,pitch;
  return (state,s,dt)=>{
    const {heading}=s;
    // Let the rider rise in frame on short rollers. A deliberate jump
    // still uses the full airborne framing.
    const air=s.air*(s.fromCrest?.45:1);
    // Let the rider move to clear posts without making the camera
    // copy the entire avoidance impulse. Keep steering independent.
    const ease=dt?1-Math.exp(-dt*9):1;
    offsetX+=(s.x-state.x-offsetX)*ease;
    offsetZ+=(s.z-state.z-offsetZ)*ease;
    const x=state.x+offsetX,z=state.z+offsetZ;
    const raw=land.height(x,z);
    const v=s.fall?s.fall.speed*Math.exp(-4*s.fall.age):s.v;
    const lag=1-Math.exp(-dt*8);
    const board=s.sport==='board';
    const chase=board?s.course:heading-.65*s.slip;
    yaw=dt&&yaw!==undefined?yaw+Math.atan2(Math.sin(chase-yaw),Math.cos(chase-yaw))*
      (board?1-Math.exp(-dt*17):lag):chase;
    // During a fall, look past the pack and bent knees toward the
    // downhill shoulder. Return to the usual chase before steering.
    const phase=s.fall?s.fall.age/s.fall.duration:0;
    const reveal=MathUtils.smoothstep(phase,0,.31)*(1-MathUtils.smoothstep(phase,.48,.98));
    const bearing=yaw-.4*(s.fall?.side??0)*reveal;
    const back=(board?5.85:6.3)+v*.038-1.25*reveal;
    const dx=Math.sin(bearing),dz=-Math.cos(bearing);
    const cx=x-dx*back,cz=z-dz*back;
    const floor=land.height(cx,cz);
    // Filter both ends of the camera boom along the viewing direction.
    // Symmetric metre-spaced taps cancel on a steady grade. Weight them
    // 1:2:3:4:5:4:3:2:1 and bound the correction near cliffs and crests.
    // The actual snow height still governs clearance and rider contact.
    const strength=.9*MathUtils.smoothstep(v,1,9);
    function ground(x,z,h,limit){
      if(!strength)return h;
      let sum=0;
      for(let j=1;j<=4;j++){
        const ahead=land.height(x+j*dx,z+j*dz);
        const behind=land.height(x-j*dx,z-j*dz);
        sum+=(5-j)*(ahead+behind-2*h);
      }
      return h+strength*limit*Math.tanh(sum/(25*limit));
    }
    const y=ground(x,z,raw,.22);
    // On steep descents the uphill camera crosses much sharper features
    // than the rider. Give that end more range, keeping the clearance
    // floor on the unfiltered surface even on the first frame.
    const steep=MathUtils.smoothstep((floor-raw)/back,.4,1);
    const target=Math.max(ground(cx,cz,floor,.35+2*steep)+2.6,y+2.85)+.36*air;
    const rise=1-Math.exp(-dt*(8-steep));
    camY=Math.max(floor+1.45,raw+2.3,dt&&camY!==undefined?camY+(target-camY)*rise:target);
    const cameraHeight=camY+.38*reveal+(board?.26:0);
    camera.position.set(cx,cameraHeight,cz);
    camera.fov=(camera.aspect<.9?72:55)+.2*v-5*reveal;
    camera.updateProjectionMatrix();
    // Limit pitch on the steepest faces to keep the skier in the frame.
    const focus=y+1.94-.55*reveal+.58*air+Math.max(0,camY-y-3)*.32;
    const center=Math.atan2(cameraHeight-y-.8-air,back);
    const angle=Math.max(center-.25,Math.atan2(cameraHeight-focus,back));
    // Damp small pitch changes at elevation sample boundaries. Bound
    // lag so the subject stays in frame on a crest or at touchdown.
    pitch=dt&&pitch!==undefined?MathUtils.clamp(pitch+(angle-pitch)*(1-Math.exp(-dt*(26-5*steep))),angle-.06,angle+.06):angle;
    camera.lookAt(x,cameraHeight-back*Math.tan(pitch),z);
    camera.rotateZ(-(s.boardLean??s.edge)*.031);
  };
}

// Watch the canopy rise from beside the skier. Keep the regular chase
// through flight, including when braking makes the fabric sag.
export function speedCamera(land,camera){
  let yaw,height,loose;
  return (s,dt)=>{
    const {x,z}=s,feet=s.y+s.air;
    const desired=s.heading-.62*s.slip;
    const delta=desired-yaw;
    yaw=dt&&yaw!==undefined?yaw+Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-8*dt)):desired;
    const portrait=camera.aspect<.9;
    camera.fov=portrait?66:52;
    const fill=s.inflation??1;
    const ground=s.air?0:1;
    const back=Math.max(9.8,7.7/camera.aspect)+.026*s.v+1.05*ground*(1-fill);
    // Keep the pilot visible as the trailing canopy sweeps past head
    // height. Ease into the normal chase once the fabric clears them.
    const opening=ground*(1-MathUtils.smoothstep(fill,.69,.97));
    loose=dt&&loose!=null?MathUtils.damp(loose,opening,opening>loose?11:2.5,dt):opening;
    const angle=yaw-1.38*loose;
    const fx=x-2.15*loose*Math.sin(yaw),fz=z+2.15*loose*Math.cos(yaw);
    const cx=fx-Math.sin(angle)*back,cz=fz+Math.cos(angle)*back;
    const floor=land.height(cx,cz);
    const target=Math.max(floor+2.35,feet+3.05+.29*back+loose*.45);
    height=dt&&height!==undefined?MathUtils.damp(height,target,8,dt):target;
    height=Math.max(floor+1.5,feet+3.1,height);
    camera.position.set(cx,height,cz);
    camera.updateProjectionMatrix();
    camera.lookAt(fx,feet+2.95-loose*(1.93-1.9*MathUtils.smoothstep(fill,.38,.83)),fz);
    camera.rotateZ(-.09*s.bank);
  };
}
