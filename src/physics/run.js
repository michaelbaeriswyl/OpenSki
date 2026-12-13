import {guideContact} from './guide-contact.js';
import {ragdoll} from './ragdoll.js';
import {advance} from './physics.js';
import {inside,clamp,rad} from '../world/terrain.js';

// The integrator stops at first contact. A run continues after a fall,
// preserving the drop, track, speed record and accumulated descent.
function clear(land,area,x,z,angle,range){
  const dx=Math.sin(angle)*range,dz=-Math.cos(angle)*range;
  return inside(area,x+dx,z+dz)&&!land.sweep(x,z,dx,dz,0,0,true);
}
// Use the same 12 m canopy grid as the swept collider. Resolve the
// incoming velocity into trunk-normal impact and sliding components.
function treeContact(land,area,s){
  const {x,z,course,v}=s;
  const tree=land.trees?.[Math.floor(x/12)+500*Math.floor(z/12)];
  if(!tree)return;
  const dx=x-tree.x,dz=z-tree.z,r=Math.hypot(dx,dz);
  if(r<.779||r>.781)return; // A landing inside a canopy uses safe recovery.
  const tangent=clamp((dx*Math.cos(course)+dz*Math.sin(course))/r,-1,1);
  const side=Math.sign(tangent),normal=Math.sqrt(1-tangent*tangent);
  // A brush slides along the trunk instead of pinning the player. Keep
  // the tangential speed and leave a small outward separation velocity.
  if(!s.air&&Math.abs(tangent)>.84&&v*normal<10){
    const exit=course+side*(Math.acos(Math.abs(tangent))+.085);
    if(clear(land,area,x,z,exit,3)){
      // The trunk redirects travel first. Separate the brief rotation
      // of the equipment from steering so it cannot pull us into the tree.
      s.brushYaw=clamp(s.heading-exit,-.65,.65);
      s.course=exit;s.heading=exit+s.brushYaw;s.slip=s.brushYaw;
      s.v=v*Math.abs(tangent)*.88;
      s.landing=Math.min(.65,.16+v*normal*.052);
      s.skid=s.landing;
      s.end='';
      return;
    }
  }
  const force=clamp(v*normal/16,0,1);
  const away=Math.atan2(dx,-dz);
  // Rebound away from the trunk while retaining some of the tangential
  // motion. All candidate recoil paths are swept before playback.
  return {angle:away-side*Math.atan(1.35*Math.abs(tangent)),
    range:.48+1.44*force,side:Math.abs(tangent)>.015?side:0,
    duration:.91+.74*force,depth:.54+.46*force};
}
function fall(land,area,s){
  const {x,z,heading,course,air}=s;
  // A flying wing that hits a tall obstacle ends the run at impact.
  // The ski recovery below only works within reach of the snow. Its
  // last grounded position could be hundreds of metres up the mountain.
  if(s.sport==='speed'&&air>1.9)return;
  const tree=s.end==='Tree'?treeContact(land,area,s):null;
  if(!s.end)return;
  // Landing inside a wet cell or on top of a roof blocks every escape
  // sweep at fraction zero. Return to the last clear patch of snow.
  let u=x,v=z;
  if(land.sweep(x,z,0,0,0,0,true)){
    if(s.sport==='speed'&&Math.hypot(x-s.safeX,z-s.safeZ)>1.9)return;
    u=s.safeX;v=s.safeZ;
  }
  let angle=tree?.angle??course+Math.PI;
  // In a cluster, a straight rebound can carry the ski tails through
  // the next footing. Deflect toward the open side of the struck post.
  if(s.end==='Lift tower'){
    const poles=(land.lifts??[]).flatMap(l=>l.points);
    const distance=([a,b])=>Math.hypot(a-u,b-v);
    const struck=poles.find(p=>distance(p)<.721);
    if(struck&&poles.some(p=>p!==struck&&distance(p)<4)){
      const away=Math.atan2(u-struck[0],struck[1]-v);
      let best=-Infinity;
      for(let i=-6;i<=6;i++){
        const candidate=course+Math.PI+i*15*rad;
        if(!clear(land,area,u,v,candidate,1.9))continue;
        const dx=Math.sin(candidate),dz=-Math.cos(candidate);
        const room=Math.min(...poles.map(([a,b])=>Math.hypot(a-u-1.9*dx,b-v-1.9*dz)));
        const score=Math.min(2.5,room)+.6*Math.cos(candidate-away);
        if(score>best){angle=candidate;best=score}
      }
    }
  }
  let back=tree?.range??1.9;
  while(back>.02&&!clear(land,area,u,v,angle,back))back*=.5;
  if(back<=.02)back=0;
  u+=Math.sin(angle)*back;v-=Math.cos(angle)*back;
  // Prefer a clear downhill exit that stays near the player's line.
  const {bearing,degrees}=land.slope(u,v);
  let best=-Infinity,exit=course+Math.PI;
  for(let i=-12;i<12;i++){
    const angle=course+i*15*rad;
    let space=0;
    for(const d of (s.end==='Lake'?[1,2.5,5,9,16,24]:[1,2.5,5,9])){
      if(!clear(land,area,u,v,angle,d))break;
      space=d;
    }
    const separation=tree?tree.side*Math.sin(angle-course):0;
    const score=space+2*Math.cos(angle-course)+Math.min(4,degrees*.3)*Math.cos(angle-bearing)+separation;
    if(space&&score>best){best=score;exit=angle}
  }
  const turn=Math.atan2(Math.sin(exit-heading),Math.cos(exit-heading));
  s.fall={kind:s.end,x,z,u,v,air,heading,turn,age:0,speed:s.v,
    guard:s.guard||0,avoid:s.avoid,edge:s.edge,boardLean:s.boardLean,brake:s.brake,tuck:s.tuck,slip:s.slip,compress:s.compress,
    hit:0,drop:0,brace:0,push:0,side:tree?.side||Math.sign(turn)||Math.sign(s.edge)||1,
    duration:tree?.duration??1.65,depth:tree?.depth??1};
  s.pivot=null;s.pivotLean=0;
  s.fromCrest=false;s.jumpUntil=-1;
  s.fall.doll=ragdoll(land,s,s.fall);
  s.end='';s.v=s.vy=s.flat=s.plant=s.skid=s.pole=0;
  s.repole=false;s.thrust=s.stroke=0;
  s.crashes++;
}

