import {absorption,glideSpring} from './absorption.js';
import {makeAirbornePose} from './airborne.js';
import {crossSupport} from './base-contact.js';
import * as T from 'three';
import {twin,directional} from './ski-profile.js';
import {clamp} from '../world/terrain.js';

const {sin,cos,atan,max,min,abs}=Math;
const vec=()=>new T.Vector3();

// In the skier's horizontal heading frame, find the snow surface under the
// entire bent ski. Separate contacts fore and aft of the boot to balance it.
function supportHeights(height,centre,rotation,bend,{base,stations},final=false){
  const p=vec(),width=vec().set(1,0,0).applyQuaternion(rotation);
  let front=-Infinity,rear=-Infinity,boot=-Infinity;
  for(const point of final?stations:base){
    const {w}=point;
    p.set(0,point.y+bend*point.weight,point.z).applyQuaternion(rotation);
    const x=centre.x+p.x,z=centre.z+p.z,dx=w*width.x,dz=w*width.z,dy=w*width.y;
    const required=(final?crossSupport(height,x,z,dx,dz,dy):
      max(height(x+dx,z+dz)-dy,height(x-dx,z-dz)+dy))-p.y;
    if(point.z<0)front=max(front,required);
    else rear=max(rear,required);
    if(abs(point.z)<.12)boot=max(boot,required);
  }
  // With both edges and the crown sampled at every rendered station,
  // a millimetre of clearance is sufficient for the interpolation error.
  return {front,rear,boot,lift:max(front,rear)+.001};
}

function support(height,centre,edge,load,yaw,level,shape){
  const {x,z}=centre;
  // Resolve each ski on its own axis before fitting the base to the snow.
  // Rotating an already-fitted ski can bury the shovel on a traverse.
  const c=cos(yaw),d=sin(yaw);
  const sample=(u,v)=>height(x+c*u+d*v,z-d*u+c*v);
  const across=(sample(.44,0)-sample(-.44,0))/.88;
  let pitch=atan((sample(0,-.72)-sample(0,.72))/1.44);
  const r=max(.12,.72*cos(pitch));
  pitch=atan((sample(0,-r)-sample(0,r))/(2*r));

  const rotation=new T.Quaternion(),angles=new T.Euler();
  let bend=0;
  // A rigid ski can balance entirely on the shovel at a slope change.
  // Equalize support heights, then flex if the binding bridges a hollow.
  for(let pass=0;pass<3;pass++){
    // A traversing ski rests on the uphill edge. Counter the crossfall
    // before fitting contact, keeping each binding at its own elevation.
    const slope=atan(across*cos(pitch));
    const bank=slope-level*clamp(slope,-.68,.68)-.53*edge;
    rotation.setFromEuler(angles.set(pitch,yaw,bank,'YXZ'));
    const {front,rear,boot,lift}=supportHeights(height,centre,rotation,bend,shape,pass===2);
    centre.y=lift;
    if(pass===2)break;
    pitch=clamp(pitch+atan((front-rear)*cos(pitch)/1.45),-1.48,1.48);
    if(pass===0)bend=min(.038*load,max(0,(min(front,rear)-boot)*cos(pitch)*.75));
  }
  return {position:centre,rotation,bend};
}

