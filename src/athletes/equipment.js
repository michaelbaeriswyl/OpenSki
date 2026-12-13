import {rootRadius} from '../world/spruce.js';
import {MathUtils,Vector3} from 'three';

// Keep the render fall's identity across frames for elbow continuity.
// The simulator owns the physical joints. Offset a copy for the pose.
const poses=new WeakMap();
function shiftFall(f,delta){
  if(!f?.doll)return f;
  const d=f.doll;
  let pose=poses.get(f);
  if(!pose){
    const joints=d.joints.map(()=>({p:new Vector3()}));
    const joint=v=>joints[d.joints.indexOf(v)];
    const legs=d.legs.map(leg=>Object.fromEntries(Object.entries(leg).map(([k,j])=>[k,joint(j)])));
    pose={doll:{joints,legs,pelvis:joint(d.pelvis),chest:joint(d.chest),head:joint(d.head),collide:d.collide,height:d.height}};
    poses.set(f,pose);
  }
  const doll=pose.doll;
  Object.assign(pose,f,{doll});
  doll.weight=d.weight;
  d.joints.forEach((j,i)=>doll.joints[i].p.copy(j.p).add(delta));
  return pose;
}

// The forward ray alone misses the edge of a ski beside a post.
// In the incoming equipment frame, blend from a straight setback to
// lateral clearance, including near misses where the ray is clear.
const smooth=MathUtils.smoothstep;
function postOffset(land,s,dx,dz){
  const f=s.fall,x=f?.x??s.x,z=f?.z??s.z;
  let backSum=0,sideSum=0,rearLimit=Infinity;
  function post(a,b,r,tower){
    const u=a-x,v=b-z;
    if(Math.abs(u)>3.4||Math.abs(v)>3.4)return;
    const ahead=dx*u+dz*v,across=dz*u-dx*v,q=Math.abs(across);
    if(q>r+.75||ahead>2.96||ahead< -2.96)return;
    const board=s.sport==='board';
    const reach=tower?(board?1.12:1.13):r+(board?.19:.36);
    const edge=Math.abs(f?.edge??s.edge);
    const hit=tower?.72:.78;
    const remaining=ahead-Math.sqrt(Math.max(0,hit*hit-q*q));
    const length=reach+(board||tower?0:.125*edge);
    const back=length*smooth(ahead,0,.45)*(1-smooth(q,.315,.68))*(1-smooth(remaining,0,1.65*length));
    const sideways=-Math.sign(across)*.86*Math.max(0,r+.56+.155*edge-q)*smooth(q,.04,.37)*
      (1-smooth(Math.abs(ahead),1.18,ahead<0?2.2:2.96));
    // A second post can come into range before the first clears.
    // Accumulate continuously instead of switching at the midpoint.
    // A second post can block the backward correction. The upturned
    // tail projects farther horizontally while pointing downhill.
    if(tower&&ahead<0&&q<1){
      const grade=board?0:MathUtils.clamp(land.height(x+dx*.5,z+dz*.5)-land.height(x-dx*.5,z-dz*.5),-.45,.45);
      const tail=(board?1.60:1.62+.11*grade)*(1-smooth(q,.525,1));
      rearLimit=Math.min(rearLimit,-ahead-tail);
    }
    backSum+=back;
    sideSum+=sideways;
  }
  if(!f||f.kind==='Tree'){
    // Trees are at least 2 m from the edge of their 12 m cells.
    for(let j=Math.floor((z-1.4)/12);j<=Math.floor((z+1.4)/12);j++)
      for(let i=Math.floor((x-1.4)/12);i<=Math.floor((x+1.4)/12);i++){
        const t=land.trees?.[j*500+i];
        if(t)post(t.x,t.z,rootRadius*t.h,false);
      }
  }
  if(!f||f.kind==='Lift tower')
    for(const lift of land.lifts??[])for(const [a,b] of lift.points)post(a,b,.66,true);
  if(!backSum&&!sideSum)return;
  if(backSum>0&&rearLimit<backSum)backSum+=smooth(backSum,0,.23)*(rearLimit-backSum);
  const scale=Math.min(1,1.135/Math.hypot(backSum,sideSum));
  return {x:(-dx*backSum+dz*sideSum)*scale,z:(-dz*backSum-dx*sideSum)*scale};
}

// A wall corner can barely catch one ray. Taper by the smaller of
// the two overlaps just inside the contact.
function wallOffset(land,s,dx,dz,hit){
  const distance=s.fall?0:2*hit.fraction;
  const a=s.fall?.x??s.x+distance*dx,b=s.fall?.z??s.z+distance*dz;
  let facing=1;
  for(const side of [-.29,.29]){
    const u=side*dz,v=-side*dx;
    const cross=land.sweep(a+.23*dx+u,b+.23*dz+v,-u,-v,0,0,true);
    if(cross?.kind!==hit.kind)return;
    facing=Math.min(facing,1-smooth(cross.fraction,0,1));
  }
  const reach=s.sport==='board'?.49:.70;
  const back=reach*facing*(1-smooth(distance,0,1.65*reach));
  if(back)return {x:-dx*back,z:-dz*back};
}

