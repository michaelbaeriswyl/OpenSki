import {MathUtils} from 'three';

// Blend in the speed domain so a replay, a paused frame and the planner
// agree. Pole pushes and edge inputs already have their own attack ramps.
export function restWeight(s){
  if(!Number.isFinite(s.v))return 0;
  // Match the exit speed on the final part of a get-up. Keep all of
  // the bracing and ragdoll phase under the collision rig's control.
  const recovery=s.fall?MathUtils.smoothstep(s.fall.age/s.fall.duration,.86,1):1;
  if(!recovery)return 0;
  // A held brake keeps the lower body set. Unload the shoulders
  // through the last metres of the stop, even before key-up.
  const braking=(s.brake||0)*MathUtils.smoothstep(s.v,.12,2.5);
  const drive=Math.max(s.guard||0,1.5*Math.abs(s.edge||0),Math.abs(s.boardLean||0),s.pole||0,
    s.tuck||0,braking,1.4*s.landing||0,s.pivotLean||0,s.pivot?.weight||0);
  return recovery*(1-MathUtils.smoothstep(s.fall?1.4:s.v,.12,2.8))*(1-MathUtils.smoothstep(drive,0,.96))*
    (1-MathUtils.smoothstep(s.air,0,.10));
}
