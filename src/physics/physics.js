import {clamp} from '../world/terrain.js';
import {sampleSweep} from './collision.js';
const {sin,cos,abs,hypot,max,min,atan2,exp}=Math;
const gravity=9.81,jumpWindow=.1;
const wrap=a=>atan2(sin(a),cos(a));

// The momentum vector is stored in polar form. course describes horizontal
// travel, heading the skis, and v is 3D speed. All bearings run clockwise
// from grid north. y is always the snow surface and y + air is the skier.
export function start(land,{x,z,heading}){
  return {x,z,safeX:x,safeZ:z,heading,course:heading,slip:0,skid:0,y:land.height(x,z),t:0,v:0,top:0,travel:0,descent:0,
    jumpHeld:false,jumpUntil:-1,edge:0,plant:0,pole:0,repole:false,previousSpeed:0,restart:false,stroke:0,thrust:0,fall:null,crashes:0,tumble:0,compress:0,tuck:0,air:0,vy:0,flat:0,impact:0,landing:0,brake:0,end:''};
}

export function move(land,area,s,dx,dz,altitude,flying){
  const {x,z}=s,from=s.y+s.air;
  const [west,north,east,south]=area;
  let fraction=1;
  if(dx)fraction=min(fraction,((dx>0?east:west)-x)/dx);
  if(dz)fraction=min(fraction,((dz>0?south:north)-z)/dz);
  const hit=land.sweep?land.sweep(x,z,dx,dz,from,altitude-from,!flying):sampleSweep(land,x,z,dx,dz);
  if(hit&&hit.fraction<=fraction){
    s.end=hit.kind;
    fraction=max(0,hit.fraction-1e-6);
  }else if(fraction<1)s.end='Area boundary';
  s.x=x+dx*fraction;
  s.z=z+dz*fraction;
  s.y=land.height(s.x,s.z);
  s.air=flying?max(0,from+fraction*(altitude-from)-s.y):0;
  const dy=s.y+s.air-from;
  s.travel+=hypot(dx*fraction,dz*fraction,dy);
  s.descent+=max(0,-dy);
  s.top=max(s.top,s.v);
}

// At walking pace push from the outside pole. Keep its tip fixed in
// mountain coordinates during the load, even as the skis move past it.
function plantTurn(land,s,turn,jump,dt){
  if(s.sport==='board'||s.air||jump){s.pivot=null;return}
  const side=Math.sign(turn);
  let p=s.pivot;
  const low=clamp((3.6-s.v)/1.4,0,1);
  const rest=p&&p.age>=p.duration-1e-8?max(0,p.age-p.duration):0;
  if(p&&p.age>=p.duration-1e-8)p=null;
  if(!p&&side&&low>0){
    const c=cos(s.heading),d=sin(s.heading);
    const poleSide=-side;
    const ahead=.28+.205*s.v,reach=poleSide*.77;
    const x=s.x+c*reach+d*ahead,z=s.z+d*reach-c*ahead;
    p={x,y:land.height(x,z)-.018,z,side,poleSide,age:rest,duration:.77-.055*s.v};
  }
  if(!p){s.pivot=null;return}
  const age=p.age+dt,phase=age/p.duration;
  const smooth=u=>{u=clamp(u,0,1);return u*u*(3-2*u)};
  // Recover smoothly on release or reversal. Let a brief tap complete
  // a light touch before withdrawing the pole.
  const release=p.release??(side!==p.side||!low?Math.max(.22,phase):undefined);
  const weight=smooth(phase/.21)*(1-smooth((phase-.61)/.36))*
    (1-smooth((phase-(release??1))/.22))*smooth(low);
  const load=weight*smooth((phase-.12)/.14)*(1-smooth((phase-.54)/.17));
  s.pivot=phase>=(release??1)+.22?null:{...p,age,release,weight,load,lastLoad:p.load??0};
}

