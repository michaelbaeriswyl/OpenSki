// The shoulder follows the skeleton. The hem follows the pelvis with a
// short delay on direction changes. Use game time, including paused frames.
import {Vector4} from 'three'
export function tension(board){
 const load=new Vector4()
 let last,turn=0,flex=0,press=0
 return {load,step(s,angle,pack){
   const time=s.t??0,dt=time-last
   const target=Math.max(-1,Math.min(1,(s.edge||0)-(board?.54*(s.brake||0):0)))
   const bend=Math.min(1,Math.max(0,(angle-.30)*.56+.47*(s.tuck||0)+.32*(s.landing||0)))
   const impact=Math.min(1,(s.landing||0)+.64*(s.jumpLoad||0))
   if(!(dt>=0&&dt<.22)||s.fall){turn=target;flex=bend;press=impact}
   else if(dt>0){
     turn+=(target-turn)*(1-Math.exp(-10*dt))
     flex+=(bend-flex)*(1-Math.exp(-13*dt))
     press+=(impact-press)*(1-Math.exp(-dt*(impact>press?25:9)))
   }
   last=time
   load.set(turn,flex,(target-turn)*(pack?.46:1),press)
   return load
 }}
}
