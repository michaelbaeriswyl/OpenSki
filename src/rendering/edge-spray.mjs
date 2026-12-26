// Both bottom edges of both posed skis, from the rocker to the tail.
// Store world coordinates at release. A turning ski cannot drag old snow.
const steps=17, stride=10, length=steps*4*stride
const clamp=x=>Math.max(0,Math.min(1,x))
export function skiWake(height,contact){
 const pool=[]
 let cursor=0
 return s=>{
   if(s.bases?.length!==2||s.sport==='board'||s.fall)return null
   const points=pool[cursor]??=new Float32Array(length)
   cursor=(cursor+1)%252
   const course=s.course??-s.yaw
   const vx=Math.sin(course),vz=-Math.cos(course)
   const speed=clamp((s.v-.35)/11),edge=s.edge||0
   const impact=clamp(s.landing||0)
   const brake=clamp(s.brake||0)
   let sum=0
   if(s.air||speed<=0){points[length-1]=0;return points}
   for(let k=0;k<2;k++){
     const {mesh,first,other}=s.bases[k]
     const p=mesh.geometry.attributes.position,m=mesh.matrixWorld.elements
     const inv=1/Math.max(.01,Math.hypot(m[8],m[10]))
     const rx=m[10]*inv,rz=-m[8]*inv
     // Motion across the ski, including toe-in while braking.
     const slip=rx*vx+rz*vz
     const skid=clamp(Math.abs(slip)*s.v/4.5)
     const load=1-(k?1:-1)*edge*.68
     const push=clamp(.60*Math.abs(edge)+.87*skid+.52*brake+impact)
     const kick=Math.abs(slip)>.018?Math.sign(slip):edge>0?-1:1
     // Accumulate in buffer order so release can search the weights.
     for(let side=0;side<2;side++){
       for(let j=0;j<steps;j++){
         const t=j/(steps-1),index=Math.round((1-t)*(first/4))*4
         const id=index+side*other
         const u=p.getX(id),v=p.getY(id),w=p.getZ(id)
         const x=m[12]+u*m[0]+v*m[4]+w*m[8]
         const z=m[14]+u*m[2]+v*m[6]+w*m[10]
         const y=height(x,z),gap=m[13]+u*m[1]+v*m[5]+w*m[9]-y
         const i=((2*k+side)*steps+j)*stride
         const touch=clamp((.018-gap)/.012)
         if(touch>0&&(!contact||contact.snow(x,z))){
           const soft=1-clamp(contact?.packed(x,z)??s.packed??1)
           // Moving the shovel through loose snow rolls a bow wave.
           // Packed snow sheds fine grains along the trailing cut.
           const bite=clamp(-gap/.082)
           const cut=touch*(.60+.40*clamp((.012-gap)/.018))
           const shovel=soft*bite*(1-t)*.66
           const tail=t*t*(.15+.26*soft)
           const displaced=(.76+.09*soft)*push*(.35+.65*t)+.18*impact
           const sign=side?1:-1
           const fan=clamp(.82*skid+.76*Math.abs(edge)+.4*brake)
           const out=sign*(1-fan)+kick*fan
           points[i]=x;points[i+1]=y;points[i+2]=z
           points[i+3]=rx*out;points[i+4]=rz*out
           points[i+5]=soft;points[i+6]=push;points[i+7]=speed
           points[i+8]=shovel
           sum+=cut*load*speed*(tail+shovel+displaced)*(sign===(k?1:-1)?1:.62+.38*push)
         }
         points[i+9]=sum
       }
     }
   }
   return points
 }
}

