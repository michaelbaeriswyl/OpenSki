// In the skier frame, find the lateral clearance from the line to each
// padded joint. A parabola bounds the circular cross section and eases
// out as a point passes in front of or behind the shaft.
export {elbowClearance} from "./sleeve.mjs"
export function clearPole(side,hand,axis,sh,el,body,hip,knee,ankle,plant,length){
 const pin=plant?.poleSide===side?plant.weight:0
 const elbowStart=el.clone(),start=hand.clone(),dir=axis.clone()
 const tip=start.clone().addScaledVector(dir,length)
 const center=start.clone()
 let angle=0,shift=0,run,dx
 function avoid(a,b,t,r){
  const y=a.y+(b.y-a.y)*t-hand.y,z=a.z+(b.z-a.z)*t-hand.z
  const u=(y*axis.y+z*axis.z)/run
  const perp=(y*axis.z-z*axis.y)/run
  const end=Math.min(0,u+.09)**2+Math.max(0,u-length*run)**2
  const pad=r-.5*(perp*perp+end)/r
  const gap=side*(a.x+(b.x-a.x)*t-hand.x)+pad/run-dx*u
  if(gap<=0)return
  const lever=Math.max(0,u)
  const turn=Math.min(.74,gap*lever/(.084+lever*lever))*(1-pin)
  angle=Math.max(angle,turn)
  shift=Math.max(shift,gap-turn*lever)
 }
 function measure(){
  run=Math.max(.25,Math.hypot(axis.y,axis.z))
  dx=side*axis.x/run
  angle=shift=0
  for(let i=0;i<=5;i++){
   avoid(hip,knee,i/5,.18-.015*i/5)
   avoid(knee,ankle,i/5,.165-.010*i/5)
  }
  center.set(0,.405,0).applyQuaternion(body.quaternion).add(body.position)
  for(let j=0;j<=4;j++)avoid(body.position,center,j/4,.253)
 }
 for(let pass=0;pass<7;pass++){
  measure()
  if(shift+angle<.0005)break
  hand.x+=side*shift
  hand.sub(sh).clampLength(0,.625).add(sh)
  axis.x+=side*run*angle
  axis.normalize()
  if(pin)axis.lerp(center.subVectors(tip,hand).normalize(),pin).normalize()
  if(pin===1)hand.copy(tip).addScaledVector(axis,-length)
 }
 if(hand.equals(start)&&axis.equals(dir))return
 const arm=center.subVectors(hand,sh)
 const l=arm.length()
 arm.normalize()
 const pole=axis.clone().addScaledVector(arm,-axis.dot(arm))
 const bend=el.clone().sub(sh)
 bend.addScaledVector(arm,-bend.dot(arm))
 const change=hand.distanceTo(start)
 bend.addScaledVector(pole,-Math.min(.10,change*.7)).normalize()
 el.lerpVectors(sh,hand,.5).addScaledVector(bend,Math.sqrt(Math.max(0,.315**2-.25*l*l)))
 el.lerp(elbowStart,Math.max(0,1-change/.075))
}
