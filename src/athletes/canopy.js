import {Euler,Vector3,Quaternion,MathUtils} from 'three';
const {abs,sin,cos,sqrt,PI}=Math;

// Coordinates of the canopy's quarter chord, relative to the harness.
// The swept tips hang lower than the crown of the inflated centre cells.
export function arc(u){
  const a=u*1.025;
  return [6.19*sin(a),7.84-5.47*(1-cos(a)),.99*u*u-.69];
}

export const wingPitch=s=>s.pitch+.012*sin(s.t*1.97)*MathUtils.smoothstep(s.inflation??1,.94,1);

// Pivot translation relative to the pilot. Preserve the centre line
// length as the harness swings beneath the rolling canopy.
export function wingOffset(s){
  const a=s.bank+.47*(s.swing-s.bank);
  const pitch=wingPitch(s);
  const rise=6.84*cos(pitch)+.69*sin(pitch);
  return {x:rise*(sin(a)-sin(s.bank)),y:rise*(cos(a)-cos(s.bank))};
}

export const cells=40;
export const speedScale=.72,speedPivotHeight=1.25;
// A short pull as the skis unweight, followed by a slower release.
// Use the liftoff clock for both natural releases and jumps. Keep this
// visual input separate from the brake that controls the flight path.
export function speedBrake(s){
  const brake=s.brake+(1-s.brake)*(s.descend||0);
  if(s.liftoff==null||s.fall)return brake;
  const age=s.t-s.liftoff;
  if(age<=0||age>=.59)return brake;
  const pull=MathUtils.smoothstep(age,0,.18)*(1-MathUtils.smoothstep(age,.21,.59));
  return brake+.85*pull*(1-brake);
}

// Control grips are mounted just outside the helmet. Pull one brake
// independently into a turn, or both together for a flare.
export function speedGrip(out,s,side){
  const pull=Math.max(0,side*s.edge);
  const rise=MathUtils.smoothstep(s.air,.85,2.2);
  const brake=speedBrake(s);
  // A light bank takes up slack. The last half of travel brings the
  // inside grip down to the ribs. Leave room for a two-handed pull.
  const stroke=pull*(.24+.20*pull-.12*brake);
  const high=1.512-.038*s.edge*s.edge-.19*brake-.11*s.tuck-.12*(s.flare||0)*(1-brake);
  const loose=1-MathUtils.smoothstep(s.inflation??1,.06,.75);
  return out.set(side*(.450+.08*loose)+.447*s.edge*(1-loose),
    MathUtils.lerp(high-stroke+.018*sin(2.1*s.t+side),.94,loose),-.32+.16*rise+.24*loose+.115*brake*(1-rise)*(1-loose));
}
// Unloaded risers go over the jacket and hang behind the arms.
export function speedSlack(s){
  return 1-MathUtils.smoothstep(s.inflation??1,.29,.76);
}
// Aim the loaded webbing at the middle of its own suspension fan.
// The brake handle is a separate contact and must not steer this joint.
// In the contact pass approximate the shoulder from the airborne pose.
export function speedRing(out,side,s,pivot,guide,back){
  const slack=speedSlack(s);
  const anchor=guide??new Vector3(.17*side,.54,-.15)
    .applyEuler(guideAngles.set(-.065+.5*s.pitch,.235*s.edge,-.222*s.edge,'YXZ'))
    .add(guideOffset.set(.33*s.edge,.868-.079*s.edge**2-.156*(.09+.15*abs(s.edge)),.093+.104*(.09+.15*abs(s.edge))));
  out.copy(fanCentre[side<0?0:1]).applyMatrix4(pivot.matrix);
  out.sub(anchor).setLength(.43).add(anchor);
  if(slack)out.lerp(back??guideOffset.set(side*.21,1.22,.26),slack);
  return out;
}
const guideAngles=new Euler(),guideOffset=new Vector3();
export function speedPivot(pivot,s){
  flightPivot(pivot,s);
  pivot.scale.setScalar(speedScale);
  pivot.position.multiplyScalar(speedScale);
  pivot.position.y+=speedPivotHeight-speedScale;
}

