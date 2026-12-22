import {shellPoint,armPoint} from './scan-fit.mjs'
import {shellRelief} from './shell-relief.mjs'
import {BufferGeometry, Float32BufferAttribute, DynamicDrawUsage, MeshStandardMaterial, Sphere, Quaternion, Vector3, Vector4, MathUtils} from 'three'
import {clothMotion} from './cloth-motion.js'
import {fitKit} from './rider-kit.mjs'

const {sin,cos,max,abs,hypot}=Math
const {clamp,smoothstep}=MathUtils
const N=28, tau=2*Math.PI
// Tailor's pattern in metres. Height, half width, back depth and front ease.
// Extra rows let compressed panels buckle without stretching the zipper.
// Move the sockets and the ends of the yoke together.
const shoulderEase=.011
const bodyPattern=[
 [-.174,.112,.087,0],[-.158,.216,.159,.012],[-.143,.218,.16,.014],
 [-.12,.219,.162,.017],[-.095,.218,.164,.021],[-.069,.217,.165,.027],
 [-.042,.219,.166,.035],[-.016,.217,.164,.041],[.009,.218,.166,.046],
 [.033,.218,.165,.049],[.059,.217,.165,.048],[.085,.217,.164,.047],
 [.112,.217,.164,.045],[.138,.217,.166,.042],[.165,.218,.168,.036],
 [.192,.219,.168,.032],[.22,.22,.167,.026],[.248,.223,.166,.021],
 [.276,.220,.164,.016],[.304,.224,.163,.012],[.332,.228,.161,.008],
 [.36,.231,.159,.005],[.388,.234,.159,.002],[.416,.238,.155,0],
 [.445,.238,.148,0],[.473,.216,.14,0],[.499,.185,.132,0],
 [.522,.147,.123,0],[.546,.09,.089,0]
]
const hoodPattern=[
 [.429,.085,.100,.034],[.442,.124,.143,.051],[.455,.142,.166,.051],
 [.47,.151,.176,.04],[.491,.154,.174,.033],[.507,.15,.172,.026],
 [.522,.147,.168,.013],[.544,.142,.155,.001],[.563,.133,.141,-.016],
 [.581,.121,.131,-.025],[.575,.108,.122,-.027],[.52,.093,.101,-.022]
]
const crease=d=>1/(1+(d-1.35)**2)-.94/(1+d*d)