// Blend the launch into the existing rhythmic low-speed stroke. No
// impulse or vertical displacement is added to the board or the camera.
function departing(land,s){
  const start=s.pushOff,t=s.t-start.t;
  const release=start.release==null?1:1-smooth(s.t-start.release,0,.16);
  const arc=smooth(t,0,.14)*(1-smooth(t,.46,.79));
  const weight=arc*release;
  if(!weight||s.fall||s.guard||s.air||s.pivot)return s;
  const pole=Math.max(s.pole,weight);
  if(s.sport==='board')return {...s,pole,bounce:weight,drive:s.pole};
  const d=Math.sin(start.heading),c=Math.cos(start.heading);
  const travel=Math.hypot(s.x-start.x,s.z-start.z);
  const load=release*smooth(t,.025,.15)*(1-smooth(t,.32,.51))*(1-smooth(travel,.48,.92));
  const anchors=load?[-1,1].map(side=>{
    const x=start.x+side*.48*c+.06*d,z=start.z+side*.48*d-.06*c;
    return {x,y:land.height(x,z)-.012,z,poleSide:side,weight:load};
  }):null;
  // When the player lets go the drive winds down, then its phase
  // resets to zero. Blend in only the remaining share of that stroke
  // so the launch follows through even during an unpowered glide.
  const stroke=MathUtils.lerp(t/.78,s.stroke+start.cycles,(1-arc)*s.pole/pole);
  return {...s,pole,stroke,anchors};
}

// Compress, extend and rock off the tails. Keep the physical trajectory
// and chase camera continuous. Rejoin the arc before a normal jump peaks.
export function jumpPose(s){
  if(s.jumpStart==null||!s.air||s.fall||s.fromCrest)return s;
  const age=s.t-s.jumpStart;
  if(age<0||age>=.26)return s;
  const load=smooth(age,0,.075)*(1-smooth(age,.075,.165));
  const stretch=smooth(age,.075,.155)*(1-smooth(age,.155,.26));
  // Shorter arcs need an earlier tail release. Estimate the initial
  // rise relative to the snow from the displacement and gravity.
  const rise=s.air/Math.max(age,.001)+4.905*age;
  const lift=smooth(rise,1.95,2.38),peak=.12+.02*lift;
  const nose=smooth(age,.075,peak)*(1-smooth(age,peak,.18+.042*lift));
  return {...s,air:s.air-Math.min(s.air,.19)*(1-smooth(age,.07,.18+.07*lift)),
    jumpLoad:load,jumpStretch:stretch,jumpPitch:(s.sport==='board'?.144:.104)*nose};
}

export function equipmentPose(land,s){
  if(s.pushOff)s=departing(land,s);
  if(s.sport==='flight'||s.air>.35||!land.sweep)return s;
  // After the recoil has settled, sample the *outgoing* clearance in
  // the new heading. The normal avoidance field can shift the bindings
  // a few centimetres on a traverse. Ease into it during the get-up.
  const f=s.fall,progress=f?f.age/f.duration:0;
  const rising=progress>.75;
  const frame=rising?{...s,fall:null}:s;
  const heading=frame.fall?.heading??s.heading;
  const dx=Math.sin(heading),dz=-Math.cos(heading);
  const hit=frame.fall??land.sweep(s.x,s.z,dx*2,dz*2,0,0,true);
  const offset=hit?.kind==='Lake'?null:
    hit?.kind==='Building'?wallOffset(land,frame,dx,dz,hit):postOffset(land,frame,dx,dz);
  // Keep the same visual doll even when the new line needs no offset.
  // The elbow and spine solvers identify each fall by object identity.
  if(!offset)return f&&poses.has(f)?{...s,fall:shiftFall(f,new Vector3())}:s;
  const recovery=rising?smooth(progress,.75,1):1-smooth(progress,f?.kind==='Tree'?0:.17,.58);
  const fade=(1-smooth(s.air,0,.35))*recovery;
  const u=offset.x*fade,v=offset.z*fade;
  const stop=fade&&land.sweep(s.x,s.z,u,v,0,0,true);
  const amount=stop?.fraction??1;
  const x=s.x+u*amount,z=s.z+v*amount,y=land.height(x,z);
  return {...s,x,z,y,setback:Math.hypot(u,v),fall:shiftFall(f,new Vector3(x-s.x,y-s.y,z-s.z))};
}