// A double-surface wing. Closed ribs pull at each seam, while the cloth
// between them balloons away from the camber line. u is signed span,
// t runs from the intake to the trailing edge.
export function section(u,t,side){
  const [x,y,z]=arc(u);
  const chord=2.81*(1-.48*u*u-.33*u**8);
  const billow=abs(sin((u+1)*PI*cells/2));
  const depth=.74*(.297*sqrt(t)-.126*t-.352*t*t+.284*t**3-.103*t**4);
  const thickness=depth+.022*(1-t)**12+.025*billow*sin(PI*t)**.55;
  const camber=.056*sin(PI*t)-.092*(t-.25);
  const h=chord*(camber+side*thickness);
  return new Vector3(x+h*sin(u),y+h*cos(u),z+chord*(t-.25)-.018*billow*(1-t));
}

// The renderer and the lift collision check share the exact local frames,
// brake grips and suspension forks. Walking detaches the lines in wing.js.
export function flightPivot(pivot,s,released=1){
  const offset=wingOffset(s);
  pivot.position.set(offset.x*released,1+offset.y*released,0);
  pivot.rotation.set(wingPitch(s)*released,0,-s.bank*released,'ZXY');
}
// Release the arm pull before the feet touch down.
export const divePull=s=>(s.descend??0)*MathUtils.smoothstep(s.air,1,6);
export function pilotFrame(pilot,s,stand,gait){
  const shift=(1-stand)*(.077*s.edge+.056*s.swing);
  pilot.position.set(shift,gait?MathUtils.lerp(.61,gait.height,stand):.61,0);
  pilot.rotation.set(.073+.035*sin(s.t*1.81)-.13*stand-.21*s.pitch-.17*divePull(s),
    -.12*s.edge,-.35*s.swing-.126*s.edge+.021*sin(s.t*1.52),'YXZ');
  pilot.quaternion.slerp(new Quaternion(),stand);
}
// Share the rendered ankle with cable contacts. The pilot folds the
// shins below the seat in flight and opens them again for touchdown.
export function flightBoot(out,s,side,stand=0,hang=MathUtils.smoothstep(s.air,3.25,6.75)){
  const swing=.036*sin(2.12*s.t+side),sway=sin(1.76*s.t+side*.87);
  return out.set(side*(.149+.029*s.edge),
    -.459+swing*(1-stand)-.072*stand+hang*(-.158-.55*swing),
    -.522-.181*s.tuck+.438*stand+side*.062*s.edge+hang*(.322+.096*s.tuck+.038*sway));
}
export function grip(p,s,side){
  const press=Math.max(0,side*s.edge),swing=.036*sin(2.12*s.t+side);
  const pull=divePull(s);
  return p.set(side*(.403+.055*pull),.677-.286*press-.224*s.brake+.23*swing-.17*pull,-.164);
}
export function ringPoint(side,pilot,slack=0){
  return new Vector3(side*.271,.86-.68*slack,-.155+.34*slack).applyMatrix4(pilot.matrix);
}
const sets=[-1,1].map(side=>{
  const anchors=[];
  for(let k=0;k<12;k++){
    const brake=k>=8,t=brake?.98:k<4?.16:.65;
    const pins=[];
    for(let j=0;j<3;j++){
      const u=side*((k%4)*3+j+.36)/12;
      pins.push({p:section(u,t,-1),u,t});
    }
    anchors.push({pins,brake});
  }
  return anchors;
});
// Every fork branches at a fixed fraction along its middle strand.
const fanCentre=sets.map(anchors=>{
  const centre=new Vector3(),main=anchors.filter(a=>!a.brake);
  for(const a of main)centre.add(a.pins[1].p);
  centre.divideScalar(main.length);
  centre.y-=1;
  return centre;
});
export function drawLines(side,end,hand,pivot,controls,line,shape,slack,ground){
  const anchors=sets[side<0?0:1];
  for(const {pins,brake} of anchors){
    const branch=pins.map(({p,u,t})=>{
      const a=p.clone();
      if(shape)shape(a,u,t);
      a.y-=t**4*(.22*controls.x+.34*Math.max(0,u*controls.y));
      a.y-=1;
      return a.applyMatrix4(pivot.matrix);
    });
    const lower=brake?hand:end;
    const fork=lower.clone().lerp(branch[1],brake?.58:.45);
    if(shape)fork.y=Math.max(ground(fork.x,fork.z)+.05,fork.y-.74*slack);
    line(lower,fork);
    for(const a of branch)line(fork,a);
  }
}
