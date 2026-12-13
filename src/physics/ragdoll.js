import {rootRadius} from '../world/spruce.js';
import {Vector3 as V,Quaternion,Matrix4,MathUtils} from 'three';
const {clamp}=MathUtils;

const up=new V(0,1,0),smooth=MathUtils.smoothstep;

// Build a small collision set once per fall. Snow is sampled continuously.
// Use actual trunk widths here, not the swept clearance of a whole skier.
function surroundings(land,x,z){
  const posts=[],walls=[];
  const add=(a,b,r,top)=>{
    if(Math.hypot(x-a,z-b)<12)posts.push({x:a,z:b,r,top});
  };
  for(let j=Math.floor(z/12)-1;j<=Math.floor(z/12)+1;j++){
    for(let i=Math.floor(x/12)-1;i<=Math.floor(x/12)+1;i++){
      const t=land.trees?.[500*j+i];
      if(t)add(t.x,t.z,rootRadius*t.h,t.y+t.h);
    }
  }
  for(const lift of land.lifts??[])for(const [a,b] of lift.points)add(a,b,.66,land.height(a,b)+11.25);
  for(const [index,roof] of (land.roofs??[]).entries()){
    const bounds=land.buildings?.[index];
    if(bounds&&Math.hypot(bounds[0]-x,bounds[1]-z)>10+Math.hypot(bounds[2],bounds[3]))continue;
    for(const ring of roof.rings){
      for(let i=0;i<ring.length;i++){
        const [a,b]=ring[i],[c,d]=ring[(i+1)%ring.length],dx=c-a,dz=d-b;
        const length=dx*dx+dz*dz;
        if(!length)continue;
        const t=clamp(((x-a)*dx+(z-b)*dz)/length,0,1);
        if(Math.hypot(x-a-t*dx,z-b-t*dz)<10)walls.push({a,b,dx,dz,length,top:bounds?.[5]??Infinity});
      }
    }
  }
  function push(p,x,z,r){
    const dx=p.x-x,dz=p.z-z,d2=dx*dx+dz*dz;
    if(d2>=r*r)return;
    if(d2<1e-12){p.x+=r;return}
    const k=r/Math.sqrt(d2)-1;
    p.x+=dx*k;p.z+=dz*k;
  }
  return joint=>{
    const {p,r}=joint;
    for(const t of posts)if(p.y<t.top+r)push(p,t.x,t.z,t.r+r+.015);
    for(const w of walls){
      if(p.y>w.top+r)continue;
      const u=clamp(((p.x-w.a)*w.dx+(p.z-w.b)*w.dz)/w.length,0,1);
      push(p,w.a+u*w.dx,w.b+u*w.dz,r+.01);
    }
    const floor=land.height(p.x,p.z)+r;
    if(p.y<=floor){p.y=floor;joint.touch=true}
  };
}

