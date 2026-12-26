import {BufferGeometry,Float32BufferAttribute,MeshStandardMaterial,Color,Mesh} from 'three'

// A single rigid batch for the shell, mask, ear pads and strap. Coordinates
// are in millimetres around the head pivot. Preserve its shadow transform.
function pattern(scale) {
 const xyz=[],rgb=[],faces=[],color=new Color()
 function strip(cols,rows,sample,closed=true) {
   const base=xyz.length/3, stride=cols+(closed?0:1)
   for(let row=0;row<=rows;row++)for(let col=0;col<stride;col++){
     const [x,y,z,tint]=sample(col/cols,row)
     xyz.push(.00094*x/scale.x,(.00092*y+.009)/scale.y,.00095*z/scale.z)
     color.setHex(tint)
     rgb.push(color.r,color.g,color.b)
     if(row<rows&&col<cols){
       const a=base+row*stride+col,b=base+row*stride+(col+1)%stride
       faces.push(a,a+stride,b,b,a+stride,b+stride)
     }
   }
 }
 function finish(colored=true){
   const g=new BufferGeometry()
   g.setAttribute('position',new Float32BufferAttribute(xyz,3))
   if(colored)g.setAttribute('color',new Float32BufferAttribute(rgb,3))
   g.setIndex(faces)
   g.computeVertexNormals()
   return g
 }
 return {strip,finish}
}

