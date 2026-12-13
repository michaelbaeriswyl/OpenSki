import {launchShape} from '../athletes/inflate.js';
import {MathUtils,Vector3} from 'three';
import {arc,wingPitch,wingOffset,speedScale,speedPivotHeight} from '../athletes/canopy.js';
export {arc,wingPitch,wingOffset};
import {cableStart,cableTime} from './cables.js';
import {start} from './physics.js';
import {clamp} from '../world/terrain.js';

const {sin,cos,tan,hypot,exp,abs,min,max}=Math;
// Straight-flight sink in m/s matches the field mean in PHYSICS-FIELD.md.
// Keep the established speed-bar and braking endpoints when trimming.
const trim=10,sink=1.30,barSink=2.18,brakeBase=1.22;
const descentSink=6.5,approachSink=3;
// Competition GPS averages for a sustained brake + turn (PHYSICS-FIELD.md).
const circleSpeed=8.7,circleBank=17*Math.PI/180;
const ease=(v,target,k,dt)=>v+(target-v)*(1-exp(-k*dt));

export function startFlight(land,drop){
  const v=hypot(trim,sink);
  return {...start(land,drop),sport:'flight',air:47,v,top:v,flat:trim,vy:-sink,
    bank:0,swing:0,swingRate:0,descend:0,rate:0,pitch:0,divePitch:0};
}

// Eight short slices along the inflated span check trees and roofs.
// The pilot's path is swept separately, including travel beneath the sail.
export function sailContact(land,s){
  if(!land.sweep||s.air>52)return '';
  const scale=s.sport==='speed'?speedScale:1,origin=s.sport==='speed'?speedPivotHeight:1;
  const c=cos(s.heading),b=sin(s.heading),sr=sin(s.bank),cr=cos(s.bank);
  const pitch=wingPitch(s),sp=sin(pitch),cp=cos(pitch);
  const offset=wingOffset(s),layout=launchShape(land,s);
  let last;
  for(let i=-4;i<=4;i++){
    const [x,y,z]=layout?layout.shape(new Vector3(...arc(i*.25)),i*.25,.25).toArray():arc(i*.25);
    const rise=cp*(y-1)-sp*z,back=scale*(sp*(y-1)+cp*z);
    const lateral=scale*(offset.x+cr*x+sr*rise);
    const X=s.x+lateral*c-back*b,Z=s.z+lateral*b+back*c;
    const Y=s.air+s.y+origin+scale*(offset.y+cr*rise-sr*x-(layout?0:.22));
    if(Y<=land.height(X,Z))return 'Wing contact';
    if(last){
      const hit=land.sweep(last.X,last.Z,X-last.X,Z-last.Z,last.Y,Y-last.Y,false);
      if(hit)return hit.kind;
    }
    last={X,Y,Z};
  }
  return '';
}

function travel(land,[west,north,east,south],s,dt,heading,flat,vy,prior){
  const x=s.x,z=s.z,alt=s.y+s.air;
  // The polar and bank use airspeed. Ground motion, swept contact,
  // impact and the HUD use the sum of flight and air velocities.
  let dx=sin(heading)*flat*dt,dz=-cos(heading)*flat*dt,dy=vy*dt;
  if(s.wind){
    const wind=s.wind(land,x+dx*.5,z+dz*.5,s.air,s.t+dt*.5);
    dx+=wind.east*dt;dz+=wind.south*dt;dy+=wind.up*dt;
    s.course=Math.atan2(dx,-dz);
    s.v=hypot(dx,dy,dz)/dt;
    s.climb=dy/dt;
  }
  let fraction=1;
  if(dx)fraction=min(fraction,((dx>0?east:west)-x)/dx);
  if(dz)fraction=min(fraction,((dz>0?south:north)-z)/dz);
  if(fraction<1)s.end='Area boundary';
  const hit=land.sweep?.(x,z,dx,dz,alt,dy,false);
  if(hit&&hit.fraction<=fraction){
    s.end=hit.kind;
    fraction=hit.fraction;
  }
  const gap=t=>alt+dy*t-land.height(x+dx*t,z+dz*t);
  let touchdown=gap(fraction)<=0;
  if(touchdown){
    let lo=0;
    for(let i=0;i<16;i++){
      const mid=(lo+fraction)*.5;
      if(gap(mid)>0)lo=mid;
      else fraction=mid;
    }
  }
  if(prior){
    const contact=cableTime(land,prior,s,dx,dy,dz,dt,fraction);
    if(contact!==undefined){
      fraction=contact;touchdown=false;s.end='Lift cable';
      if(!s.wind)s.course=s.heading;
    }
  }
  s.x=clamp(x+fraction*dx,west,east);
  s.z=clamp(z+fraction*dz,north,south);
  s.y=land.height(s.x,s.z);
  s.air=max(0,alt+dy*fraction-s.y);
  s.travel+=hypot(dx,dz,dy)*fraction;
  s.descent+=max(0,-dy*fraction);
  s.t+=dt*fraction;
  s.top=max(s.top,s.v);
  if(touchdown){
    // Normal impact speed includes the rising ground on an uphill approach.
    const {gx,gz}=land.slope(s.x,s.z,1);
    s.impact=max(0,(gx*dx+gz*dz-dy)/(dt*hypot(1,gx,gz)));
    s.air=0;
    s.touchdownSpeed=s.wind?hypot(dx,dz)/dt:s.flat;
    s.end=land.obstacle?.(s.x,s.z)||(s.impact>3.3||abs(s.bank)>.28||s.touchdownSpeed>13?'Hard landing':'Landed');
    s.v=s.vy=s.flat=0;
  }else if(!s.end)s.end=sailContact(land,s);
}