// Position-based dynamics, in world metres. The four corners and back of
// the jacket form a braced volume. All limbs and the head carry momentum.
export function ragdoll(land,s,f){
  const board=s.sport==='board',side=f.side;
  const collide=surroundings(land,s.x,s.z);
  const right=new V(Math.cos(s.heading),0,Math.sin(s.heading));
  const front=new V(Math.sin(s.heading),0,-Math.cos(s.heading));
  const axis=board?right.clone().multiplyScalar(.56).addScaledVector(front,-.83):right;
  const forward=new V().crossVectors(up,axis);
  const center=new V(s.x,s.y+s.air,s.z);
  const strength=clamp(s.v/18,.25,1.25);
  const rebound=new V(f.u-s.x,0,f.v-s.z).normalize();
  const incoming=new V(Math.sin(s.course),0,-Math.cos(s.course));
  const joints=[],links=[],legs=[];
  // Resolve airborne strikes relative to the slope. The component
  // following the ground is already redirected by the rebound.
  const {gx,gz}=land.slope(s.x,s.z,1);
  const descent=s.vy-s.flat*(gx*incoming.x+gz*incoming.z);
  function particle(p,r,mass,lateral,normal,vertical){
    const v=rebound.clone().multiplyScalar(.75+1.45*strength)
      .addScaledVector(right,side*lateral*strength*.8)
      .addScaledVector(incoming,normal*strength);
    v.y=vertical+clamp(descent,-4,s.vy<0?0:1)+clamp(gx*v.x+gz*v.z,-2,2)*.68;
    const j={p,v,r,w:1/mass,last:p.clone(),touch:false};
    joints.push(j);return j;
  }
  function link(a,b,lo=a.p.distanceTo(b.p),hi=lo){
    links.push({a,b,lo,hi,weight:a.w/(a.w+b.w)});
  }
  const normal=new V(-gx,1,-gz).normalize();
  const origin=center.clone().addScaledVector(normal,board?.91:.84).addScaledVector(front,-.045);
  const initial=new Quaternion().setFromUnitVectors(up,normal);
  if(board)initial.slerp(new Quaternion(),.72);
  const at=(x,y,z)=>axis.clone().multiplyScalar(x).addScaledVector(up,y).addScaledVector(forward,z).applyQuaternion(initial).add(origin);
  const pelvis=particle(origin,.216,12,.64,-.1,-1.1);
  const chest=particle(at(0,.4,.074),.265,10,2.62,.38,-.68);
  const back=particle(at(0,.26,-.185),.14,3,2.2,.06,-.6);
  const head=particle(at(0,.635,.19),.255,5,2.94,.82,-.22);
  const torso=[pelvis,chest,back];
  for(const i of [-1,1]){
    const hip=particle(at(i*.114,0,0),.135,4,.59,-.1,-1.1);
    const shoulder=particle(at(i*.214,.4,.074),.128,4,2.66,.38,-.6-i*side*.87);
    torso.push(hip,shoulder);
    const foot=center.clone().addScaledVector(board?front:right,i*(board?-.282:.154));
    foot.y=land.height(foot.x,foot.z)+s.air+.158;
    const ankle=particle(foot,.155,4,-.32,-.35,0);
    const k=foot.clone().lerp(hip.p,.5).addScaledVector((board?right:front).clone().applyQuaternion(initial),.19);
    const knee=particle(k,.128,4,-.48,.49,-.65);
    const elbow=particle(at(i*.39,.18,.08),.104,2,2.18+i*side,.42,-1.02);
    const hand=particle(at(i*.45,.04,.32),.085,1,1.88+i*side*1.35,1.2,-1.8-i*side);
    const length=board?.425:.42;
    link(hip,knee,length);link(knee,ankle,length);link(hip,ankle,.29,2*length-.009);
    link(shoulder,elbow,.315);link(elbow,hand,.315);link(shoulder,hand,.225,.621);
    link(head,shoulder,.295,.39);
    link(hand,head,.274,2);link(elbow,chest,.284,2);
    link(hand,pelvis,.30,2);link(hand,chest,.31,2);link(knee,chest,.32,2);
    legs.push({hip,knee,ankle,shoulder,elbow,hand});
  }
  for(let i=0;i<torso.length;i++)for(let j=0;j<i;j++)link(torso[i],torso[j]);
  link(chest,head,.258);link(back,head,.414,.54);link(pelvis,head,.60,.669);
  const [l,r]=legs;
  link(l.knee,r.knee,.242,.76);link(l.hand,r.hand,.18,2);
  link(l.ankle,r.ankle,board?.564:.238,board?.564:.83);
  const delta=new V();
  function project(iterations){
    for(let iteration=0;iteration<iterations;iteration++){
      for(const {a,b,lo,hi,weight} of links){
        delta.subVectors(b.p,a.p);
        const d=delta.length();
        if(d<1e-8||d>=lo&&d<=hi)continue;
        delta.multiplyScalar(1-clamp(d,lo,hi)/d);
        a.p.addScaledVector(delta,weight);
        b.p.addScaledVector(delta,weight-1);
      }
      for(const j of joints)collide(j);
    }
  }
  // Relax anatomy and penetrations before applying impact velocities.
  // Otherwise the first projection also injects a spurious impulse.
  project(180);
  function solve(dt){
    // A spring at each binding represents the drag of the long running
    // surface. The two board bindings also share a rigid width link.
    for(const [i,{ankle}] of legs.entries()){
      const offset=(i?1:-1)*(board?.282:.17);
      const dx=offset*(board?-Math.sin(s.heading):Math.cos(s.heading));
      const dz=offset*(board?Math.cos(s.heading):Math.sin(s.heading));
      ankle.v.x+=dt*(165*(s.x+dx-ankle.p.x)-11*ankle.v.x);
      ankle.v.z+=dt*(165*(s.z+dz-ankle.p.z)-11*ankle.v.z);
      ankle.v.y+=dt*(135*(land.height(ankle.p.x,ankle.p.z)+s.air+.155-ankle.p.y)-12*ankle.v.y);
    }
    for(const j of joints){
      j.last.copy(j.p);
      j.v.y-=9.81*dt;
      j.p.addScaledVector(j.v,dt);
      j.touch=false;
    }
    project(18);
    for(const j of joints){
      j.v.subVectors(j.p,j.last).multiplyScalar(Math.exp(-(j.touch?9:4)*dt)/dt).clampLength(0,8);
    }
  }
  const doll={collide,joints,links,legs,pelvis,chest,head,back,height:land.height,weight:0,
    step(dt){
      const count=Math.ceil(dt*120);
      for(let i=0;i<count;i++)solve(dt/count);
      const t=f.age/f.duration;
      doll.weight=smooth(f.age,0,.305)*(1-smooth(t,.42,.86));
    }};
  return doll;
}