export function glide(land,area,s,dt,steering=s.edge,pressure=s.brake,driveHeld=false){
  const {gx,gz,bearing}=land.slope(s.x,s.z,2.5);
  const speed=s.v,edge=abs(steering),board=s.sport==='board';
  const normal=1/hypot(1,gx,gz);
  const fall=clamp(wrap(bearing-s.course),-1,1)*min(1,hypot(gx,gz)*5);
  // Allow a full uphill push. If the rider stalls again after the power
  // phase on a steep grade, let the usual downhill recovery finish.
  const uphill=gx*sin(s.course)-gz*cos(s.course);
  const stalledPush=uphill>.35&&s.stroke>.63;
  // Skiers can pivot with their poles. Help them turn downhill only
  // while pushing. Other riders have no stationary pole turn.
  const canAssist=driveHeld||board||s.sport==='speed';
  if(!canAssist||speed>=1||s.brake>.05)s.restart=false;
  else if(speed<.03&&uphill>=-.038&&hypot(gx,gz)>.08&&(s.pole<=.05||stalledPush))s.restart=true;
  const assist=s.restart&&!s.pivot?fall*1.65:0;
  const push=s.thrust;
  // Loose snow costs more energy to displace as speed increases. The
  // groomed fraction feathers continuously at each mapped piste edge.
  const packed=land.packed?.(s.x,s.z)??0;
  const friction=board?.42+12.9*pressure:.36+12*pressure;
  const drag=board?.0101-.0034*s.tuck+.0046*edge**2-.0015*packed:
    .009-.0038*s.tuck+.004*edge**2-.00135*packed;
  const slip=wrap(s.heading-s.course);
  const sliding=min(1,speed/1.5);
  const grip=gravity*normal*(board?.79+.91*edge:.86+1.02*edge)*(1-.48*pressure);
  // Predict the speed at mid-step to estimate lateral demand.
  const drive=push-friction+.14*packed;
  const mid=max(0,speed+.5*dt*(drive-gravity*uphill/hypot(1,uphill)-drag*speed*speed));
  // The shorter board pivots faster at walking pace. Its single engaged
  // edge washes out sooner than a pair of skis at speed.
  const turn=(board?1.87-.036*min(mid,28):1.68-.029*min(mid,28))*steering*min(1,mid/(board?3:4));
  // Apply torque without adding forward speed. The ordinary edge takes
  // over as speed builds. Avoid a second impulse during the recovery.
  const pivot=s.pivot;
  const torque=pivot?pivot.side*(pivot.load+pivot.lastLoad)*.84*max(0,1-mid/3.6):0;
  const desired=assist+turn+torque;
  const lead=s.heading+dt*desired;
  const sideways=-gravity*(gx*cos(s.course)+gz*sin(s.course))*normal;
  // The edges can only supply a finite lateral force. Excess demand turns
  // into drift, with a limit on ski yaw relative to the direction of travel.
  const requested=(desired+7*slip)*mid-sideways;
  const lateral=sideways+clamp(requested,-grip,grip);
  const rate=mid<.5?desired:clamp(lateral/mid,-2.4,2.4);
  s.course+=dt*rate;
  // Coming to rest removes lateral velocity. Ease the skis back in line
  // and fade kinetic losses so a released brake can roll downhill again.
  s.heading=s.course+clamp(wrap(lead-s.course),-.65,.65)*exp(-dt*(8*(1-sliding)+3*(1-edge)));
  s.slip=s.heading-s.course;
  const bearingMid=s.course-.5*dt*rate;
  const dx=sin(bearingMid),dz=-cos(bearingMid);
  const grade=dx*gx+dz*gz,stretch=hypot(1,grade);
  const skid=abs(sin(s.slip))*grip*sliding;
  // Cutting a groove also costs energy before the skis start to slide.
  // Scale the extra resistance by the turning acceleration the edge can
  // supply. The giant slalom fit covers skis only.
  // Keep the cutting loss through full steering while the skis grip.
  // At hard edges, hand it over to skid drag as turning acceleration
  // exceeds grip by up to 10%. Cap the fitted demand at one g.
  const demand=abs(turn)*mid;
  const overload=clamp(10*(demand/grip-1),0,1);
  const carve=1-overload*clamp(4*edge-3,0,1);
  const cut=board?0:.1*min(gravity,grip,demand)*sliding*carve;
  // Integrate quadratic drag with the product of incoming and outgoing
  // speeds. This preserves terminal speed without biasing a whole tick
  // towards the lower drag at the start of an accelerating run.
  // Keep momentum when crossing into powder above its cruising limit.
  // Braking and uphill forces can slow the rider faster than this blend.
  const ceiling=(board?29:31)+6*packed;
  const limit=speed<=ceiling?ceiling:speed-min(3*dt,(speed-ceiling)*(1-exp(-2*dt)));
  s.v=clamp((speed+dt*(drive-gravity*grade/stretch-skid-cut))/(1+dt*drag*speed),0,limit);
  // The smoothed normal drives forces, but match distance to the real
  // terrain chord even where two triangles straddle a sharp ridge.
  const length=(speed+s.v)*.5*dt;
  let step=length/stretch,lo=0,hi=length;
  for(let i=0;i<12;i++){
    const dy=land.height(s.x+step*dx,s.z+step*dz)-s.y;
    const actual=hypot(step,dy);
    if(abs(actual-length)<1e-6)break;
    if(actual>length)hi=step;
    else lo=step;
    const estimate=step*length/actual;
    step=estimate>lo&&estimate<hi&&i<2?estimate:(lo+hi)/2;
  }
  move(land,area,s,step*dx,step*dz,land.height(s.x+step*dx,s.z+step*dz),false);
}

