import {DataTexture,LinearFilter,LinearMipmapLinearFilter,Color} from 'three'
import {LensflareElement} from 'three/addons/objects/Lensflare.js'

// Each pane owns its patterns. Repaint the existing texture only when
// its shape changes. Brightness, tint and size need no pixel uploads.
function mask(n){
 const a=new Uint8Array(n*n*4).fill(255)
 const tex=new DataTexture(a,n,n)
 tex.generateMipmaps=true
 tex.minFilter=LinearMipmapLinearFilter
 tex.magFilter=LinearFilter
 return {tex,draw(sample){
   for(let j=0;j<n;j++)for(let i=0;i<n;i++){
     const x=(i+.5)*2/n-1,y=(j+.5)*2/n-1,r=Math.sqrt(x*x+y*y)
     a[4*(j*n+i)+3]=r>=1?0:Math.round(255*Math.min(1,sample(x,y,r)))
   }
   tex.needsUpdate=true
 }}
}
const rad=Math.PI/180
// Keep the core circular. Let the rays and streak emerge from its glow,
// reaching their original profiles beyond the inner 9% of frame height.
function core(r,spikes){
 const t=Math.max(0,Math.min(1,(r-.043)/.11))
 const blend=t*t*(3-2*t)
 return (1-blend)*.46/(1+(r/.037)**4)+blend*spikes
}
// Broad reflections first, followed by the four smaller aperture images.
// Fixed transmission per reflection keeps brightness stable during turns.
const transmission=[.58,.83,.82,1.18,.72,1.08]
export function aperture(lens){
 const rays=mask(512),line=mask(512),iris=mask(128)
 const specs=[
   [rays,'ray',0,1.16,0xffde9a,.115],
   [line,'streak',0,1.86,0xffbe72,.105],
   [iris,'ghost',.20,.078,0xffb765,.025],
   [iris,'ghost',.30,.043,0xff753b,.064],
   [iris,'ghost',.59,.047,0x68dcfb,.025],
   [iris,'ghost',.81,.169,0x67e8c0,.012],
 ].map(([map,key,d,scale,c,k])=>{
    const element=new LensflareElement(map.tex,128,d)
    lens.addElement(element)
    return {element,key,d,scale,tint:new Color(c).multiplyScalar(k)}
 })
 const tint=new Color(),filter=new Color()
 let elements,pairs,rotation,width,echo,tilt,thick,round
 return (height,gain,o,soft,arc,warmth,facing)=>{
   if(o.starburst&&(pairs!==o.rayPairs||rotation!==o.rayRotation||width!==o.rayWidth||echo!==o.rayEcho)){
     pairs=o.rayPairs;rotation=o.rayRotation;width=o.rayWidth;echo=o.rayEcho
     const angle=.15+rotation*rad
     rays.draw((x,y,r)=>{
       const a=pairs*(Math.atan2(y,x)-angle)
       const d=r*Math.sin(a)/((.013+.018*r)*width)
       const f=r*Math.sin(a+.47)/((.018+.018*r)*width)
       return core(r,(1/(1+d*d)+.18*echo/(1+f*f))*(1-r)**2/(1+2*r))
     })
   }
   if(o.streak&&(tilt!==o.streakAngle||thick!==o.streakWidth)){
     tilt=o.streakAngle;thick=o.streakWidth
     const c=Math.cos(tilt*rad),s=Math.sin(tilt*rad)
     line.draw((x,y,r)=>{
       const across=Math.abs(y*c-x*s)/thick
       return core(r*1.86/1.16,(1-r)**2*(.68/(1+(across/.0035)**2)+.32/(1+(across/.019)**2)))
     })
   }
   if(o.ghosts&&round!==o.ghostRound){
     round=o.ghostRound
     iris.draw((x,y,r)=>{
       const h=Math.max(Math.abs(y),Math.abs(x*.866+y*.5),Math.abs(x*.866-y*.5))
       const v=round*r+(1-round)*h
       const rim=.29/(1+((v-.69)/.135)**2)
       const fade=Math.min(1,(1-r)*4)
       return (.38+rim)*fade/(1+Math.exp(18*(v-.79)))
     })
   }
   filter.setHex(o.flareTint)
   const paint=(e,base,hex,intensity,ghost)=>{
     e.color.copy(base)
     if(ghost&&o.ghostSaturation<1){
       const {r,g,b}=base
       e.color.lerp(tint.setScalar(.2126*r+.7152*g+.0722*b),1-o.ghostSaturation)
     }
     e.color.multiply(filter).multiply(tint.setHex(hex)).multiplyScalar(intensity*gain)
   }
   const size=height*o.flareSize
   const glow=soft[0]
   glow.element.size=size*glow.scale*o.haloSize*(1+.087*warmth*facing)
   paint(glow.element,glow.tint,o.haloTint,o.halo*(1-.04*warmth*facing),false)
   let count=0
   elements??=soft.slice(1).concat(specs)
   for(const {element,scale,tint:base,d,key} of elements){
     const ray=key==='ray',streak=key==='streak',ghost=!ray&&!streak
     const power=ray?o.starburst:streak?o.streak:++count<=o.ghostCount?o.ghosts*transmission[count-1]:0
     const factor=ray?o.rayLength:streak?o.streakLength:o.ghostScale
     element.size=power?size*scale*factor*(key?1:1+.087*warmth*facing):0
     element.distance=ghost?d*o.ghostDistance:0
     paint(element,base,ray?o.rayTint:streak?o.streakTint:o.ghostTint,power*(key?1:1-.04*warmth*facing),ghost)
   }
   arc.distance=.94*o.arcDistance
   arc.size=.83*size*o.arcSize
   arc.color.setHex(o.arcTint).multiply(filter).multiplyScalar(o.spectrum*.026*gain*facing*(.55+.45*warmth))
 }
}
