// Only the render pose settles. The terrain, camera and collision
// solver stay in survey coordinates. Preserve the original powder curve.
export function immersion(s,packed,cm,opt){
 if(s.fall||s.air>0||s.sport==='flight'||(s.sport==='speed'&&s.launched===false))return 0
 const w=Math.max(0,Math.min(1,1-2*packed))
 const board=s.sport==='board'
 const pressure=Math.min(1,.39*Math.abs(s.edge||0)+.44*(s.brake||0)+.62*(s.landing||0))
 const float=Math.min(1,Math.max(0,s.v/23))
 const loose=w*w*(3-2*w)
 const powder=cm*.01*w*w*(3-2*w)*(board?.83:1)*(1-.27*float+.16*pressure)
 if(!(board||s.sport==='ski'))return powder
 // A loaded edge cuts into corduroy. Keep the top sheet of a flat
 // 15 mm ski or 18 mm board exposed even under braking.
 const mm=board?(opt?.boardBite??10.5):(opt?.skiBite??9)
 if(!mm)return powder
 const bite=Math.min(board?16:13,mm+(opt?.edgeBite??3)*pressure)
 return powder+(1-loose)*bite*.001
}