// Air-relative flight model. The brake and accelerator change the trim speed.
// Banking increases wing loading. Braking temporarily converts the loss
// of forward speed into reduced sink for a soft touchdown.
export function stepFlight(land,area,s,input,dt){
  if(s.end||s.walk||dt<=0)return;
  const prior=cableStart(land,s);
  // Hold to descend. Ramp in and out independently of speed and bank.
  // Give the landing brake priority even if both controls stay down.
  const brake=input.brake,previous=s.descend;
  s.descend=ease(previous,input.descend&&!brake?1:0,8,dt);
  const {edge,bank,flat,vy,tuck,brake:pressure}=s;
  s.edge=ease(s.edge,clamp(input.turn||0,-1,1),8,dt);
  s.brake=ease(s.brake,brake?1:0,7,dt);
  s.tuck=ease(s.tuck,input.tuck&&!brake?1:0,4,dt);
  // Midpoint control loads drive the wing throughout the tick.
  const midBrake=(pressure+s.brake)/2,midTuck=(tuck+s.tuck)/2;
  // Limit roll rate on abrupt left-to-right reversals.
  const steering=(edge+s.edge)*.5;
  const targetBank=ease(s.bank,steering*(.43+(circleBank-.43)*midBrake),5.5,dt);
  s.bank+=clamp(targetBank-s.bank,-dt,dt);
  // A damped second-order response separates the suspension angle from
  // canopy roll. In a sustained turn the harness catches up with the wing.
  const midBank=(bank+s.bank)/2,omega=4.8,damping=.66;
  // Implicit midpoint for the spring, including velocity damping.
  const swingRate=(s.swingRate+.5*dt*omega**2*(midBank-s.swing))/
    (1+dt*damping*omega+(.5*dt*omega)**2);
  s.swing+=dt*swingRate;
  s.swingRate=2*swingRate-s.swingRate;
  // Release the outside brake as the pilot banks. Straight braking
  // still slows to landing speed while a thermal turn keeps flying pace.
  const slow=6.2+(circleSpeed-6.2)*abs(steering);
  const target=trim+(15.9-trim)*midTuck-(trim-slow)*midBrake;
  s.flat=ease(flat,target,brake?1.98:1.02,dt);
  const decel=(flat-s.flat)/dt;
  const midDescend=(previous+s.descend)*.5*(1-midBrake);
  // The hands pull first. Let the wing follow more slowly without
  // delaying the speed bar, flare or the sink response below.
  const trimPitch=s.pitch-s.divePitch;
  s.divePitch=ease(s.divePitch,-.13*midDescend,input.descend&&!brake?2.25:4,dt);
  s.pitch=ease(trimPitch,clamp(decel*.027,-.12,.18),4,dt)+s.divePitch;
  const midSpeed=(flat+s.flat)/2;
  const turn=dt*9.81*tan(midBank)/midSpeed;
  s.rate=9.81*tan(s.bank)/s.flat;
  s.heading+=turn;
  s.course=s.heading;
  const pressureDrag=(trim-slow)/(trim-6.2)*midBrake;
  // Ease only the added descent out over the last few metres. Wind,
  // terrain, bank and speed still determine the actual impact.
  const heldSink=approachSink+(descentSink-approachSink)*MathUtils.smoothstep(s.air,4,18);
  const polar=sink+(heldSink-sink)*midDescend+(barSink-sink)*midTuck**2+(brakeBase-sink)*midBrake
    +.23*pressureDrag**2+3.2*(1/cos(midBank)-1);
  const nextVy=ease(vy,-max(.13,polar-clamp(.31*decel,-.53,1.35)),7,dt);
  // A dive cannot accelerate downwards faster than free fall.
  s.vy=clamp(nextVy,vy-9.81*dt,vy+9.81*dt);
  s.v=hypot(s.flat,s.vy);
  // Sweep the chord along the mean bearing of the arc. Keep the final
  // bearing for the harness, wing contacts and next tick.
  travel(land,area,s,dt,s.heading-turn/2,midSpeed,(vy+s.vy)/2,prior);
}