// Follow a ski-length tangent into a convex roll. Contact can only
// release if gravity cannot keep the rider against the falling surface.
// Check sustained separation over the next few metres so the seams of
// the elevation grid and small snow ripples stay under the suspension.
function crest(land,s,dt){
  if(s.v<12||s.landing>0||s.travel<1.8)return false;
  const dx=sin(s.course),dz=-cos(s.course);
  const height=d=>land.height(s.x+d*dx,s.z+d*dz)-s.y;
  const incoming=-height(-1.8)/1.8;
  const outgoing=height(1.8)/1.8;
  if(incoming-outgoing<.09||incoming<-.85||outgoing<-.95)return false;
  // Use the flexed trajectory to decide when a roll is big enough.
  // At speed carry more of the approach direction through the lip,
  // conserving speed and backing off if the landing falls out of reach.
  const flex=.72*incoming+.28*outgoing;
  const flat=s.v/hypot(1,flex);
  const clearance=d=>flex*d-.5*gravity*(d/flat)**2-height(d);
  if(clearance(2.5)<.14||clearance(1.1)<.045||clearance(dt*flat)<=.0001)return false;
  const carry=.75*clamp((s.v-12)/5,0,1)*clamp((outgoing+.85)/.27,0,1);
  for(const weight of [carry,carry*.5,0]){
    const grade=flex+weight*(incoming-flex);
    const speed=s.v/hypot(1,grade);
    const gap=t=>t*(grade*speed-.5*gravity*t)-height(t*speed);
    const rise=gap(.24);
    if(rise>.75||gap(.4)>1||gap(.72)>0)continue;
    if(weight>0&&Math.max(gap(.32),gap(.48),gap(.56),gap(.64))>.88)continue;
    // At speed, bend into the lip. Reduce the initial rate of separation
    // without adding energy or steering the skis back through the snow.
    const absorb=.13+.98*clamp((speed-17)/9,0,1);
    const lower=height(speed*dt)/(speed*dt)+.23/speed;
    const takeoff=grade-clamp(absorb*rise/speed,0,max(0,grade-lower));
    s.flat=s.v/hypot(1,takeoff);
    s.vy=takeoff*s.flat;
    // Store the actual mean separation rate for a late press.
    s.fromCrest=true;
    s.crestUntil=s.t+jumpWindow;
    s.crestLift=max(0,s.vy-.12*gravity-height(.24*s.flat)/.24);
    s.impact=0;
    return true;
  }
  return false;
}

