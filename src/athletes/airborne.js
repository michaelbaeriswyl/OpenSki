import {MathUtils} from 'three';

const smooth=MathUtils.smoothstep;

// The skier can be descending in world space while the snow drops away
// faster. Time the pose against the landing surface, not vertical speed.
function timeToSnow(land,s){
  const vx=s.flat*Math.sin(s.course),vz=-s.flat*Math.cos(s.course);
  const gap=t=>s.y+s.air+t*(s.vy-4.905*t)-land.height(s.x+vx*t,s.z+vz*t);
  // One bounded search per launch. This is only a visual cue, never an
  // input to collision, gravity or the timing of the real touchdown.
  let lo=0,hi=.05;
  while(hi<4&&gap(hi)>0){lo=hi;hi+=hi<1.5?.05:.15}
  for(let i=0;i<6;i++){
    const mid=(lo+hi)/2;
    if(gap(mid)>0)lo=mid;else hi=mid;
  }
  return hi;
}

export function makeAirbornePose(land){
  let start,end,last,crest;
  return s=>{
    if((s.sport!=='ski'&&s.sport!=='board')||!s.air||s.fall||s.end){
      start=undefined;
      return;
    }
    // A late jump off a roller changes the trajectory once in midair.
    const newArc=start===undefined||s.t<last||(s.jumpStart!=null&&start!==s.jumpStart);
    if(newArc||crest!==s.fromCrest){
      if(newArc)start=s.jumpStart??s.t;
      crest=s.fromCrest;
      end=s.t+timeToSnow(land,s);
    }
    last=s.t;
    const age=s.t-start,remaining=end-s.t;
    // Keep small hops quiet and release the pose before the landing rig
    // takes over. The head follows only after the legs finish pushing.
    const weight=smooth(age,.075,.175)*smooth(remaining,.03,.19)*
      smooth(s.air,0,.13)*smooth(end-start,.20,.78);
    if(!weight)return;
    const u=age/(end-start);
    const gather=smooth(u,.07,.57)*(1-smooth(u,.57,.94));
    const reach=smooth(u,.55,.91);
    return {weight,fold:weight*smooth(age,.15,.26),gather,reach,sweep:Math.sin(Math.PI*u)};
  };
}
