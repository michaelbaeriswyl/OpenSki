import {MathUtils} from 'three';
import {daylight} from '../rendering/daylight.js';

// Deterministic game conditions. Coordinates are east and south.
// Scale the breeze down close to the ground, so a pilot can still flare
// and land into it. There is no wind displacement after touchdown.
export function alpineAir(hour,date){
  const {direction,high,direct}=daylight(hour,date);
  const sun=direction.normalize();
  return (land,x,z,air,t)=>{
    const fade=MathUtils.smoothstep(air,0,18);
    if(!fade)return {east:0,south:0,up:0};
    const east=fade*(1.65+.28*Math.sin(t*.38+z*.007));
    const south=fade*(-.48+.21*Math.sin(t*.27+x*.012));
    const {gx,gz}=land.slope(x,z,36);
    const ridge=MathUtils.clamp(east*gx+south*gz,-.6,1.1);
    // Broad rising columns over sunny ground. Their axes lean with the
    // wind. The surrounding return flow is weak and widely distributed.
    const lean=Math.min(air,240)*.22;
    const a=Math.cos((x-east*lean)*Math.PI/180);
    const b=Math.cos((z-south*lean)*Math.PI/180);
    const core=Math.exp(2.8*(a+b-2));
    const facing=(sun.y-gx*sun.x-gz*sun.z)/Math.hypot(gx,gz,1);
    const warmth=direct*MathUtils.smoothstep(facing,0,.37)*(.62+.38*high);
    const thermal=land.lake?.(x,z)?0:warmth*(2.65*core-.15);
    const up=fade*(ridge+thermal)*(1-MathUtils.smoothstep(air,350,700));
    return {east,south,up};
  };
}