function launch(land,s,dt){
  // At level takeoff a modest leg extension clears about 30 cm.
  const push=s.sport==='board'?2.4:2.55;
  if(s.fromCrest){
    // Combine squared speeds so the legs contribute the same nominal
    // energy relative to the snow, even when the lip supplies lift.
    // Preserve horizontal momentum and gravity accrued since release.
    s.vy+=hypot(.98*push,s.crestLift)-s.crestLift;
  }else{
    const {gx,gz}=land.slope(s.x,s.z,2.5);
    const dx=sin(s.course),dz=-cos(s.course),grade=dx*gx+dz*gz;
    const projected=s.v/hypot(1,grade),speed=max(1,projected);
    const chord=d=>(land.height(s.x+d*dx,s.z+d*dz)-s.y)/d;
    // A rider on a slope spends some of the extension absorbing the
    // grade. Follow a rolling surface, but keep a clear first step and
    // roughly 17 cm of clearance at 0.2 s. Choose the tangent before
    // resolving speed so a short uphill facet cannot inject momentum.
    const impulse=push*max(.87,1/Math.sqrt(1+16*grade*grade));
    const deadline=s.jumpUntil<s.t+dt-1e-9;
    // A hollow that rises back to the approach plane before landing
    // should not pitch the skis down into the gap.
    const bed=chord(max(1.4,.33*projected));
    const returning=bed<grade-.08&&chord(max(2,.44*projected))>=grade;
    const tangent=max(
      chord(max(.02,projected*dt))-(impulse-.38)/speed,
      // At the last eligible tick clear the immediate rise as well.
      deadline?chord(max(.15,.09*projected))-(impulse-1.6)/speed:-Infinity,
      chord(max(.6,.2*projected))-(impulse-1.82)/speed,
      returning?grade:clamp(bed,grade-.08,grade)
    );
    const flat=s.v/hypot(1,tangent),vy=flat*tangent+impulse;
    // On a sharp transition finish loading at the lip instead of
    // jumping into a rise or off the slope well before the break.
    // Respect the original press deadline and queued landing taps.
    if(!s.landing&&!deadline&&flat>7){
      const gap=t=>t*(vy-.5*gravity*t-flat*chord(t*flat));
      if(gap(.44)>.7||gap(.12)<.085||gap(.05)<.036)return false;
    }
    s.flat=flat;s.vy=vy;
  }
  s.fromCrest=false;
  s.landing=s.impact=0;
  return true;
}

function fly(land,area,s,dt){
  const y=s.y+s.air,vx=s.flat*sin(s.course),vz=-s.flat*cos(s.course);
  const altitude=t=>y+t*(s.vy-.5*gravity*t);
  const gap=t=>altitude(t)-land.height(s.x+vx*t,s.z+vz*t);
  let t=dt;
  const landing=gap(t)<=0;
  if(landing){
    // Resolve touchdown within the tick and use the remaining time on snow.
    let lo=0;
    for(let i=0;i<15;i++){
      const m=(lo+t)/2;
      if(gap(m)>0)lo=m;
      else t=m;
    }
  }
  const endY=altitude(t);
  s.vy-=gravity*t;
  s.v=hypot(s.flat,s.vy);
  move(land,area,s,vx*t,vz*t,endY,true);
  if(!landing||s.end)return;
  touchdown(land,area,s,dt,t,vx,vz);
}

export function touchdown(land,area,s,dt,t,vx,vz){
  // Project incoming momentum onto the landing plane. The normal impulse
  // drives leg compression while the tangent component survives contact.
  const {gx,gz}=land.slope(s.x,s.z,1);
  const n=hypot(1,gx,gz);
  const inward=max(0,(vx*gx+vz*gz-s.vy)/n);
  const x=vx-gx*inward/n,z=vz-gz*inward/n;
  s.v=hypot(x,z,s.vy+inward/n);
  // The running edges take out the sideways impulse of a small
  // straight roller. A commanded jump still lands on the full normal.
  if(hypot(x,z)>.01&&!(s.fromCrest&&abs(s.edge)<.02)){
    s.course+=wrap(atan2(x,-z)-s.course);
  }
  s.fromCrest=false;
  s.slip=clamp(wrap(s.heading-s.course),-.65,.65);
  s.heading=s.course+s.slip;
  s.impact=inward;
  // The render rig needs the contact time as well as the load. A tree
  // brush can change landing pressure without any actual touchdown.
  s.touchdown={time:s.t-dt+t,impact:inward};
  s.air=s.vy=s.flat=0;
  s.landing=clamp(inward/4.25,.1,1);
  if(t<dt)glide(land,area,s,dt-t);
}

