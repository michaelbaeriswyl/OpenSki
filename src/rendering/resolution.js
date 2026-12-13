// Protect frame pacing on high-density displays. Start every drop at the
// original quality. Hold a lower ceiling for this run after repeated misses
// so the drawing buffer cannot bounce back and forth while carving.
export function renderBudget(){
  let cap=1.4,elapsed=0,misses=0,frames=0;
  return dt=>{
    if(dt===undefined){cap=1.4;elapsed=misses=frames=0;return cap}
    if(dt<=0||dt>=.1||cap===1)return cap;
    elapsed+=dt;frames++;
    if(dt>.025)misses++;
    if(misses>=3||elapsed>=1){
      // A sustained 45–53 fps can evade the individual 25 ms guard.
      // Ignore isolated hitches and long focus changes.
      if(misses>=3||frames/elapsed<54)cap=1;
      misses=frames=0;elapsed=0;
    }
    return cap;
  };
}
