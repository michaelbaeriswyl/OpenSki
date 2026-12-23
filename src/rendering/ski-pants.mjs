import {cut} from './pant-cut.mjs'
// Gather the excess length into diagonal folds behind the knee and on
// top of the boot. Redistribute existing cloth rings once, in leg space.
// Columns are axial position, radius, skew, and light in the seam.
import {Float32BufferAttribute} from 'three'
import {legPoint,pantsSurface} from './scan-fit.mjs'
const shin=[
 [-.088,.64,0,.52],[-.071,.96,.003,.63],[-.045,1.015,.005,.94],
 [.01,1,.009,.96],[.048,.97,.014,.79],[.095,1.045,.017,1.09],
 [.183,.94,-.022,.65],[.255,1.04,-.032,1.07],[.37,.98,.045,.77],
 [.482,1.017,.036,1.06]
]
const thigh=[
 [-.11,.53,0,.5],[-.053,.89,.005,.74],[.022,1,.021,1],
 [.111,1.032,.055,1.12],[.168,.94,.058,.60],[.234,1.045,.046,1.12],
 [.328,.978,-.043,.74],[.389,1.014,-.053,1.09],[.493,1,.008,.98],
 [.587,1.025,.061,1.10],[.64,.96,.063,.73],[.706,1.01,.04,1],
 [.791,1.02,-.015,.92],[.89,1,0,.93],[.99,.99,0,.89],
 [1.07,.87,0,.81],[1.12,.42,0,.6]
]
const black=0x232324
export function fitPants(mount,seat,board){
 if(seat){
   seat.name='ski-seat'
   seat.material.color.setHex(black)
 }
 const shell=mount.getObjectByName('shell')
 for(const knee of shell.parent.children){
   if(knee.isMesh&&knee.scale.x===.115&&knee.scale.y===.118){
     knee.visible=false
     knee.material=knee.material.clone()
     knee.material.color.setHex(black)
   }
 }
 for(const rows of [shin,thigh]){
  const upper=rows===thigh
  const legs=mount.getObjectsByProperty('name',upper?'thigh':'shin')
  legs.forEach(({geometry,material,scale},index)=>{
   // On the board the cloth faces across the deck. Preserve the
   // original boot clearance and calf outline in that frame.
   scale.x=upper?(board?1.055:cut[6]):board?cut[4]:cut[3]
   scale.z=upper?cut[7]:board?cut[3]:cut[4]
   material.color.setHex(black)
   const {position:p,color}=geometry.attributes
   const n=p.count/17
   if(!Number.isInteger(n))return
   if(upper)geometry.userData.firstGatheredVertex=4*n
   const side=index?1:-1,uv=[]
   for(let row=0;row<17;row++){
    const [y,r,skew,tint]=rows[row]||[1,1,0,1]
    for(let i=0;i<n;i++){
     const j=row*n+i,a=i*2*Math.PI/n
     const x=Math.cos(a),z=Math.sin(a)
     uv.push(x,z,upper?.51+.505*y:.024+.486*y,4+index)
     // Keep the front of the knee in tension and pleat the back.
     const bend=upper?1-y:y
     const front=Math.max(0,-z)
     const fold=1-Math.max(0,bend-.44)*front*1.30
     const pinch=Math.sin(a*3+row*1.57+side)*.022+.014*Math.cos(a*6-row)
     const radius=legPoint(index,i/n,y,upper,(upper?.114+.018*y:.108+.006*y)*(1+fold*(r-1+pinch)))
     const end=Math.max(0,(bend-.852)*4)
     const trim=front*end*end
     const height=y+skew*(x*side*.76+z*.24)+.009*Math.sin(a*2+row+side)
     const drape=Math.sin(3*a+side*.7+row*.45)*.010
     const rise=Math.max(0,Math.min(1,6*(.42-y)))
     const stack=upper?0:rise*(.06-.106*z)
     const k=upper?Math.max(0,Math.min(1,y*4)):1
     const pinchY=height+stack+k*drape
     const seam=Math.max(0,x*side)**22
     const shade=Math.max(.25,1+1.22*(tint-1)*fold+pinch*5-.20*seam)
     // Drape the inner upper leg towards the crotch.
     const inner=upper?Math.max(0,-x*side)*Math.max(0,Math.min(1,(y-.22)*3.4)):0
     const calf=upper?cut[9]*Math.max(0,1-Math.abs(y-.46)*2.6):cut[5]*(.74+.26*Math.max(0,1-Math.abs(y-.43)*1.85))
     p.setXYZ(j,x*radius*(1+.39*inner)+(upper?0:side*cut[10]*.85),pinchY,z*radius*(1.025-.43*trim)+calf*(upper?(.76+.27*z):1))
     color.setXYZ(j,shade,shade,shade)
    }
   }
   geometry.setAttribute('legUv',new Float32BufferAttribute(uv,4))
   geometry.computeVertexNormals()
   if(material.userData.finish!=='six-pleat'){
     material.userData.finish='six-pleat'
     material.userData.rimGain=.21
     material.metalness=0
     material.roughness=.71
     const original=material.onBeforeCompile
     material.onBeforeCompile=function(shader,renderer){
       original.call(this,shader,renderer)
       pantsSurface(shader)
       // The snow bounce should reveal the cut without bleaching black cloth.
       shader.fragmentShader=shader.fragmentShader.replace('#include <aomap_fragment>', `
         #include <aomap_fragment>
         reflectedLight.directSpecular *= .70;
         reflectedLight.indirectSpecular *= .37;
       `)
       shader.fragmentShader=shader.fragmentShader.replace(/vec3 thread=tailor[^]*?abs\(creases\)\);/, `
        // Fit the pocket and its welt to the same cloth coordinates as the relief.
        float panelY=legPanel.z;
        float panelX=legPanel.y;
        float outside=smoothstep(.1,.45,legPanel.x*(legPanel.w<4.5?-1.:1.));
        float fade=1.-smoothstep(.023,.08,fwidth(panelY));
        float pocketY=panelY-.711+.026*panelX;
        float dist=max(abs(panelX)*.21-.131,abs(pocketY)-.069);
        float welt=1.-smoothstep(.001,.006+fwidth(dist),abs(dist));
        float flap=(1.-smoothstep(.002,.011+fwidth(pocketY),abs(pocketY-.042)))*step(dist,0.);
        float seam=1.-smoothstep(.012,.039+fwidth(panelX),abs(panelX-.14));
        float cargoArea=1.-smoothstep(-.004,.004,dist);
        diffuseColor.rgb*=.99-fade*outside*(.51*welt+.56*flap+.16*seam*(1.-cargoArea)-.16*cargoArea);
       `)
     }
   }
  })
 }
}
