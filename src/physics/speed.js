import {clamp} from '../world/terrain.js';
import {start,glide,move,touchdown} from './physics.js';
import {stepRun} from './run.js';
import {sailContact} from './flight.js';
import {cableStart,cableTime} from './cables.js';

const {sin,cos,abs,exp,hypot,min,max}=Math;
const ease=(a,b,k,dt)=>a+(b-a)*(1-exp(-k*dt));
const gravity=9.81;

export function startSpeed(land,drop){
  return {...start(land,drop),sport:'speed',launched:false,inflation:0,still:0,bank:0,swing:0,pitch:0,descend:0,flare:0};
}

// Ease the cloth down before a full stall. A brief slowdown can be
// recovered, and neither the initial wait nor airborne braking ends a run.
function inflate(s,dt){
  const stopped=!s.air&&s.travel>1.5&&s.v<.45;
  s.still=stopped?s.still+dt:0;
  const speed=s.air?s.flat:s.v;
  const target=s.air?.48+.52*clamp((speed-6)/7,0,1):clamp(speed/5.8,0,1);
  // Cloth loses pressure gradually. Decelerating for a turn should
  // leave time to rebuild speed before the canopy settles on the snow.
  s.inflation+=clamp(target-s.inflation,-dt*.20,dt*.55);
}

// A loaded wing can unweight the skis only where the slope falls away
// faster than the glide path. A rollover can release them earlier.
// Preserve the incoming ski tangent instead of spawning above the snow.
function release(land,s,jump,dt){
  if(!jump&&(s.v<6||s.t-(s.touchdown?.time??-1)<.75))return false;
  const dx=sin(s.course),dz=-cos(s.course);
  const grade=d=>(land.height(s.x+d*dx,s.z+d*dz)-s.y)/d;
  const approach=grade(-1.6),ahead=grade(3),flat=s.v/hypot(1,approach);
  const departure=grade(max(.12,flat*dt));
  const lip=ahead<approach-.16&&departure<approach-.055;
  // At high approach speeds keep enough grade for a sustained glide.
  const required=.425+s.tuck*(.006+.054*clamp((flat-14)/6,0,1));
  const lift=flat>10.9&&s.brake<.12&&ahead<-required&&departure<-.395;
  if(!jump&&!lip&&!lift)return false;
  // A jump pushes off the outgoing face if the skis reach a rising facet.
  // Sample under the leading ski and a tenth of a second ahead. Use
  // the steepest of these grades without adding a second jump impulse.
  const tangent=jump?max(approach,departure,grade(.8),grade(max(.8,flat*.1))):approach+(lip?0:.078);
  const forward=s.v/hypot(1,tangent);
  if(!jump&&(tangent-departure)*forward<.12)return false;
  s.flat=forward;
  s.liftoff=s.t;
  s.vy=forward*tangent+(jump?2.55+.58*clamp((flat-6)/5,0,1):0);
  s.landing=s.impact=0;
  return true;
}

// Airspeed, bank and pitch evolve continuously from the ski launch.
// Below flying speed the wing cannot sustain a glide. Low-speed hops
// and the first part of a cliff drop therefore remain ballistic.
function diveInput(s){
  return s.liftoff==null?s.tuck:s.tuck*clamp((s.t-s.liftoff-.35)/.8,0,1);
}

function fly(land,area,s,dt){
  const {flat,vy,course}=s;
  const load=s.inflation*clamp((flat-5.3)/5.7,0,1);
  // Back trades speed for height. As the wing slows it loses pressure,
  // so a prolonged pull settles back into a descent.
  const flare=s.flare*clamp((flat-8)/3,0,1);
  // A continuous push through takeoff eases into the dive. Give the
  // wing time to clear the snow before pointing the nose down.
  const dive=diveInput(s);
  const trim=17+5*dive;
  const target=trim-(trim-10.1)*s.brake-(trim-12)*s.descend*(1-s.brake);
  // Recover airspeed by descending after a flare. Pumping the brakes
  // must not restore dive speed while the pilot is still climbing.
  const recovery=target>flat&&flare>.001?clamp((-vy-1.5)/5,0,1):1;
  const speed=ease(flat,target,(target>flat?.98:.86+1.4*s.descend)*load*recovery,dt);
  const mid=(speed+flat)*.5;
  const turn=gravity*Math.tan(s.bank)*load/max(1,mid);
  const bearing=course+turn*dt*.5;
  const wind=s.wind?.(land,s.x,s.z,s.air,s.t-dt);
  const vx=mid*sin(bearing)+(wind?.east??0),vz=-mid*cos(bearing)+(wind?.south??0);
  // Build the extra dive angle only once clear of terrain so a held
  // boost still carries the pilot over shallow rollers.
  const steepen=.055*clamp((s.air-2)/3,0,1);
  const sink=mid*(.415+(.045+steepen)*dive)+3*s.bank*s.bank+7.5*s.descend;
  const vertical=min(3.4,-sink+flare*(.43*sink+1.92*max(0,mid-12)));
  const acceleration=clamp((vertical+(wind?.up??0)-vy)*(2.2+2*flare),-gravity,gravity*(1+.7*flare));
  const ay=load*acceleration-(1-load)*gravity;
  const y=s.y+s.air;
  const altitude=t=>y+t*(vy+.5*ay*t);
  const gap=t=>altitude(t)-land.height(s.x+t*vx,s.z+t*vz);
  const landing=gap(dt)<=0;
  let t=dt;
  if(landing){
    let lo=0;
    for(let i=0;i<15;i++){
      const mid=(lo+t)*.5;
      if(gap(mid)>0)lo=mid;
      else t=mid;
    }
  }
  s.course+=turn*t;
  s.slip*=exp(-5*t);
  s.heading=s.course+s.slip;
  s.flat=flat+(speed-flat)*t/dt;
  s.vy=vy+ay*t;
  // Keep trim air-relative, but report speed over the ground like Paraglide.
  s.v=hypot(s.flat*sin(s.course)+(wind?.east??0),s.flat*cos(s.course)-(wind?.south??0),s.vy);
  move(land,area,s,vx*t,vz*t,altitude(t),true);
  if(landing&&!s.end)touchdown(land,area,s,dt,t,vx,vz);
}