function fitFoot(height,torso,side,edge,air,release,wedge,halfTrack,level,slide,s,jump){
  const fall=s.fall;
  const neutral=vec().set(side*halfTrack,0,-.103*side*edge+.036*side*slide);
  const origin=neutral.clone().applyQuaternion(torso);
  const w=fall?.doll?.weight;
  if(w){
    const a=fall.doll.legs[side<0?0:1].ankle.p;
    const dx=a.x-s.x,dz=a.z-s.z;
    const c=cos(s.heading),d=sin(s.heading);
    const target=vec().set(c*dx+d*dz,0,-d*dx+c*dz);
    origin.lerp(target.sub(origin).clampLength(0,.068).add(origin),w);
  }
  // The tips turn inward and both inside edges bite. Reduce toe-in on
  // steep cross-slopes where projected boot spacing leaves less clearance.
  const yaw=side*min(.17*wedge,max(0,(side*origin.x-.11)/1.07))+.105*slide;
  const bank=edge*(1-.64*wedge)-side*.27*wedge;
  const shape=s.sport==='speed'?directional:twin;
  const foot=support(height,origin.clone(),bank,1-.5*side*edge,yaw,level,shape);
  const {position,rotation}=foot;
  if(air>0){
    // Release the binding from the terrain fit. Recheck the final rotated
    // ski so a raised obstacle cannot cut through it during the transition.
    const fly=min(1,air*1.36);
    const extend=s.sport==='speed'&&!s.fall?T.MathUtils.smoothstep(air,.5,1.5):0;
    // Gather the skis together, then reach for the snow with both feet.
    const w=jump?.weight??0,reach=jump?.reach??0;
    const kneeLift=.057+w*(.036*(jump?.gather??0)-.048*reach-.018)+(.033-.027*w)*side;
    const free=vec().set(side*(.154+(.023-.029*w)*fly),.016*abs(edge)+fly*kneeLift*(1-.85*extend),
      -.103*side*edge-(.087-.069*w)*side*fly).applyQuaternion(torso);
    // Lead with the tips on a small jump. Use the running surface
    // under the skis as the reference, independent of torso dive.
    const freeFlight=T.MathUtils.smoothstep(air,.38,.85);
    const toe=side*(.046-.042*w)*fly;
    const nose=new T.Quaternion().setFromEuler(new T.Euler(.086,toe,0));
    const tilt=new T.Quaternion().setFromEuler(new T.Euler(.105+w*(.016-.098*reach),toe,-.53*edge));
    const target=rotation.clone().multiply(nose).slerp(tilt.premultiply(torso),freeFlight);
    rotation.slerp(target,release);
    if(s.jumpPitch)rotation.multiply(new T.Quaternion().setFromAxisAngle(vec().set(1,0,0),s.jumpPitch));
    if(s.sport==='speed'&&!s.fall&&(s.jumpStart!=null||s.pitch)){
      // Lead with the shovels after a jump, then settle back into trim.
      // Apply this before the support pass so the tails stay above snow.
      const smooth=T.MathUtils.smoothstep;
      const age=s.jumpStart==null?1:s.t-s.jumpStart;
      const jump=smooth(age,.07,.2)*(1-smooth(age,.38,.85));
      const level=1-smooth(air,.85,2.2);
      const pitch=Math.asin(clamp(2*(rotation.x*rotation.w-rotation.y*rotation.z),-1,1));
      const rise=min(.82,air,max(0,.19-pitch))*level*jump+clamp(s.pitch*.97,-.14,.095)*(1-level*jump);
      rotation.multiply(new T.Quaternion().setFromAxisAngle(vec().set(1,0,0),rise*smooth(air,0,.16)));
    }
    position.lerp(free,release);
    foot.bend*=1-release;
    const {lift}=supportHeights(height,position,rotation,foot.bend,shape,true);
    position.y=max(position.y,lift-air);
  }
  const inverse=torso.clone().invert();
  position.applyQuaternion(inverse);
  rotation.premultiply(inverse);
  // A near-vertical wall may require tens of metres of clearance for a
  // horizontal ski. Prefer a reachable, partially buried boot on such faces.
  position.sub(neutral).clampLength(0,.65).add(neutral);
  return foot;
}

