import {BufferGeometry,Float32BufferAttribute,Color,MeshStandardMaterial,DoubleSide} from 'three'

// Profiles use millimetres in the local boot or hand frame. Bake the
// surface colours and join the parts once, keeping the running ski separate.
export function pattern(){
 const xyz=[],rgb=[],index=[],colour=new Color(),response=[]
 let finishPair
 function surface(roughness,metalness){finishPair=[roughness,metalness]}
 function piece(rows,sides=10,round=.62,arch=0){
   const curve=t=>Math.sign(t)*Math.abs(t)**round
   const base=xyz.length/3
   for(const [height,width,front,back,tint,offset=0,tilt=0] of rows){
     colour.setHex(tint)
     const first=xyz.length/3
     for(let j=0;j<sides;j++){
       const a=j*2*Math.PI/sides,x=curve(Math.cos(a)),z=curve(Math.sin(a))
       const along=.5*(front+back+z*(back-front))
       const lift=arch*Math.max(0,1-((along+15)/90)**2)*Math.max(0,1-height/100)
       xyz.push((offset+width*x)*.001,(height+tilt*x+lift)*.001,along*.001)
       rgb.push(colour.r,colour.g,colour.b)
       if(finishPair){
         if(tint===steel)response.push(.265,.72)
         else response.push(...finishPair)
       }
       if(first!==base){
         const m=first+j,n=first+(j+1)%sides
         index.push(m-sides,m,n,n,n-sides,m-sides)
       }
     }
   }
   const end=xyz.length/3-sides
   for(let j=1;j<sides-1;j++)index.push(base,base+j,base+j+1,end,end+j+1,end+j)
 }
 function finish(){
   const g=new BufferGeometry()
   g.setAttribute('position',new Float32BufferAttribute(xyz,3))
   g.setAttribute('color',new Float32BufferAttribute(rgb,3))
   if(response.length)g.setAttribute('response',new Float32BufferAttribute(response,2))
   g.setIndex(index)
   g.computeVertexNormals()
   return g
 }
 return {piece,finish,surface}
}

const black=0x101319,rubber=0x212329,leather=0x373940,steel=0x777b7d,amber=0xef8919

function bootShell(){
 const {piece,finish,surface}=pattern()
 // Underfoot plate, sole and shell. The toe rolls into the instep.
 surface(.78,0)
 piece([[15,50,-214,195,black],[21,52,-217,194,rubber],[26,44,-193,171,black]],8,.37)
 surface(.365,.025)
 piece([[26,50,-185,130,black],[34,58,-190,131,rubber],[46,59,-188,127,black],
        [54,52,-168,121,black],[74,61,-168,115,rubber],[106,62,-171,108,leather],
        [127,61,-152,102,rubber],[138,60,-121,102,rubber],[158,64,-90,97,leather],
        [191,70,-82,92,rubber],[216,65,-86,85,black]],16,.65,22)
 surface(.305,.29)
 // Toe wings, heel cup and release lever.
 piece([[22,55,-220,-168,black],[44,61,-219,-156,rubber],[52,60,-214,-161,amber],
        [57,60,-212,-162,black],[79,48,-201,-160,leather],[84,37,-196,-162,rubber]],10)
 piece([[20,47,116,204,black],[38,55,104,200,rubber],[54,57,103,183,leather],
        [83,55,92,177,black],[101,49,93,158,amber],[109,41,95,149,leather]])
 piece([[78,23,115,145,black],[123,26,134,161,rubber],[143,36,158,183,leather],
        [156,38,158,181,black]],6,.45)
 for(const side of [-1,1]){
   surface(.39,.035)
   // Moulded heel reinforcement and ankle pivot.
   piece([[64,6,37,71,black,side*55],[82,7,11,71,rubber,side*60],
          [102,6,-22,71,leather,side*61],[129,6,-24,60,rubber,side*61]],6)
   surface(.32,.33)
   piece([[39,9,-208,-182,black,side*53],[54,9,-206,-180,rubber,side*54],
          [74,7,-191,-170,black,side*50]],6)
   piece([[50,10,112,148,black,side*51],[62,10,110,147,rubber,side*51],[68,10,113,145,steel,side*51],
          [78,8,118,144,rubber,side*51]],6)
 }
 // Small ratchets, with the strap climbing over the tongue.
 for(let i=0;i<2;i++){
   const y=107+i*18,z=-132+i*44
   surface(.58,.015)
   piece([[y-24,62,z-10,z+12,black],[y+4,66,z-9,z+10,rubber],
          [y+15,47,z-8,z+10,leather],[y+17,39,z-8,z+9,black]],8)
   surface(.285,.45)
   for(const side of [-1,1])piece([[y-5,8,z-12,z+14,rubber,side*56],
           [y+9,10,z-12,z+12,amber,side*54],[y+13,7,z-7,z+12,steel,side*51]],6)
 }
 return finish()
}