function advanceSpeed(land,area,s,input,dt){
  inflate(s,dt);
  if(s.end)return;
  const ready=s.inflation>=1;
  // Remember a tap just before inflation completes, but never queue
  // a second jump from a press while flying or during touchdown.
  if(!s.air&&input.jump&&!s.jumpHeld&&s.t-(s.touchdown?.time??-1)>.3)s.jumpUntil=s.t+.18;
  const jump=ready&&!s.air&&s.t<=s.jumpUntil;
  if(jump||s.air)s.jumpUntil=-1;
  s.jumpHeld=!!input.jump;
  if(!s.air)s.jumpStart=jump?s.t:null;
  const {edge,brake}=s;
  s.edge=ease(edge,clamp(input.turn||0,-1,1),6,dt);
  s.brake=ease(brake,input.brake?1:0,6,dt);
  s.tuck=ease(s.tuck,input.tuck&&!input.brake?1:0,4,dt);
  const tension=clamp((s.inflation-.58)/.3,0,1);
  s.bank=clamp(ease(s.bank,s.edge*(s.air?.58:.23)*tension,5,dt),-.58*tension,.58*tension);
  s.swing=clamp(ease(s.swing,s.bank,4,dt),-.58*tension,.58*tension);
  const pull=s.air&&input.brake&&s.flat>8;
  s.flare=ease(s.flare,pull?1:0,8,dt);
  // Space is shared with jump. Let the tips clear the snow before a
  // held jump becomes a descent. Back takes priority, as in Paraglide.
  const clear=s.jumpStart==null||s.t-s.jumpStart>.35;
  const descend=s.air&&clear&&input.descend&&!input.brake;
  s.descend=ease(s.descend,descend?1:0,descend?6:8,dt);
  const forward=s.air?diveInput(s):0;
  s.pitch=clamp(ease(s.pitch,(.08*s.brake-.19*forward*(1-s.descend)+s.flare*.13-.08*s.descend)*tension,4,dt),-.19*tension,.24*tension);
  s.landing=max(0,s.landing-2.5*dt);
  s.t+=dt;
  s.thrust=0;
  if(s.air||(ready&&release(land,s,jump,dt)))fly(land,area,s,dt);
  else{
    // The rider has both hands on the brakes. Skate on gentle runouts.
    s.thrust=input.tuck&&!input.brake?2.1*clamp(1-s.v/6,0,1):0;
    glide(land,area,s,dt,(edge+s.edge)*.5,(brake+s.brake)*.5);
  }
  s.skid=s.air?0:min(1,abs(sin(s.slip))*s.v/5);
  s.compress=min(1,s.landing+.45*abs(s.edge)+.4*s.brake);
}

export function stepSpeed(land,area,s,input,dt){
  if(s.end||dt<=0)return;
  if(!s.launched){
    if(!input.tuck||input.brake)return;
    s.launched=true;
  }
  const prior=!s.fall&&cableStart(land,s);
  stepRun(land,area,s,input,dt,advanceSpeed);
  if(s.fall||s.end)return;
  if(!s.air&&s.still>=4.9&&s.inflation<=.015){
    s.inflation=0;
    s.end='Wing collapsed';
    return;
  }
  if(prior){
    const dx=s.x-prior.x,dz=s.z-prior.z,dy=s.y+s.air-prior.y-prior.air;
    const f=cableTime(land,prior,s,dx,dy,dz,dt,1);
    if(f!==undefined){
      s.x=prior.x+f*dx;s.z=prior.z+f*dz;
      s.y=land.height(s.x,s.z);
      s.air=max(0,prior.y+prior.air+f*dy-s.y);
      s.t=prior.t+dt*f;
      s.travel=prior.travel+f*(s.travel-prior.travel);
      s.descent=prior.descent+f*(s.descent-prior.descent);
      s.end='Lift cable';
    }
  }
  if(!s.end)s.end=sailContact(land,s);
}
