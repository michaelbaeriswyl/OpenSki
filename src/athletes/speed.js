import * as T from 'three';
import {launchShape} from './inflate.js';
import {fabricPose} from './touchdown.js';
import {coatedFinish} from '../rendering/ski-kit.mjs';
import {makeRider} from './rider.js';
import {canopyMaterial,fabric,harnessPack} from './wing.js';
import {arc,drawLines,speedBrake,speedGrip,speedRing,speedSlack,speedPivot,speedScale} from './canopy.js';

// The ski frame pitches with the slope. While launching, lift the
// brakes relative to the jacket so they stay in front of the shoulders.
const grip=new T.Vector3(),along=new T.Vector3(),out=new T.Vector3();
const inverse=new T.Quaternion();
function hold(side,shoulder,elbow,hand,root,s,torso){
  const glide=T.MathUtils.smoothstep(s.air,.85,2.2);
  speedGrip(hand,s,side);
  const height=hand.y;
  if(glide>0){
    hand.applyQuaternion(inverse.copy(root.quaternion).invert());
    const loose=speedSlack(s);
    if(loose)hand.lerp(grip.set(side*.31,-.32,-.13).add(shoulder),loose);
    hand.x=side*Math.max(side*hand.x,side*shoulder.x+.20+.16*(1-T.MathUtils.smoothstep(s.air,0,2)));
  }
  out.set(side,-.57,.52);
  if(glide<1){
    const lift=T.MathUtils.smoothstep(s.inflation??1,.09,.76);
    grip.set(side*(.26+.04*lift),height-1.29,-.32+.09*lift).applyQuaternion(torso).add(shoulder);
    hand.lerp(grip,1-glide);
    out.lerp(along.set(side*.15,-1,.36).applyQuaternion(torso),1-glide);
  }
  const reach=along.subVectors(hand,shoulder).clampLength(.12,.602).length();
  hand.copy(shoulder).add(along);
  along.normalize();
  out.addScaledVector(along,-out.dot(along)).normalize();
  elbow.lerpVectors(shoulder,hand,.5).addScaledVector(out,Math.sqrt(.315**2-.25*reach**2));
}

export function makeSpeed(mount,bind,sunGLSL,land){
  const ski=makeRider(mount,bind,sunGLSL,land,hold),origin=new T.Vector3();
  const pivot=new T.Group(),controls=new T.Vector2();
  const wing=new T.Mesh(fabric(),canopyMaterial(sunGLSL,controls));
  wing.name='speedwing';
  wing.position.y=-1;
  wing.userData.inflation={value:1};
  pivot.add(wing);mount.add(pivot);
  // Four spans leave fourteen slots for the body, boots and both skis.
  const shadows=[],deform=fabricPose(wing.geometry);
  for(let i=-2;i<2;i++)shadows.push(bind?.(wing,arc(i/2),arc((i+1)/2),.7*speedScale));
  let resting;

  const geometry=new T.BufferGeometry();
  const strands=new T.Float32BufferAttribute(new Float32Array(2*12*4*6),3);
  geometry.setAttribute('position',strands);
  const lines=new T.LineSegments(geometry,new T.LineBasicMaterial({
    color:0x514644,transparent:true,opacity:.41,depthWrite:false
  }));
  lines.name='Speed suspension';lines.frustumCulled=false;
  mount.add(lines);
  const body=mount.getObjectByName('shell'),up=new T.Vector3(0,1,0);
  // The flight pack belongs to the harness, independent of the optional
  // ski pack. Keep it clear of the hood and the hips during launch.
  body.add(harnessPack(true));
  const strap=new T.CylinderGeometry(.014,.014,1,7);
  const webbing=coatedFinish({color:0x30282b},.61);
  const risers=[-1,1].map(side=>{
    // Run the webbing from the outside of the hip up the front of
    // the pack strap. The free riser continues ahead of the sleeve.
    // Seat the fixed end inside the fitted hem, keeping the riser guide
    // and suspension line endpoints in their original positions.
    const hip=new T.Vector3(side*.154,-.04,-.076);
    const guide=new T.Vector3(side*.17,.54,-.15);
    const belt=new T.Mesh(strap,webbing);
    belt.name='Speed harness';
    belt.position.lerpVectors(hip,guide,.5);
    belt.scale.y=hip.distanceTo(guide);
    belt.quaternion.setFromUnitVectors(up,guide.clone().sub(hip).normalize());
    body.add(belt);
    const riser=new T.Mesh(strap,webbing);
    riser.name='Speed riser';
    mount.add(riser);
    const over=new T.Mesh(strap,webbing);
    over.name='Speed shoulder';
    mount.add(over);
    const ring=new T.Vector3(),anchor=new T.Vector3(),axis=new T.Vector3();
    const back=new T.Vector3(),bend=new T.Vector3();
    const local=p=>p.applyQuaternion(body.quaternion).add(body.position).applyQuaternion(body.parent.quaternion);
    function connect(mesh,a,b){
      mesh.position.lerpVectors(a,b,.5);
      mesh.scale.y=axis.subVectors(b,a).length();
      mesh.quaternion.setFromUnitVectors(up,axis.normalize());
    }
    return (hand,layout,s)=>{
      const slack=speedSlack(s);
      local(anchor.copy(guide));
      local(back.set(side*.21,.39,.24));
      speedRing(ring,side,s,pivot,anchor,back);
      over.visible=slack>0;
      if(over.visible){
        local(bend.set(side*.19,.555,.08)).lerp(anchor,1-slack);
        connect(over,anchor,bend);
      }
      connect(riser,over.visible?bend:anchor,ring);
      drawLines(side,ring,hand,pivot,controls,line,layout?.shape,layout?.slack,layout?.ground);
    };
  });
  let n;
  function line(a,b){
    strands.setXYZ(n++,a.x,a.y,a.z);
    strands.setXYZ(n++,b.x,b.y,b.z);
  }
  return s=>{
    // Terrain support is exact on snow. Once clear of it, level the
    // airborne stance so the ski tips lead slightly up into the airflow.
    const {stance}=s;
    const glide=s.fall?0:T.MathUtils.smoothstep(s.air,.85,2.2);
    const hands=ski(origin,0,stance.pitch*(1-glide),stance.roll*(1-glide),s);
    speedPivot(pivot,s);
    pivot.updateMatrix();
    const layout=launchShape(land,s);
    const tension=T.MathUtils.smoothstep(s.inflation??1,.94,1);
    controls.set(tension*speedBrake(s),tension*s.edge);
    // Avoid re-shaping a stationary wing on every preview or waiting frame.
    if(s.inflation===0&&!s.v){
      if(!resting||resting.x!==s.x||resting.z!==s.z||resting.heading!==s.heading)
        resting={x:s.x,z:s.z,heading:s.heading,age:4};
    }else resting=null;
    deform(layout?.shape,resting);
    wing.userData.inflation.value=tension;
    for(const [i,part] of shadows.entries())if(part){
      for(const [point,u] of [[part.a,i/2-1],[part.b,(i+1)/2-1]]){
        point.fromArray(arc(u));
        layout?.shape(point,u,.25);
      }
      part.radius=speedScale*(.7-.53*(layout?.slack??0));
    }
    n=0;
    risers[0](hands[0],layout,s);
    risers[1](hands[1],layout,s);
    strands.needsUpdate=true;
  };
}
