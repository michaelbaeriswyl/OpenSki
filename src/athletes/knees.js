import {Quaternion,Vector3 as V,MathUtils} from 'three';

const {clamp,smoothstep,lerp}=MathUtils;

// Start absorbing the impact before contact. Measure speed normal to
// the snow, so a fast downhill traverse alone never triggers a brace.
// The same load drives the last airborne frame and the first on snow.
export function landingFlex(s,slope=s.stance){
  const brace=.8;
  if(s.air>0&&s.air<1.5&&!s.fall&&s.flat){
    if(Number.isFinite(slope?.gx)&&Number.isFinite(slope.gz)&&Number.isFinite(s.course)){
      const {gx,gz}=slope;
      const closing=s.flat*(gx*Math.sin(s.course)-gz*Math.cos(s.course))-s.vy;
      const speed=closing/Math.hypot(1,gx,gz);
      if(closing<=0)return 0;
      const reach=Math.min(1.5,.22*closing);
      return brace*smoothstep(speed,.45,3.1)*(1-smoothstep(s.air,0,reach));
    }
  }
  const contact=s.touchdown;
  if(!contact||s.fall)return 0;
  const age=s.t-contact.time;
  if(age<0||age>=.54)return 0;
  const strength=smoothstep(contact.impact,.45,3.1);
  // Unload over a longer interval as nearly straight knees are more
  // sensitive to vertical hip displacement.
  const phase=lerp(brace,1,smoothstep(age,0,.118))*(1-smoothstep(age,.118,.54))**1.6;
  const next=s.jumpStart!=null&&s.jumpStart>=contact.time?1-smoothstep(s.t-s.jumpStart,0,.075):1;
  return strength*phase*next;
}

// Work in the frame of the running surfaces. A falling chest can roll
// farther than the pelvis while both boots are attached. Give the thighs
// room to fold behind the heels instead of pushing the knees sideways.
export function fallLoad(fall){
  return smoothstep(fall.age,0,.29)*(1-smoothstep(fall.age/fall.duration,.78,1));
}

export function seatHips(hips,origin,rotation,fall,board){
  const local=hips.clone().sub(origin).applyQuaternion(rotation.clone().invert());
  const load=smoothstep(fall.drop,0,.67);
  local.x=clamp(local.x,-.14,.14);
  local.y=clamp(local.y,.108,.78);
  const depth=1-smoothstep(local.y,.09,.77);
  const setback=.35*depth+.032*load;
  local.z=clamp(local.z,setback,.404);
  // As the hips settle, stop the shins from reclining over the cuffs.
  local.y=Math.max(local.y,.103+.010*depth);
  const reach=board?.765:.78;
  local.clampLength(0,reach);
  return hips.lerp(local.applyQuaternion(rotation).add(origin),fallLoad(fall));
}

// Two equal links. Split the lateral displacement between hip and ankle,
// then solve the remaining triangle in the plane of the boot. The positive
// root always folds the knee toward the toe, even in a backward slide.
export function hinge(ankle,hip,rotation,length,aim,fall){
  const d=hip.clone().sub(ankle).applyQuaternion(rotation.clone().invert());
  const h=Math.sqrt(Math.max(0,length**2-.25*d.lengthSq()));
  const span=Math.max(1e-6,Math.hypot(d.y,d.z));
  const bend=new V(0,d.z/span,-d.y/span).applyQuaternion(rotation);
  const line=hip.clone().sub(ankle).normalize();
  const entry=aim.clone().addScaledVector(line,-aim.dot(line)).normalize();
  return ankle.clone().lerp(hip,.5).addScaledVector(entry.lerp(bend,fallLoad(fall)).normalize(),h);
}

// A torso rolled far across a steep board can cross the quaternion
// half-turn during the handoff from the ragdoll. The shortest arc then
// changes sides in one frame. Bound the twist while the rider rises,
// before solving head clearance. Keep this history on the visual rig.
const recovery=new WeakMap();

// A pair of fixed boots limits forward folding. Redirect excess
// chest pitch into the side roll as the thighs approach the jacket.
export function braceSpine(body,frame,fall,board=false){
  const w=fallLoad(fall)*(board?smoothstep(fall.age,.2,.38):1);
  if(!w)return;
  const spine=new V(0,1,0).applyQuaternion(body.quaternion);
  const axis=spine.clone().applyQuaternion(frame.clone().invert());
  const limit=board?-.105:-.055;
  if(axis.z<limit){
    const target=axis.clone();
    target.y+=.53*(limit-axis.z);
    target.x+=(board?0:.37)*fall.side*(limit-axis.z);
    if(!board)target.x+=fall.side*1.19*smoothstep(fall.age,.29,.59)*(1-smoothstep(fall.age/fall.duration,.47,.70))*(limit-axis.z);
    target.z=limit;
    target.normalize().applyQuaternion(frame);
    const q=new Quaternion().setFromUnitVectors(spine,target);
    body.quaternion.premultiply(new Quaternion().slerp(q,w));
  }
  if(fall.doll&&fall.age/fall.duration>.45){
    const last=recovery.get(body);
    const dt=last?.fall===fall?fall.age-last.age:-1;
    if(dt>=0&&dt<.1){
      const limit=dt*9;
      if(last.q.angleTo(body.quaternion)>limit)
        body.quaternion.copy(last.q.rotateTowards(body.quaternion,limit));
    }
    recovery.set(body,{fall,age:fall.age,q:body.quaternion.clone()});
  }
  if(!fall.doll)return;
  const root=body.parent;
  root.updateWorldMatrix(true,false);
  const inv=root.matrixWorld.clone().invert();
  for(let i=0;i<4;i++){
    const neck=new V(0,.649,-.086).applyQuaternion(body.quaternion);
    const p=neck.clone().add(body.position).applyMatrix4(root.matrixWorld);
    fall.doll.collide({p,r:.191});
    const aim=p.applyMatrix4(inv).sub(body.position).normalize();
    body.quaternion.premultiply(new Quaternion().setFromUnitVectors(neck.normalize(),aim));
  }
}
