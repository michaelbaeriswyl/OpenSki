import {MathUtils} from 'three'

const {smoothstep}=MathUtils

// Sample both sides of the bindings along the line of travel. A constant
// slope cancels out, leaving the short rise or hollow under the skier.
// Tuning values are the sample spacing, compensation and travel limit.
export function absorption(s,height,spacing=1.12,gain=.84,limit=.097){
  if((s.sport!=='ski'&&s.sport!=='board'&&s.sport!=='speed')||s.air||s.fall||s.pivot||s.v<2.8)return 0
  const recover=s.touchdown?smoothstep(s.t-s.touchdown.time,.18,.54):1
  const load=smoothstep(s.v,2.8,9)*recover*(1-(s.guard??0))*(1-(s.pole??0))*
    (1-smoothstep(s.jumpLoad??0,0,.7))*(1-(s.landing??0))*(1-.72*(s.brake??0))
  if(load<=0)return 0
  const slip=(s.course??s.heading)-s.heading
  const dx=spacing*Math.sin(slip),dz=-spacing*Math.cos(slip)
  let relief=0
  for(let i=1;i<=3;i++){
    const curvature=height(dx*i,dz*i)+height(-dx*i,-dz*i)
    relief+=curvature*(4-i)
  }
  // Soft limits preserve leg travel for the outside ski and a landing.
  const delta=relief*gain/12
  const tuck=s.tuck??0
  const room=limit*(delta>0 ? .84+.16*tuck : 1-.23*tuck)
  return room*Math.tanh(delta/room)*load
}

// The boots follow the mesh immediately. Let the knees yield and recover
// over the same relief, without making a level run oscillate on its own.
export function glideSpring(){
  let offset=0,velocity=0,lastTime=0
  return (s,dt,relief,packed)=>{
    const reset=s.t<lastTime||s.t-lastTime>.25||s.t===0
    lastTime=s.t
    if(reset||(s.sport!=='ski'&&s.sport!=='board'&&s.sport!=='speed')||s.air||s.fall||s.pivot||s.v<2.8){
      offset=velocity=0
      return 0
    }
    if(dt>0){
      // Exact damped spring step for a constant input over the frame.
      // Decay 7.5/s and damped frequency 10 rad/s give one soft rebound.
      const target=.022*Math.tanh(relief/.022)
      const error=offset-target,decay=Math.exp(-7.5*dt)
      const c=decay*Math.cos(10*dt),b=decay*Math.sin(10*dt)/10
      offset=target+(c+7.5*b)*error+b*velocity
      velocity=(c-7.5*b)*velocity-156.25*b*error
    }
    const room=(.020-.006*packed)*(.8+.2*smoothstep(s.v,6,21))
    return room*Math.tanh(1.45*offset/.018)
  }
}
