// v2 has two rigid sleeve pieces. Rotate the elbow about the line from
// shoulder to glove. The wrist, pole and both sleeve lengths stay fixed.
export function elbowClearance(side,sh,el,hand,axis){
 const back=el.clone().sub(hand)
 if(back.dot(axis)<.44*back.length())return
 const chord=hand.clone().sub(sh).normalize()
 const center=sh.clone().addScaledVector(chord,el.clone().sub(sh).dot(chord))
 const offset=el.clone().sub(center)
 const elbow=el.clone(),sample=el.clone()
 function margin(angle){
  elbow.copy(offset).applyAxisAngle(chord,angle).add(center)
  let free=1
  for(let i=0;i<10;i++){
   if(i<4)sample.lerpVectors(hand,elbow,.32+i*.2)
   else sample.lerpVectors(elbow,sh,(i-4)*.2)
   sample.sub(hand)
   const t=Math.max(.1,sample.dot(axis))
   free=Math.min(free,sample.addScaledVector(axis,-t).length()-(i<4?.085:.117))
  }
  return free
 }
 let best=margin(0),turn=0
 if(best>0)return
 for(let i=1;i<=16&&best<.003;i++)for(const k of [side,-side]){
   const a=i*k*.072,m=margin(a)
   if(m>best){turn=a;best=m}
 }
 if(turn)el.copy(offset).applyAxisAngle(chord,turn).add(center)
}
