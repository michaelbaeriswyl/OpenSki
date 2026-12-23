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

// The signed height of each crease perturbs the lit normal, so the bright
// edge of the fold changes as the rider turns. No extra render pass.
export const relief=`
 if(shellCut>.5){
  vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
  vec3 rx=cross(dy,normal),ry=cross(normal,dx);
  float det=dot(dx,rx);
  vec3 grad=dFdx(foldHeight)*rx+dFdy(foldHeight)*ry;
  float facing=smoothstep(.12,.55,abs(dot(normal,normalize(vViewPosition))));
  normal=normalize(normal-facing*sign(det)*grad/max(abs(det),1.e-9));
 }
`
export const sleeveFolds=`
  if(shellCut>.5){
    float along=tailor.y;
    float arc=along+1.02*tailor.x-.76*tailor.z;
    float resolution=fwidth(arc);
    float detail=1.-smoothstep(.026,.115,resolution);
    float elbow=1.-smoothstep(.09,.64,abs(along-.97));
    float bunch=arc+.046*sin(12.*along+24.*tailor.z)+.045*clothLoad.y*elbow;
    vec4 gap=(bunch-vec4(.59,.92,1.14,1.48)) / vec4(.032,.044,.038,.027);
    vec4 crease=1./(1.+gap*gap);
    vec4 q=gap+1.55;
    vec4 roll=1./(1.+q*q);
    float sleeveFold=dot(roll*.67-crease,vec4(.69,1.,.92,.87));
    float pull=detail*(.68+.46*elbow+.27*clothLoad.y);
    foldHeight=.0023*pull*sleeveFold;
    diffuseColor.rgb*=.79+pull*(.16*sleeveFold+.035*sin(18.*arc+24.*tailor.x));
  }
`