export function advance(land,area,s,input,dt){
  if(s.end||dt<=0)return;
  const {turn,brake,tuck}=input;
  // Use simulation time for both sides of contact. A fresh press can
  // finish an automatic release or wait up to 100 ms for touchdown.
  const pressed=input.jump&&!s.jumpHeld;
  s.jumpHeld=!!input.jump;
  if(pressed)s.jumpUntil=s.t+jumpWindow;
  const requested=s.air?pressed&&s.fromCrest&&s.t<=s.crestUntil+1e-9:s.t<=s.jumpUntil+1e-9;
  const edge=s.edge;
  s.edge+=(turn-s.edge)*(1-exp(-6*dt));
  if(s.sport==='board'){
    // Weight transfer trails the steering pressure. Integrate from
    // mid-tick pressure so input timing is independent of render rate.
    const speed=clamp(s.v/7,0,1);
    const load=.15+.85*speed*speed*(3-2*speed);
    const target=.5*(edge+s.edge)*load;
    const previous=s.boardLean??edge;
    s.boardLean=previous+(target-previous)*(1-exp(-10*dt));
  }
  // A double pole stroke drives low-speed starts. Weight moves forward
  // before the baskets engage and eases off as the skier enters a tuck.
  const drive=tuck&&!brake&&!requested&&!s.air;
  // A skier losing speed after a glide needs a distinct stroke, even
  // when forward has been held continuously. Finish the arm recovery
  // before deciding whether to plant again, keeping thrust speed-limited.
  const losingSpeed=s.v<s.previousSpeed;
  s.previousSpeed=s.v;
  if(!drive||s.sport==='board')s.repole=false;
  else if(!s.repole&&s.v<7.6&&(s.top>=7.6||losingSpeed||s.v>0&&s.tuck<.01&&s.pole<.01)){
    s.repole=true;s.stroke=0;
  }
  const power=drive?(s.repole?1:clamp((7-s.v)/3,0,1)):0;
  const previous=s.stroke;
  if(power>0)s.stroke=(s.stroke+dt*(1.18+.065*s.v))%1;
  else if(s.pole<.01)s.stroke=0;
  s.pole+=(power-s.pole)*(1-exp(-16*dt));
  const pressure=sin(Math.PI*clamp((s.stroke-.10)/.53,0,1));
  // On a board the same low-speed input loads a fore/aft pumping cycle.
  const strength=s.sport==='board'?8.4:s.repole?8.4*clamp((8.8-s.v)/1.2,0,1):10;
  s.thrust=drive?strength*s.pole*pressure:0;
  if(s.repole&&(s.v>9||s.stroke<previous&&s.v>=7.6))s.repole=false;
  s.tuck+=((drive?1-power:0)-s.tuck)*(1-exp(-4*dt));
  // Integrate the pressure ramp over the tick. Using only its endpoint
  // delivers the full braking impulse too early, particularly on taps.
  const change=Number(brake)-s.brake;
  const response=-Math.expm1(-6*dt);
  const averageBrake=Number(brake)-change*response/(6*dt);
  s.brake+=change*response;
  // Let the gaze and planting hand anticipate the slower edge change,
  // without snapping directly between the two extremes on key reversal.
  const lead=edge+s.plant;
  s.plant=lead+(turn-lead)*(1-exp(-16*dt))-s.edge;
  s.landing=max(0,s.landing-dt*2.5);
  plantTurn(land,s,turn,requested,dt);
  if(s.pivot||s.pivotLean){
    const target=s.pivot?1:0;
    s.pivotLean=target+((s.pivotLean||0)-target)*exp(-17*dt);
    if(s.pivotLean<1e-5)s.pivotLean=0;
  }
  const released=!s.air&&crest(land,s,dt);
  const jump=requested&&launch(land,s,dt);
  if(jump)s.jumpUntil=-1;
  // Only a jump from snow has a load phase. Never pull an airborne
  // rider back toward a lip when a late press adds lift.
  if(!s.air)s.jumpStart=jump&&!released?s.t:null;
  s.t+=dt;
  if(s.air||jump||released){
    s.pivot=null;
    fly(land,area,s,dt);
  }else glide(land,area,s,dt,(edge+s.edge)/2,averageBrake,drive);
  // Normalize lateral sliding speed for camera-adjacent effects and sound.
  s.skid=s.air?0:min(1,abs(sin(s.slip))*s.v/5);
  s.compress=min(1,s.landing+.45*abs(s.edge)+.4*s.brake);
}
