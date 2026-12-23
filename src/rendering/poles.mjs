import {twin} from '../athletes/ski-profile.js'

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
 refitArm(hand,axis,sh,el,start,elbowStart,center)
}

function refitArm(hand,axis,sh,el,start,elbowStart,center){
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

// Keep the pole arc from the arm solver unless an actual ski is nearby.
// Each station covers the deck width, its thickness and the short span
// to the next station, including both curved ends under flex.
export function clearSkis(side,hand,axis,sh,el,supports,length,center,normal){
 let depth,lever,start,moved=false
 function check(t,r){
  const x=t*axis.x-center.x,y=t*axis.y-center.y,z=t*axis.z-center.z
  const d2=x*x+y*y+z*z
  if(r<=depth||d2>=(r-depth)**2)return
  const d=Math.sqrt(d2)
  depth=r-d
  lever=t
  normal.set(x,y,z)
  if(d<.001)normal.set(side,0,0)
  else normal.multiplyScalar(1/d)
 }
 function avoidSki({foot,bend}){
  const q=foot.quaternion
  const across=2*(q.x*q.z+q.y*q.w),rise=2*(q.x*q.y-q.z*q.w)
  const edge=side*(foot.position.x-hand.x)+Math.max(.887*side*across,-1.07*side*across)+Math.max(0,.25*side*rise)
  if(Math.min(side*axis.x*length,-.106*side*axis.x)>edge+.13)return
  for(let i=0;i<twin.stations.length;i++){
   const {w,y,z,weight}=twin.stations[i]
   center.set(0,y+weight*bend+.0075,z).applyQuaternion(q).add(foot.position).sub(hand)
   // The shaft and tip form one continuous segment. Treat the basket
   // as a bounding sphere so its rim clears at every angle.
   const t=Math.max(-.106,Math.min(length,center.dot(axis)))
   check(t,w+(t<.1?.027:.017))
   check(1.111,w+.059)
  }
 }
 for(let pass=0;pass<8;pass++){
  depth=0
  for(let i=0;i<supports.length;i++)avoidSki(supports[i])
  if(depth<.0005)break
  moved=true
  if(lever<.35){
   // Only a ski raised into the grip can require a new wrist position.
   start??=hand.clone()
   hand.addScaledVector(normal,depth)
   hand.sub(sh).clampLength(0,.625).add(sh)
  }else{
   // Deflect outward rather than crossing the other ski or pushing
   // a planted tip further into the snow.
   if(normal.x*side<.1||normal.y<0)normal.set(side,0,0)
   axis.addScaledVector(normal,depth/lever).normalize()
  }
 }
 if(start)refitArm(hand,axis,sh,el,start,el.clone(),center)
 return moved
}