export function makeStance(land){
  let lean,pitch,roll,compression,width,grounded,absorb;
  const settle=glideSpring();
  const airborne=makeAirbornePose(land);
  return (s,dt,restingPoles=false,packed=1,trajectory=s)=>{
    // The takeoff pose lowers the boots briefly. Predict flight from the
    // unmodified clearance so the leg extension cannot shorten the arc.
    const jump=airborne(trajectory);
    const {heading,x,y,z,air}=s,c=cos(heading),d=sin(heading);
    // No high-speed lean while stepping through a stationary turn.
    const edge=s.edge*(1-.8*(s.pivotLean||0)*(1-T.MathUtils.smoothstep(s.v,.25,3.6)));
    const height=(right,back)=>land.height(x+c*right-d*back,z+d*right+c*back)-y;
    const {gx,gz}=land.slope(x,z,1.5);
    const cross=atan(gx*c+gz*d),down=atan((gx*d-gz*c)*cos(cross));
    // Filter the torso only. Lagged boots can tunnel into snow. Let go of
    // ground orientation during flight and ease back toward the landing.
    const release=T.MathUtils.smoothstep(air,0,.28);
    const blend=dt&&s.t>0?1-Math.exp(-dt*13):1;
    const follow=dt&&s.t>0?blend*(1-release):1;
    pitch=T.MathUtils.lerp(pitch??down,down,follow);
    roll=T.MathUtils.lerp(roll??cross,cross,follow);
    // Keep the airborne pose through touchdown, then bring the hips
    // back over the skis as the legs unload.
    const weight=air?min(blend===1?1:grounded??1,1-release):1-T.MathUtils.smoothstep(s.landing,.18,.78);
    grounded=T.MathUtils.lerp(grounded??weight,weight,blend);
    // Preserve some flex while the aerial tuck opens for landing.
    const preload=air&&s.vy<0?.32*(1-T.MathUtils.smoothstep(air,0,.52))*T.MathUtils.smoothstep(-s.vy,1,5):0;
    const target=max(preload,s.compress+.18*s.landing);
    compression=T.MathUtils.lerp(compression??target,target,blend);
    const tilt=pitch+clamp(s.vy,-5,5)*.034*release;
    const torso=new T.Quaternion().setFromEuler(new T.Euler(tilt,0,roll,'ZXY'));
    // The same filtered pressure drives deceleration and leg motion. A
    // brief press stays shallow. Holding keeps the stance through the stop.
    const pressure=(s.travel>0||s.v>0)?s.brake:0;
    const wedge=pressure*(1.3-.3*pressure)*(1-release);
    const spread=s.fall?.drop??0;
    // Open the stance under lateral load or on a traverse. Draw the
    // boots together in a straight tuck. Ease the width before seating
    // the skis so each edge is still fitted to this frame's snow.
    const bank=T.MathUtils.smoothstep(abs(roll),.08,.43);
    const load=.017*edge**2+.008*bank-.007*s.tuck;
    const adjust=T.MathUtils.smoothstep(s.v,2,10)*min(.022,load)*(1-release);
    width=T.MathUtils.lerp(width??adjust,adjust,blend);
    // Leave the clearance reserved by the obstacle avoidance pose.
    const room=1-T.MathUtils.smoothstep(s.setback||0,0,.27);
    const spacing=.154+.126*wedge+.096*spread+room*width*(1-wedge)*(1-release)*(1-spread);
    // Ease the edges back in with the torso on landing. Let deliberate
    // carves, snowploughs and impact poses control their own edge angle.
    const level=grounded*(1-T.MathUtils.smoothstep(abs(edge),.04,.65))*(1-wedge)*(1-spread)*(1-(s.guard||0));
    const feet=[-1,1].map(side=>fitFoot(height,torso,side,edge,air,release,wedge,spacing,level,spread*(s.fall?.side??0),s,jump));
    // Trail rows use horizontal offsets, even on a cross-slope.
    const halfTrack=.5*feet[1].position.clone().sub(feet[0].position).applyQuaternion(torso).x;
    // Keep extra knee travel in reserve when bracing on a crease.
    // Compare opposing points to cancel out the grade of a planar slope.
    const brace=s.guard?s.guard*T.MathUtils.smoothstep(
      max(abs(height(0,.75)+height(0,-.75)),abs(height(.5,0)+height(-.5,0))),.015,.13):0;
    // Let the torso settle over the new edge after the feet change sides.
    // Leave the ski fit and steering on the current physical edge.
    lean=T.MathUtils.lerp(lean??edge,edge,dt&&s.t>0&&!s.fall?1-Math.exp(-dt*7):1);
    // Limit abrupt changes at lips where support can vanish in one tick.
    // Small rollers stay in phase with the snow, even in a tuck.
    const targetFlex=absorption(s,height);
    const travel=1.8*dt;
    // Release residual travel over several ticks when a fall begins.
    absorb=dt>0&&s.t>0&&(s.sport==='ski'||s.sport==='speed')&&absorb!==undefined
      ?clamp(targetFlex,absorb-travel,absorb+travel):targetFlex;
    const rebound=settle(s,dt,targetFlex,packed);
    return {absorb,rebound,jump,gx,gz,lean,pitch:tilt,roll,grounded,feet,compression,down,cross,halfTrack,edge,brace,height:s.pivot||restingPoles||s.pole?height:undefined};
  };
}