const {sin,cos,abs,PI}=Math, tau=PI*2
const black=0x060709,trim=0x101115
export function fitHelmet(mount) {
 const head=mount.getObjectByName('helmet')
 const visor=head.children.find(m=>m.material?.userData.finish==='visor')
 if(!visor)return
 const shell=pattern(head.scale)
 const layers=rows=>shell.strip(28,rows.length-1,(t,i)=>{
   const [y,w,d,z,tint]=rows[i]
   return [w*sin(t*tau),y,z-d*cos(t*tau),tint]
 })
 // Contoured balaclava with a tucked chin and folded nose panel.
 layers([
   [-126,35,45,-24,black],[-117,52,58,-41,trim],[-110,56,71,-38,0x1d1d21],
   [-100,65,74,-31,0x18191c],[-92,67,79,-29,black],[-87,69,82,-27,0x232428],
   [-81,70,83,-25,trim],[-69,75,87,-26,0x222327],[-55,77,94,-20,0x141517],
   [-44,82,99,-14,black],[-24,85,106,-10,0x242529],[14,86,99,-5,black],
   [46,78,84,1,trim]
 ])
 // The brow is high over the goggles. Lower the skirt over the nape.
 function crown(a,b,offset=0){
   const h=cos(b),z=cos(a),y=sin(b)
   return [(104+offset)*sin(a)*h,20+(125+offset)*y+(27*z+6)*h*h,4-(125+offset)*z*h]
 }
 const lat=[-.095,-.053,-.032,-.004,.027,.055,.19,.37,.56,.76,.97,1.17,1.36,1.505,PI/2]
 shell.strip(36,lat.length-1,(t,i)=>{
   const p=crown(t*tau,lat[i],[-6,-2,-1,2,2][i]??0)
   return [...p,[black,black,0x111115,0x303037,0x161619][i]??0x2a2a2e]
 })
 // Recessed slots follow the curved dome.
 for(const side of [-1,1]){
   for(const [a,b,w,h] of [[.62,.30,.18,.045],[.87,.78,.21,.088],[.91,1.04,.23,.11],[2.08,.79,.24,.078],[2.42,.61,.19,.047]]){
     shell.strip(12,2,(t,i)=>{
       const radius=[1,.79,.001][i]
       const p=crown(side*a+radius*w*cos(t*tau),b+radius*h*sin(t*tau),[1.35,1.71,1.6][i])
       return [...p,i?0x020204:0x141315]
     })
   }
   const rings=[[75,43,47,black],[92,40,43,trim],[101,38,41,0x08090b],[103,34,37,0x303136],[101,30,33,black],[103,26,29,0x1e1e22],[104,8,8,0x242429],[104,0,0,trim]]
   shell.strip(20,rings.length-1,(t,i)=>{
     const [x,d,h,c]=rings[i]
     return [side*x,-29+h*sin(t*tau),3+side*d*cos(t*tau),c]
   })
 }
 // The strap sits over the ear pads and wraps high around the rear shell.
 shell.strip(32,4,(t,i)=>{
   const a=.92+t*(tau-1.84),r=[-8,3,4,3,-17][i],y=[-18,-16,10,17,19][i]
   return [(104+r)*sin(a),16-27*cos(a)+y,4-(124+r)*cos(a),[black,0x303136,0x19191d,0x27272b,black][i]]
 },false)
 // Black foam seals the lens against the brow and cheek.
 layers([[-38,84,102,-12,black],[-12,93,115,-11,black],[27,94,118,-8,trim],[51,89,112,-6,black]])
 // Loop at the rear of the strap. The upper lip hugs the dome.
 shell.strip(8,4,(t,i)=>{
   const x=(t-.5)*33
   return [-x,[-4,2,25,58,66][i],[113,127,135,129,109][i]-.035*x*x,[black,0x37373a,0x202023,0x313132,black][i]]
 },false)
 // Keep a continuous rubber surround behind the curved amber shield.
 const shield=pattern(head.scale)
 function lens(surface,frame){
   const rows=8
   surface.strip(28,rows,(t,i)=>{
     const u=2*t-1,v=2*i/rows-1
     const a=u*(frame?1.21:1.08)*(1-.085*v**6+.043*v)
     const bridge=Math.exp(-46*u*u)
     const lower=(frame?-51:-43)+18*u*u+28*bridge
     const upper=(frame?48:39)-8*u*u
     const y=lower+(v+1)*.5*(upper-lower)
     return [101*sin(a),y,-24-(frame?110:114)*cos(a)+5*v*v,black]
   },false)
 }
 lens(shell,true)
 lens(shield,false)
 const hard=new Mesh(shell.finish(),new MeshStandardMaterial({vertexColors:true,roughness:.32,metalness:.1}))
 hard.castShadow=hard.receiveShadow=true
 visor.geometry=shield.finish(false)
 // Surface normals follow the optical curve even at the nose cutout.
 const {position,normal}=visor.geometry.attributes
 for(let i=0;i<position.count;i++){
   const x=position.getX(i)*head.scale.x,y=position.getY(i)*head.scale.y
   const angle=Math.asin(x/.098)
   normal.setXYZ(i,head.scale.x*sin(angle),head.scale.y*(y-.012)*11,-head.scale.z*cos(angle))
 }
 visor.geometry.normalizeNormals()
 // A rounded lens reflects a broad bright snowfield under a darker
 // horizon. Keep the reflection smooth when the shield spans a few pixels.
 const mat=visor.material
 mat.userData.finish='down-goggles'
 mat.onBeforeCompile=shader=>{
   shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
     vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
     float snow=1.-smoothstep(-.55,.13,ray.y+.08*ray.x);
     float sky=smoothstep(.02,.96,ray.y);
     float edge=1.-max(0.,dot(normal,normalize(vViewPosition)));
     outgoingLight=vec3(.12,.021,.003)+snow*vec3(.75,.242,.021)+sky*vec3(.53,.114,.009)
         +vec3(.78,.43,.13)*edge*edge+.62*reflectedLight.directSpecular;
     // Bright rim where the curved lens looks across the snowline.
     float strip=abs(edge-.30);
     float spread=max(.018,fwidth(edge));
     outgoingLight+=vec3(.66,.43,.19)*(.018/spread)
          *(1.-smoothstep(0.,2.*spread,strip))*(.15+.85*snow);
     #include <opaque_fragment>`)
 }
 visor.position.setScalar(0)
 visor.scale.setScalar(1)
 head.clear().add(hard,visor)
}