function gloveShell(side){
 const {piece,finish}=pattern()
 // The palm cups the handle. Fingers wrap towards the thumb, mirrored
 // for each hand, with the smallest finger lower on the grip.
 piece([[-55,23,-19,21,black,side*8],[-41,39,-26,39,rubber,side*6],
        [-6,48,-31,48,leather,side*7],[32,43,-36,42,rubber,side*7],
        [55,38,-22,37,black,side*3]],8,.85)
 for(let i=0;i<4;i++){
   const y=-40+23*i,w=33+2*i
   piece([[y-14,w-10,-40,-17,black,0,-side*8],
          [y-7,w,-52,-8,rubber,0,-side*7],[y+6,w,-56,-12,leather,0,-side*6],
          [y+13,w-9,-44,-17,black,0,-side*4]],8,.75)
 }
 piece([[11,8,-58,-38,black,-side*22],[20,16,-64,-27,leather,-side*30],
        [33,23,-58,3,rubber,-side*36],[44,19,-40,18,leather,-side*27],
        [53,11,-22,11,black,-side*14]],8,.92)
 return finish()
}

// Use the scene's directional light for moving highlights. The boot,
// binding and buckles share one draw, with the finish carried by each piece.
function hardFinish(params){
 const material=new MeshStandardMaterial(params)
 material.defines.SKI_HARDWARE=1
 return material
}
export function bootFinish(){
 const material=hardFinish({vertexColors:true})
 material.userData.finish='boot-and-binding'
 material.onBeforeCompile=shader=>{
   shader.vertexShader='attribute vec2 response; varying vec2 hardSurface;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
     #include <begin_vertex>
     hardSurface=response;
   `)
   shader.fragmentShader='varying vec2 hardSurface;\n'+shader.fragmentShader
     .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=hardSurface.x;')
     .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=hardSurface.y;')
 }
 return material
}

export function coatedFinish(params,roughness){
 const material=new MeshStandardMaterial({...params,roughness})
 material.defines.COATED_FABRIC=1
 return material
}
export function fitEquipment(mount){
 const boot=bootShell(),moulded=bootFinish()
 const lacquer=hardFinish({vertexColors:true,roughness:.32,metalness:.045,side:DoubleSide})
 const shaft=hardFinish({color:0x242933,roughness:.31,metalness:.46})
 const tip=hardFinish({color:0xef8919,roughness:.34,metalness:.22})
 const finish=coatedFinish({vertexColors:true},.54)
 for(const foot of mount.getObjectsByProperty('name','ski-boot')){
   const runner=foot.children.find(m=>m.userData.runningEdge)
   runner.material=lacquer
   const parts=foot.children.filter(m=>m.isMesh&&!m.userData.runningEdge)
   const [base,...rest]=parts
   base.geometry=boot
   base.material=moulded
   base.position.set(0,0,0)
   base.scale.setScalar(1)
   foot.remove(...rest)
 }
 // Keep the trouser cuff above the boot buckles.
 for(const shin of mount.getObjectsByProperty('name','shin')){
   for(const seam of shin.children)seam.scale.set(.72,.51,.70)
 }
 for(const [i,hand] of mount.getObjectsByProperty('name','glove').entries()){
   hand.geometry=gloveShell(i?1:-1)
   hand.material=finish
   hand.rotation.x=-.68
   hand.scale.setScalar(1)
 }
 // The pole rig scales each grip along local Y between its two
 // anchors. Shorten the cap without moving either anchor.
 const grip=pattern()
 grip.piece([[149,16,-16,16,black],[166,21,-21,21,rubber],[190,21,-21,21,amber],
             [205,17,-17,17,black],[750,15,-15,15,rubber],[930,17,-17,17,leather],
             [981,13,-13,13,black]],8,1)
 const handle=grip.finish()
 for(const m of mount.getObjectByName('glove').parent.children){
   if(m.geometry?.type!=='CylinderGeometry')continue
   const radius=m.geometry.parameters.radiusTop
   if(radius===.009)m.material=shaft
   else if(radius===.007)m.material=tip
   else if(radius===.019){
     m.geometry=handle
     m.material=finish
   }
 }
 for(const cuff of mount.getObjectsByProperty('name','glove-cuff'))cuff.scale.set(.060,.058,.057)
}