function recover(land,s,dt){
  const f=s.fall;
  f.age+=dt;
  s.t+=dt;
  const ease=(a,b)=>{
    const u=clamp((f.age*(1.65/f.duration)-a)/(b-a),0,1);
    return u*u*(3-2*u);
  };
  // Carry momentum through contact, then let friction arrest the slide.
  const recoil=f.kind==='Tree'?1-(1-clamp(f.age/(.43*f.duration),0,1))**2:ease(0,.55);
  // Stagger the collapse, slide and push-off. The legs fold before
  // shoulder contact and extend after the hands have lifted the torso.
  const incoming=1-ease(0,.29);
  f.hit=ease(0,.14)*(1-ease(.14,.43));
  f.drop=f.depth*ease(.045,.46)*(1-ease(.91,1.62));
  f.brace=ease(.1,.39)*(1-ease(1.03,1.47));
  f.push=ease(.65,1.02)*(1-ease(1.02,1.58));
  s.guard=f.guard*incoming;
  s.avoid=f.avoid?{x:f.avoid.x*incoming,z:f.avoid.z*incoming}:null;
  if(f.boardLean!==undefined)s.boardLean=f.boardLean*incoming;
  s.edge=f.edge*incoming;s.tuck=f.tuck*incoming;s.brake=f.brake*incoming;s.slip=f.slip*incoming;
  s.x=f.x+(f.u-f.x)*recoil;s.z=f.z+(f.v-f.z)*recoil;
  s.y=land.height(s.x,s.z);
  // A shallow airborne strike should settle before a long horizontal
  // rebound ends. The previous residual gap kept the bindings floating
  // until the end of recoil, then seated both edges in a single frame.
  s.air=Math.min(f.air*(1-recoil),Math.max(0,f.air-4.905*f.age*f.age));
  s.heading=s.course=f.heading+f.turn*ease(.4,1.46);
  // Ease the downhill shoulder into its new clearance as the rider rises.
  const outgoing=ease(1.25,1.65);
  if(outgoing)treeGuard(land,s,outgoing);
  f.doll.step(dt);
  s.tumble=f.depth*ease(.13,.54)*(1-ease(.68,1.38));
  s.compress=f.compress*incoming+.86*f.hit+.45*f.drop;
  s.landing=ease(0,.15)*(1-ease(.16,.58));
  if(f.age>=f.duration){
    s.fall=null;
    s.v=1.4;
  }
}

