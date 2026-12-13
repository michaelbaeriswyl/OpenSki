import {clamp,inside} from '../world/terrain.js';
import {sampleSweep} from './collision.js';

// Plan a short straight runout. Use the same grounded sweep as the rider,
// including low obstacles the airborne pilot flew over.
function plan(land,[west,north,east,south],s){
  const {x,z}=s,dx=Math.sin(s.heading),dz=-Math.cos(s.heading);
  const pace=clamp((s.touchdownSpeed??10)*.3,2.5,3.25);
  let limit=1.2*pace;
  if(dx)limit=Math.min(limit,((dx>0?east:west)-x)/dx);
  if(dz)limit=Math.min(limit,((dz>0?south:north)-z)/dz);
  limit=Math.max(0,limit);
  const hit=land.sweep?land.sweep(x,z,limit*dx,limit*dz,0,0,true):
    land.obstacle&&sampleSweep(land,x,z,limit*dx,limit*dz);
  if(hit)limit=Math.max(0,limit*hit.fraction-.15);
  // Avoid running off a ledge just past touchdown.
  let y=s.y;
  for(let d=0;d<limit-1e-9;){
    const next=Math.min(limit,d+.2);
    const height=land.height(x+next*dx,z+next*dz);
    if(Math.abs(height-y)>.75*(next-d)){limit=d;break}
    y=height;d=next;
  }
  // Constant deceleration. Short clearances reduce time and initial pace,
  // allowing a smooth stop without snapping the pilot out of a collision.
  const duration=2.4*Math.sqrt(limit/(1.2*pace));
  const speed=duration?2*limit/duration:0;
  return {x,z,dx,dz,limit,duration,age:0,distance:0,speed,outcome:s.end};
}

// Ignore flight inputs through the entire runout. Once the lines have
// slackened the wing stays at anchor, independent of the pilot's heading.
function walkPilot(land,area,s,dt,input){
  const w=s.walk,turn=input.turn||0;
  if(input.jump){s.end=w.outcome;return}
  const direction=Number(!!input.tuck)-Number(!!input.brake);
  if(!w.onFoot&&!direction&&!turn)return;
  w.onFoot=true;
  w.activeTime=Math.min(2,w.activeTime+dt);
  s.course=s.heading+=turn*1.9*dt;
  const desired=direction>0?1.6:direction<0?-.9:0;
  w.speed+=(desired-w.speed)*(1-Math.exp(-dt*(direction?6:10)));
  if(Math.abs(w.speed)<.01)w.speed=0;
  if(w.speed){
    const step=w.speed*dt,dx=Math.sin(s.heading)*step,dz=-Math.cos(s.heading)*step;
    const x=s.x+dx,z=s.z+dz;
    if(inside(area,x,z)&&Math.abs(land.height(x,z)-s.y)<=.75*Math.abs(step)&&
      !(land.sweep?land.sweep(s.x,s.z,dx,dz,0,0,true):
         land.obstacle&&sampleSweep(land,s.x,s.z,dx,dz))){
      s.x=x;s.z=z;s.y=land.height(x,z);
      w.stride+=step;w.travel+=Math.abs(step);
    }else w.speed=0;
  }
  s.v=Math.abs(w.speed);
  w.moving+=(Math.min(1,s.v/.72)-w.moving)*(1-Math.exp(-dt*14));
  if(w.moving<.001)w.moving=0;
}

export function stepLanding(land,area,s,dt,input={}){
  if(dt<=0)return;
  if(!s.walk){
    if(s.end!=='Landed'&&s.end!=='Hard landing')return;
    s.walk=plan(land,area,s);
    s.end='';
    s.v=s.walk.speed;
    return;
  }
  if(s.end)return;
  // Keep the completed airborne clock, distance and descent intact.
  const w=s.walk;
  if(w.anchor)return walkPilot(land,area,s,dt,input);
  w.age=Math.min(4,w.age+dt);
  if(w.age>4-1e-9)w.age=4;
  const remaining=w.duration?Math.max(0,1-w.age/w.duration):0;
  w.distance=w.limit*(1-remaining**2);
  s.v=w.speed=w.duration?2*w.limit*remaining/w.duration:0;
  s.x=w.x+w.dx*w.distance;
  s.z=w.z+w.dz*w.distance;
  s.y=land.height(s.x,s.z);
  if(w.age===4){
    w.anchor={x:s.x,y:s.y,z:s.z,heading:s.heading};
    Object.assign(w,{onFoot:false,activeTime:0,stride:0,travel:0,moving:0});
  }
}