// Select an exposed contact in proportion to the snow it displaced.
export function release(points,r){
 let lo=0,hi=4*steps-1
 const target=r*points[length-1]
 while(lo<hi){
   const mid=(lo+hi)>>1
   if(points[mid*stride+9]<=target)lo=mid+1
   else hi=mid
 }
 return lo*stride
}
export function eject(points,h,i,f,b,c,d,e,center,data,source){
 const volume=points[length-1]/(steps*4)
 const mist=i<890
 if(volume===0||f>(mist?.86:.68)){
   data.setXYZ(i,0,0,0)
   return
 }
 const j=release(points,e)
 const soft=points[j+5],push=points[j+6],speed=points[j+7]
 const force=Math.min(1.32,volume*(2.75+push*(1-soft)*1.6))
 const shovel=points[j+8]
 // Fine powder loses speed to drag. Heavy chips follow a shorter arc.
 const drift=(1-Math.exp(-f*(mist?3.5:1.4)))/(mist?3.5:1.4)
 const cross=drift*speed*(.6+1.55*soft+push*5.3+2*shovel)*(.24+.98*b)
 const forward=drift*speed*(.7+3.3*d)
 const lift=(.32+soft*.82+push*(1.93+soft*.11)+shovel)*speed*(.44+c*1.22)
 const rise=f*(lift-f*(mist?3.5:4.905))
 const opacity=(mist?.29*(.26+.74*soft+(.98-.48*soft)*push):.94)*force*(1-f)**2
 const size=mist?(.064+f*(.74+soft*.58+push*.40))*(.5+.62*d):.005+.018*d*d
 const x=points[j]+cross*points[j+3]+forward*h.dx
 const z=points[j+2]+cross*points[j+4]+forward*h.dz
 center.setXYZ(i,x,points[j+1]+.009+rise,z)
 data.setXYZ(i,size,opacity*clamp(1+rise/Math.max(.026,size*.53)),mist?2.12:.45)
 if(source)source.setXY(i,h.slot??0,j<steps*2*stride?.125:.375)
}

// A roll of coarse snow sheds from the loaded tail, below the airborne mist.
// Freeze the contact and a cross-slope tangent once per simulation sample.
// This avoids hundreds of terrain lookups per frame during a turn.
export function edgeRoll(s,height,contact){
 const board=s.sport==='board'
 if(!s.edgeSpray||s.air||s.fall||(!board&&s.sport!=='ski')||!s.bases?.length)return
 const speed=clamp((s.v-1.2)/10),turn=clamp((Math.abs(s.edge)-.075)/.77)
 if(!(turn*speed>0))return
 const side=s.edge>0?-1:1
 const base=s.bases[board||side<0?0:1]
 if(!base)return
 const {mesh,other,first,count}=base,m=mesh.matrixWorld.elements,p=mesh.geometry.attributes.position
 const heading=s.course??-s.yaw,rx=side*Math.cos(heading),rz=side*Math.sin(heading)
 let best=-Infinity,x,y,z
 // Sample the lower edges in world space. The board runs nose to tail,
 // skis run tail to nose. Ignore lifted tips and favour trailing contacts.
 for(let k=0;k<6;k++){
   const t=.5+.076*k
   const station=board?Math.round(t*(count/2-1))*2:Math.round((1-t)*first/4)*4
   for(let j=0;j<2;j++){
     const i=station+j*other,u=p.getX(i),v=p.getY(i),w=p.getZ(i)
     const a=m[12]+u*m[0]+v*m[4]+w*m[8],b=m[14]+u*m[2]+v*m[6]+w*m[10]
     const ground=height(a,b),gap=m[13]+u*m[1]+v*m[5]+w*m[9]-ground
     if(gap>.025)continue
     const score=(a-s.x)*rx+(b+s.d)*rz+.25*t-3*Math.max(0,gap)
     if(score>best){best=score;x=a;y=ground;z=b}
   }
 }
 if(best===-Infinity||contact&&!contact.snow(x,z))return
 const loose=1-clamp(contact?.packed(x,z)??s.packed??1)
 const load=speed*turn*(board?1.13:1)
 const rise=height(x+rx,z+rz)-y
 return {x,y,z,rx,rz,side,loose,load,rise}
}

export function rollSnow(roll,h,i,f,b,c,d,e,center,data,source){
 const {x,y,z,rx,rz,side,loose,load,rise}=roll
 const life=.19+.064*loose+.066*c
 const age=f/life
 if(age>=1){data.setXYZ(i,0,0,0);return}
 const fan=(.044+f*(4.2+2.35*loose)*(1-.89*f))*(.43+.7*b)*(.32+.75*load)
 const up=4*age*(1-age)*(.054+.09*loose+.064*c)*load
 const size=(.11+.15*d+.12*age)*(.71+.43*loose)*(.57+.57*load)
 const cut=(e-.5)*.19
 center.setXYZ(i,x+rx*fan+h.dx*cut,y+.018+rise*fan+up,z+rz*fan+h.dz*cut)
 const mass=(.68+.27*loose)*load*(1-age*age)*clamp(age*10+.25)
 data.setXYZ(i,size,mass,1.24)
 if(source)source.setXY(i,h.slot??0,side<0?.125:.375)
}