export function stepRun(land,area,s,input,dt,integrate=advance){
  if(s.fall){
    s.jumpHeld=!!input.jump;
    return recover(land,s,dt);
  }
  if(!s.air&&!land.sweep(s.x,s.z,0,0,0,0,true)){
    s.safeX=s.x;s.safeZ=s.z;
  }
  if(s.brushYaw){
    s.heading-=s.brushYaw;s.slip-=s.brushYaw;
  }
  // Capture the first grounded acceleration out of rest. The launch
  // pose follows the existing forces, including gravity after brake release.
  const stopped=s.v<.08&&!s.air,previousStroke=s.stroke;
  const {x,z}=s,altitude=s.y+s.air;
  integrate(land,area,s,input,dt);
  if(land.guides)guideContact(land.guides,s,x,z,altitude,dt);
  // Keep the phase continuous as a powered stroke wraps through zero.
  if(s.pushOff&&previousStroke-s.stroke>.5)s.pushOff.cycles++;
  if(input.brake&&s.pushOff)s.pushOff.release??=s.t;
  if(s.air||s.end||s.pivot||s.landing||s.pushOff&&
    (s.t-s.pushOff.t>.8||s.pushOff.release!=null&&s.t-s.pushOff.release>=.16))s.pushOff=null;
  else if(s.sport!=='speed'&&!input.brake&&stopped&&!s.pushOff&&(s.v>=.08||input.tuck&&s.pole<.25)){
    s.pushOff={x:s.x,z:s.z,t:s.t-dt,heading:s.heading,cycles:0};
  }
  if(s.brushYaw){
    s.brushYaw*=Math.exp(-dt*13);
    if(Math.abs(s.brushYaw)<.0001||s.air)s.brushYaw=0;
    s.heading+=s.brushYaw;s.slip+=s.brushYaw;
    if(s.end)s.brushYaw=0;
  }
  treeGuard(land,s,1);
  if(s.end&&s.end!=='Area boundary')fall(land,area,s);
}

function treeGuard(land,s,weight){
  // Gather the leading hand just before trunk contact. Use the actual
  // scatter cell and bearing so a tree behind the rider has no effect.
  const tree=land.trees?.[Math.floor(s.x/12)+500*Math.floor(s.z/12)];
  s.guard=0;s.avoid=null;
  if(tree&&s.air<tree.h){
    const dx=tree.x-s.x,dz=tree.z-s.z;
    const ahead=dx*Math.sin(s.heading)-dz*Math.cos(s.heading);
    const near=clamp((1.84-Math.hypot(dx,dz))/1.06,0,1);
    s.guard=weight*near*near*(3-2*near)*clamp(ahead/.24,0,1);
    if(s.guard){
      // On traverses an upright body leans downhill relative to the boots.
      // Centre the hips over the bindings as the downhill shoulder braces.
      const {gx,gz}=land.slope(s.x,s.z,1.5);
      const c=Math.cos(s.heading),d=Math.sin(s.heading);
      const cross=gx*c+gz*d,down=gx*d-gz*c;
      const gain=s.guard*clamp(Math.hypot(gx,gz)*4,0,1);
      s.avoid={x:gain*clamp(cross,-.55,.55),z:gain*clamp(.18-down,-.4,.74)};
    }
  }
}