// Only the three waterproof zips differ in albedo. All cloth uses the
// game's chosen dye. The lit normal comes from the newly posed surface.
function fabric(zips,forces,harness=false){
 const m=new MeshStandardMaterial({color:0xf45812,metalness:0,roughness:.725})
 m.name='jacket'
 m.userData.finish=harness?'six-shell-harness':zips?'six-shell-zip':'six-shell'
 m.customProgramCacheKey=()=>m.userData.finish
 m.onBeforeCompile=shader=>{
   shader.vertexShader='attribute float shelter; varying float skyFraction;\n'+shader.vertexShader.replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\nskyFraction=shelter;')
   shader.fragmentShader='varying float skyFraction;\n'+shader.fragmentShader.replace('#include <aomap_fragment>',`
     #include <aomap_fragment>
     reflectedLight.indirectDiffuse *= skyFraction;
     // Keep the fold highlights broad and leave the helmet and lens alone.
     reflectedLight.indirectSpecular *= .76*skyFraction;
     reflectedLight.directSpecular *= .78;
     #if NUM_DIR_LIGHTS > 0
       float grazing=1.-max(0.,dot(normal,directionalLights[0].direction));
       reflectedLight.directDiffuse *= 1.-(1.-skyFraction)*(.51+.48*grazing);
     #endif
   `)
   // The shell reflects less diffuse light than the palette swatch. This is
   // uniform over the entire garment, with no texture or baked-in lighting.
   shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=.59;')
   shellRelief(shader,zips,forces)
   if(!zips)return
   shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
     #include <color_fragment>
     float u=abs(panel.x);
     float aa=max(.0006,fwidth(panel.x));
     float center=1.-smoothstep(.004,.004+aa,u);
     float pocket=(1.-smoothstep(.003,.003+aa,abs(u-.145+.149*panel.y)))
                   *smoothstep(-.119,-.107,panel.y)*(1.-smoothstep(.093,.107,panel.y));
     float front=smoothstep(.031,.080,-panel.z);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.016,.013),front*max(center,pocket));
     ${harness?`
     // Flight webbing follows the same material coordinates as the zipper.
     float strap=.139+.049*smoothstep(.17,.43,.52-panel.y);
     float web=(1.-smoothstep(.019,.019+aa,abs(u-strap)))*smoothstep(.082,.13,panel.y);
     float bridge=(1.-smoothstep(.009,.009+aa,abs(panel.y-.331)))*step(u,.15);
     float latch=(1.-smoothstep(.024,.024+aa,abs(panel.y-.331)))*(1.-smoothstep(.017,.017+aa,abs(u-.058)));
     float belt=front*(1.-step(.5,panel.w));
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.022,.033,.044),belt*max(web,bridge));
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.11,.135,.16),belt*latch);
     `:''}
   `)
 }
 return m
}

// Cylindrical grid. Only the shoulders and hem constrain the free panels.
function surface(mesh,rows,hood){
 const g=new BufferGeometry(), grain=[],xyz=[],tri=[],coeff=[]
 for(let i=0;i<rows.length;i++){
  const [h,w,d,e]=rows[i]
  for(let j=0;j<N;j++){
   const a=tau*j/N,c=cos(a),s=sin(a),f=max(0,-s),b=max(0,s),side=abs(c)
   const k=N*i+j,l=N*i+(j+1)%N
   if(i)tri.push(k-N,k,l,l,l-N,k-N)
   let x=w*c,y=h,z=d*s
   if(hood){
    x*=.798
    y+=.006*cos(3*a+i*.55)-.036*f*f*smoothstep(h,.47,.565)+.034*f*f*(1-smoothstep(h,.435,.545))-.004*b+.003*side-.035*b*b*(1-smoothstep(h,.465,.56))+.011*b*smoothstep(h,.49,.56)
    z*=.958;z+=e*.59+.003*b*smoothstep(h,.46,.545)+.006*cos(5*a+i*.36)
   }else{
    x*=.968-.05*smoothstep(h,.307,.447)-.042*smoothstep(h,-.146,.04)*(1-smoothstep(h,.29,.49))
    y-=(.017+.040*c*c)*smoothstep(h,.315,.51)+.012*b*(1-smoothstep(h,-.12,.13))
    y+=(.007*sin(2*a+i*.39)+.004*cos(3*a-i*.45))*(1-smoothstep(h,.24,.45))
    z=.93*z-e*f*f
   }
   // Material coordinates and the directions of shortening are baked
   // once. The changing amplitudes come from the rig and wind each tick.
   const seam=side*side, ax=abs(x), loose=smoothstep(y,-.16,-.076)*(1-smoothstep(y,.269,.414))
   const wave=sin(4*a-11*y)
   const t=y+.019*wave
   const dart=crease((t+.57*ax-.143)*58)+.77*crease((t-.59*ax-.18)*52)
   const drag=crease((y-.29+.46*x+.014*wave)*57)-.72*crease((t-.105-.61*x)*63)
   const flank=smoothstep(ax,.055,.175)
   const pull=crease((y-.076-.68*(ax-.084)+.016*wave)*62)
   const belt=crease((y+.046+.27*x+.018*wave)*62)
   const tension=(pull-.78*belt)*flank
   const pinch=crease((y-.072+.4*x+.02*sin(17*x))*64)
   const fan=crease((y-.462+.69*ax+.018*wave)*68)
   const pleat=sin(a*5+y*9+.35*sin(33*y+a))
   const hem=smoothstep(y,-.16,-.115)*(1-smoothstep(y,-.085,.016))
   const sideFold=seam*(dart*.013+fan*.018)+hem*(.005*pleat+.002*sin(36*x))
   const slack=loose*(.58+.42*side)*(1-.68*f**10)
   const gathers=crease((y+.063+.26*ax+.018*wave)*54)
   const bias=.0035*pleat+.0022*sin(7*a-31*y)+sideFold+
     .009*gathers+.014*dart*side+.015*fan*(.32+.68*side)
   grain.push(x,h,z,hood?1:0)
   const point=shellPoint(x,y,z,j/N,h,hood)
   if(!hood)point[0]+=c*shoulderEase*smoothstep(h,.20,.391)*(1-smoothstep(h,.446,.535))
   xyz.push(...point)
   coeff.push({c,s,b,f,ease:hood?0:e*f*f,slack,loose,bias:bias*loose*.55,drag,
     base:.94*tension+.66*drag,response:.55*tension+pinch,twist:.84*drag,wave,pleat,zip:1-.56*f**10})
  }
 }
 g.setIndex(tri)
 const p=new Float32BufferAttribute(xyz,3).setUsage(DynamicDrawUsage)
 g.setAttribute('position',p)
 g.setAttribute('grain',new Float32BufferAttribute(grain,4))
 g.setAttribute('normal',new Float32BufferAttribute(new Float32Array(xyz.length),3).setUsage(DynamicDrawUsage))
 g.boundingSphere=new Sphere(new Vector3(0,.216,0),.64)
 addShelter(g);mesh.geometry=g
 return {shape:p.array.slice(),p,g,coeff}
}

// Cross the two deformed tangents directly, sharing normals across the wrap.
// The lips on either side of an inward fold obscure the sky. Project
// the local second difference on the normal in metres. No painted bands.
function addShelter(g){
 g.setAttribute('shelter',new Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(1),1).setUsage(DynamicDrawUsage))
}
function normals({g,p}){
 const light=g.attributes.shelter
 const a=p.array,n=g.attributes.normal.array,stride=N*3
 for(let k=0;k<a.length;k+=3){
  const row=k%stride, l=row?k-3:k+stride-3,r=row===stride-3?k-stride+3:k+3
  const u=k+stride<a.length?k+stride:k,d=k>=stride?k-stride:k
  const x=a[u]-a[d],y=a[u+1]-a[d+1],z=a[u+2]-a[d+2]
  const dx=a[r]-a[l],dy=a[r+1]-a[l+1],dz=a[r+2]-a[l+2]
  const nx=y*dz-z*dy,ny=z*dx-x*dz,nz=x*dy-y*dx
  const scale=1/Math.sqrt(nx*nx+ny*ny+nz*nz+1e-18)
  const depth=((a[u]+a[d]-2*a[k])*nx+(a[u+1]+a[d+1]-2*a[k+1])*ny+(a[u+2]+a[d+2]-2*a[k+2])*nz)*scale
  light.array[k/3]=1-clamp((depth-.001)*33,0,.72)
  n[k]=nx*scale;n[k+1]=ny*scale;n[k+2]=nz*scale
 }
 light.needsUpdate=true;p.needsUpdate=true;g.attributes.normal.needsUpdate=true
}

function sleeve(arm,index,opt,forearm,forces){
 const g=arm.geometry,cut=g.attributes.cut,tailor=forearm.userData.tailor
 const data=g.userData
 addShelter(g)
 data.flexFabric=true
 data.shoulderSlope=index?.46:-.46
 const side=index?1:-1, pattern=[],grain=[]
 const fore=new Vector3(),up=new Vector3()
 for(let j=0;j<cut.count;j++){
  const x=cut.getX(j),z=cut.getZ(j),t=cut.getY(j)
  grain.push(x,t,z,side)
  const a=Math.atan2(z,x),r=hypot(x,z)
  const c=x/r,b=z/r
  const elbow=smoothstep(t,.31,.82)*(1-smoothstep(t,1.15,1.68))
  const anchor=smoothstep(t,-.19,.15)*(1-smoothstep(t,1.72,1.89))
  const fold=sin(19*t+2.4*b+side*c)+.53*cos(28*t-3.1*c+.71*side)
  const ridge=crease((t-1.61+.125*c-.04*b)*15)
  const inner=clamp(.55+.48*b,0,1)
  const width=armPoint(index,x*(.839-.166*(1-smoothstep(t,-.13,.255))),z*(.89+.05*(1-smoothstep(t,-.1,.19))),t)
  pattern.push({base:.64*anchor*(.005*sin(3*a+7*t)+.011*ridge+elbow*.004*fold),
    bent:anchor*elbow*.008*inner*fold,load:anchor*.003*side*c,x:width*x*(.839-.166*(1-smoothstep(t,-.13,.255))),z:width*z*(.89+.05*(1-smoothstep(t,-.1,.19))),c,b,t})
 }
 g.setAttribute('grain',new Float32BufferAttribute(grain,4))
 // The original arm solver pins the glove, sweeps the elbow and computes
 // normals. Change its pattern first so folds follow the inside of the bend.
 // The rig solves both arms before outerwear receives this frame's wind.
 // Store its endpoints and sweep each sleeve just once, with the same load.
 const elbow=new Vector3(),wrist=new Vector3()
 forearm.userData.tailor=(a,b)=>{elbow.copy(a);wrist.copy(b)}
 return (wave,load)=>{
  data.clothWave=wave;data.clothLoad=load
  fore.subVectors(wrist,elbow).normalize()
  up.subVectors(elbow,arm.position).normalize()
  const bend=clamp(1-up.dot(fore),0,1.45)
  const pressure=opt.clothFolds??1
  forces.setComponent(index,bend)
  for(let j=0;j<pattern.length;j++){
   const q=pattern[j]
   const fold=pressure*(q.base+bend*q.bent+load*q.load)
   cut.setXYZ(j,q.x+q.c*fold,q.t,q.z+q.b*fold)
  }
  tailor(elbow,wrist)
  const a=g.attributes.position.array,n=g.attributes.normal.array,light=g.attributes.shelter
  const len=arm.scale.y
  for(let k=48;k<a.length-48;k+=3){
   const d=(a[k-48]+a[k+48]-2*a[k])*n[k]+(a[k-47]+a[k+49]-2*a[k+1])*n[k+1]*len*len+(a[k-46]+a[k+50]-2*a[k+2])*n[k+2]
   light.array[k/3]=1-clamp(38*(d-.0009),0,.75)
  }
  light.needsUpdate=true
 }
}

// Estimate sky blocked by the other panels. Distances use the current pose,
// so lifting an arm opens up its shadow along the side of the jacket.
function shelterBySleeve(arm,forearm){
 const start=new Vector3(),axis=new Vector3()
 return (inv,origin,p,light)=>{
  start.subVectors(arm.position,origin).applyQuaternion(inv)
  axis.subVectors(forearm.position,arm.position).applyQuaternion(inv)
  const r=1/max(axis.lengthSq(),1e-6)
  for(let i=0;i<p.length;i+=3){
   if(p[i]*start.x<.012)continue
   const x=p[i]-start.x,y=p[i+1]-start.y,z=p[i+2]-start.z
   const t=clamp((x*axis.x+y*axis.y+z*axis.z)*r,0,1)
   const dist=(x-axis.x*t)**2+(y-axis.y*t)**2+(z-axis.z*t)**2
   if(dist<.022)light[i/3]*=1-.58*(1-smoothstep(dist,.007,.022))*smoothstep(t,-.15,.35)
  }
 }
}

export function skiShell(mount,body,coat,opt,board=false){
 const collar=body.children.find(m=>m.material?.name==='jacket'&&m.geometry.attributes.position.getY(0)>.4)
 fitKit(mount)
 // Keep the chin seated inside the collar as the helmet grows.
 body.userData.shoulderEase=shoulderEase
 const head=mount.getObjectByName('helmet')
 head.scale.multiply(new Vector3(1.025,1.046,1.076)).multiplyScalar(1.03)
 head.position.set(0,.646,-.042)
 const torso=surface(coat,bodyPattern,false),hood=surface(collar,hoodPattern,true)
 // Precompute the pattern without baking any lighting. Above the
 // shoulders the body is pinned, so only the hood must be updated.
 const freeEnd=torso.coeff.findLastIndex(q=>q.loose>0)+1
 const hoodFold=hood.coeff.map((q,i)=>.004*q.wave+.004*q.pleat+.003*q.drag+
    .005*sin(i%N*tau/N*7+Math.floor(i/N)*1.21))
 const strain=new Vector4(),flex=new Vector4()
 const harness=body.parent.name==='pilot'||!!mount.getObjectByName('Speed harness')
 const base=fabric(true,strain,harness),arms=fabric(false,flex)
 coat.material=base;collar.material=base
 const forearms=mount.getObjectsByProperty('name','forearm')
 const upper=mount.getObjectsByProperty('name','upper')
 const contacts=upper.map((arm,i)=>shelterBySleeve(arm,forearms[i]))
 const inv=new Quaternion()
 const sleeves=upper.map((arm,i)=>{
  arm.material=arms
  return sleeve(arm,i,opt,forearms[i],flex)
 })
 for(const child of body.children)if(child.material?.name==='trim')child.visible=false
 const flow=clothMotion(board),state={},rest=torso.shape
 function step(s,angle,o,dt,enabled){
  const m=flow.step(s,angle,o.backpack,dt,o)
  const motion=enabled&&!s.fall?o.clothMotion??1:0,wind=enabled&&!s.fall?o.clothWind??1:0
  state.bend=m.bend*motion;state.turn=m.turn*motion;state.impact=m.impact*motion
  state.wave=m.wave*wind;state.ripple=m.ripple*wind;state.air=m.billow*wind
  state.cross=clamp(m.drift*wind+m.sway*motion,-1,1)
  state.gather=1
  for(let i=0;i<sleeves.length;i++){
   sleeves[i](state.wave*.58+(i?1:-1)*state.ripple*.48,
      state.bend*.45+(i?1:-1)*state.turn*.52+state.impact*.24)
  }
  return state
 }
 function apply(a,m,posed){
  const depth=opt.clothFolds??1,fit=(opt.clothFit??1)-1
  strain.set(m.bend,m.turn,m.wave,depth);flex.w=depth
  const air=.014*m.air,wind=.022*m.cross,turn=m.turn
  for(let j=0;j<freeEnd;j++){
   const k=j*3,q=torso.coeff[j]
   const src=posed[j]?a:rest
   const x=src[k],y=src[k+1],z=src[k+2]
   const free=opt.backpack&&q.b>.25?.25:1
   const strain=clamp((y-rest[k+1])*7,-.65,.9)
   const compression=clamp(.20+strain+q.f*m.bend+.5*m.impact-.55*q.c*turn,0,1.5)
   const gather=q.base+q.response*compression+q.twist*turn+.30*q.wave*m.ripple
   const flutter=m.wave*q.wave+.65*m.ripple*q.pleat
   const fold=depth*q.bias+q.slack*(depth*.016*gather+.009*flutter)
   const radial=clamp(fold*q.zip+.009*fit*q.loose,-.023,.026)*free
   a[k]=x+q.c*radial+q.loose*wind*free
   a[k+1]=y+q.loose*(.007*flutter+.008*compression-.007*q.c*turn)*free
   a[k+2]=z+q.s*radial+q.loose*air*free
  }
  normals(torso)
  const hp=hood.p.array
  for(let j=0;j<hood.coeff.length;j++){
   const k=j*3,q=hood.coeff[j],back=q.b*q.b
   const crease=depth*hoodFold[j]
   hp[k]=hood.shape[k]+q.c*crease+back*wind*.58
   hp[k+1]=hood.shape[k+1]+back*(.009*m.wave-.014*m.impact)+.005*q.c*turn
   hp[k+2]=hood.shape[k+2]+q.s*crease+back*air*.85
  }
  normals(hood)
  const light=torso.g.attributes.shelter.array
  inv.copy(body.quaternion).invert()
  for(const shelter of contacts)shelter(inv,body.position,a,light)
  // Track the lower lip of the hood along the same radial seam.
  for(let i=18*N*3;i<a.length;i+=3){
   const h=N*3+i%(N*3)
   const gap=(a[i]-hp[h])**2+(a[i+1]-hp[h+1])**2+(a[i+2]-hp[h+2])**2
   light[i/3]*=.22+.78*smoothstep(gap,.0006,.0037)
  }
 }
 return {shape:rest,coeff:torso.coeff,apply,step}
}