// Last rendered joint directions belong to this particular fall and mesh.
// Keep them off the simulation state so draw frequency cannot affect forces.
const bends=new WeakMap();

// Convert world-space dynamics to the current equipment frame. The torques
// about both shoulders determine roll and yaw. The helmet follows its neck.
export function poseFall(root,body,head,f){
  const d=f?.doll,w=d?.weight;
  if(!d||f.age>f.duration*.91)return;
  root.updateWorldMatrix(true,false);
  const inv=root.matrixWorld.clone().invert();
  const local=j=>j.p.clone().applyMatrix4(inv);
  const [a,b]=d.legs,p=local(d.pelvis),c=local(d.chest);
  const x=local(b.shoulder).sub(local(a.shoulder)).normalize();
  const z=x.clone().cross(c.clone().sub(p)).normalize();
  const y=z.clone().cross(x);
  const rot=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z));
  // Keep the fixed helmet offset on the same side of the surface as
  // the simulated head. Rotate the spine around the hips on contact.
  const neckPoint=new V(0,.649,-.086);
  const worldUp=up.clone().transformDirection(inv);
  for(let pass=0;pass<2;pass++){
    const v=neckPoint.clone().applyQuaternion(rot);
    const h=v.clone().add(p).applyMatrix4(root.matrixWorld);
    const gap=d.height(h.x,h.z)+.313-h.y;
    if(gap<=0)break;
    const correction=new Quaternion().setFromUnitVectors(v.clone().normalize(),v.addScaledVector(worldUp,gap).normalize());
    rot.premultiply(correction);
  }
  body.position.lerp(p,w);
  body.quaternion.slerp(rot,w);
  // Resolve the head again after blending, including the very first
  // frame where an incoming downhill lean can already touch the trunk.
  for(let pass=0;pass<4;pass++){
    const v=neckPoint.clone().applyQuaternion(body.quaternion);
    const h=v.clone().add(body.position).applyMatrix4(root.matrixWorld);
    d.collide({p:h,r:.184});
    const to=h.applyMatrix4(inv).sub(body.position).normalize();
    body.quaternion.premultiply(new Quaternion().setFromUnitVectors(v.normalize(),to));
  }
  const target=local(d.head).sub(c).applyQuaternion(rot.clone().invert()).normalize();
  const neck=new Quaternion().setFromUnitVectors(new V(0,.95,-.31).normalize(),target);
  head.quaternion.slerp(neck,w);
  const joint=(side,key)=>local(d.legs[side<0?0:1][key]);
  // A crossfade between two legal poses can cut through a curved
  // obstacle. Project the blended wrist back into its reachable space.
  joint.wrist=(hand,shoulder,side)=>{
    if(side===f.side){
      const point=hand.clone().applyMatrix4(root.matrixWorld);
      const arm=shoulder.clone().applyMatrix4(root.matrixWorld);
      const gx=(d.height(arm.x+.2,arm.z)-d.height(arm.x-.2,arm.z))*2.5;
      const gz=(d.height(arm.x,arm.z+.2)-d.height(arm.x,arm.z-.2))*2.5;
      const dist=Math.max(0,arm.y-d.height(arm.x,arm.z)-.084)/(1+gx*gx+gz*gz);
      const reach=arm.clone().addScaledVector(new V(gx,-1,gz),dist).lerp(point,.27);
      reach.y=d.height(reach.x,reach.z)+.084;
      const load=smooth(f.age,.21,.47)*(1-smooth(f.age/f.duration,.49,.74));
      hand.lerp(reach.applyMatrix4(inv),load);
    }
    for(let i=0;i<3;i++){
      hand.applyMatrix4(root.matrixWorld);
      d.collide({p:hand,r:.084});
      hand.applyMatrix4(inv).sub(shoulder).clampLength(.12,.626).add(shoulder);
    }
  };
  joint.bend=(a,b,pole,length,radius,mesh)=>{
    const mid=a.clone().lerp(b,.5),line=b.clone().sub(a).normalize();
    const r=Math.sqrt(Math.max(0,length*length-.25*a.distanceToSquared(b)));
    const project=v=>v.addScaledVector(line,-v.dot(line)).normalize();
    const world=mid.clone().applyMatrix4(root.matrixWorld);
    const gx=(d.height(world.x+.1,world.z)-d.height(world.x-.1,world.z))*5;
    const gz=(d.height(world.x,world.z+.1)-d.height(world.x,world.z-.1))*5;
    const top=project(new V(-gx,1,-gz).transformDirection(inv));
    if(top.lengthSq()<1e-8)top.copy(project(new V(1,0,0)));
    const across=line.clone().cross(top);
    const angle=v=>Math.atan2(across.dot(v),top.dot(v));
    const point=t=>mid.clone().addScaledVector(top,r*Math.cos(t)).addScaledVector(across,r*Math.sin(t));
    const safe=(angle)=>{
      const h=point(angle).applyMatrix4(root.matrixWorld);
      const v=h.clone();d.collide({p:v,r:radius});
      return h.distanceToSquared(v)<1e-12;
    };
    let t=angle(pole.clone().sub(mid));
    const bottom=point(Math.PI).applyMatrix4(root.matrixWorld);
    const room=bottom.y-d.height(bottom.x,bottom.z)-radius;
    const last=bends.get(mesh);
    if(last?.fall===f){
      const prev=angle(last.world.clone().applyMatrix4(inv).sub(mid));
      // A normalized linear blend through the centre of the circle
      // can flip the entire limb in one tick. Follow the arc instead.
      let delta=t-prev;
      if(Math.abs(delta)>Math.PI&&room>.27&&safe(Math.PI))delta=Math.atan2(Math.sin(delta),Math.cos(delta));
      const change=20*(f.age-last.age);
      t=prev+clamp(delta,-change,change);
      t=Math.atan2(Math.sin(t),Math.cos(t));
    }
    if(!safe(t)){
      // Search both directions. Always taking the upper arc can send
      // an elbow to the opposite side when the lower arc just touches.
      let best=Infinity,chosen=t;
      for(const sign of [-1,1]){
        for(let i=1;i<=24;i++){
          const a=t+sign*i*Math.PI/24;
          if(!safe(a))continue;
          let low=a-sign*Math.PI/24,high=a;
          for(let j=0;j<6;j++){
            const m=(low+high)*.5;
            if(safe(m))high=m;
            else low=m;
          }
          const v=point(high);
          const cost=last?.fall===f?v.applyMatrix4(root.matrixWorld).distanceToSquared(last.world):Math.abs(high-t);
          if(cost<best){chosen=high;best=cost}
          break;
        }
      }
      t=chosen;
    }
    const result=point(t);
    bends.set(mesh,{fall:f,age:f.age,world:result.clone().applyMatrix4(root.matrixWorld)});
    return result;
  };
  return joint;
}
