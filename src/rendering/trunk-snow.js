import * as T from 'three'

// Use the terrain material and its existing distance fade. Batch all
// nearby trunks, shrubs, markers and lift bases. Each 12 m cell can
// hold one tree and up to three shrubs.
export function baseSnow(scene,land,terrain){
 // The concrete footing tapers from 66 to 61 cm radius at snow level.
 const towers=land.lifts.flatMap(l=>l.points.map(([x,z])=>({x,z,footing:true})))
 // Only scan the surrounding three marker cells. A 60 m cell
 // covers the 59 m geometry search radius including its travel margin.
 const markers=new Map()
 let maxMarkers=0
 for(const {x,z} of land.guides?.poles??[]){
   const id=Math.floor(x/60)+128*Math.floor(z/60)
   if(!markers.has(id))markers.set(id,[])
   const bucket=markers.get(id)
   bucket.push({x,z,marker:true})
   maxMarkers=Math.max(maxMarkers,bucket.length)
 }
 const sections=16,span=sections*4,capacity=4*13*13+towers.length+9*maxMarkers
 const geom=new T.BufferGeometry()
 const attribute=()=>new T.BufferAttribute(new Float32Array(3*span*capacity),3).setUsage(T.DynamicDrawUsage)
 const pos=attribute(),normal=attribute()
 geom.setAttribute('position',pos)
 geom.setAttribute('normal',normal)
 const idx=[]
 for(let i=0;i<capacity;i++)for(let j=0;j<sections;j++){
   const a=i*span+j*4,b=i*span+((j+1)%sections)*4
   for(let k=0;k<3;k++)idx.push(a+k,b+k,a+k+1,a+k+1,b+k,b+k+1)
 }
 geom.setIndex(idx)
 const mesh=new T.Mesh(geom,terrain)
 mesh.name='Snow around trees and lift poles';mesh.frustumCulled=false;mesh.visible=false
 scene.add(mesh)
 let lastX=Infinity,lastZ=Infinity,lastTrees,lastLifts,lastMarkers,lastDensity
 const cache=new Map()
 return (x,z,trees,lifts,guides=false,shrubs,density)=>{
  mesh.visible=false
  if(!trees&&!lifts&&!guides)return
  if(density===lastDensity&&guides===lastMarkers&&trees===lastTrees&&lifts===lastLifts&&Math.hypot(x-lastX,z-lastZ)<5){mesh.visible=geom.drawRange.count>0;return}
  lastDensity=density;lastX=x;lastZ=z;lastTrees=trees;lastLifts=lifts;lastMarkers=guides
  let n=0
  const u=Math.floor(x/12),v=Math.floor(z/12)
  for(const base of cache.keys())if((base.x-x)**2+(base.z-z)**2>61**2)cache.delete(base)
  function add(t,shrub=false){
    if(!t||(t.x-x)**2+(t.z-z)**2>59**2)return
    if(!cache.has(t)){
      const data=new Float32Array(span*6),r=shrub ? 0 : t.footing ? .63 : t.marker ? .058 : .015*t.h,seed=t.x*.42+t.z*.31
      const {gx,gz}=land.slope(t.x,t.z,1)
      const rate=shrub?t.size:t.footing?1:t.marker?.65:Math.min(1.45,.90+t.h/28)
      let l=0
      for(let j=0;j<sections;j++){
        const a=j*Math.PI*2/sections,c=Math.cos(a),s=Math.sin(a)
        const down=T.MathUtils.clamp(-gx*c-gz*s,-.75,.75)
        // Wind scours one side and leaves two or three rounded
        // pockets on the sheltered side, biased slightly downhill.
        const sweep=a+seed,wave=3*a+seed*2,ruffle=5*a+seed
        const pile=.5+.155*Math.sin(sweep)+.235*Math.cos(wave)+.11*Math.sin(ruffle)
        const dh=rate*(.155*Math.cos(sweep)-.705*Math.sin(wave)+.55*Math.cos(ruffle))
        const reach=rate*(.24+.48*pile+.107*down)
        const h=rate*(.070+.224*pile+.024*down)*(t.footing?1:1.10)
        function ring(radius,y,slope,turn=0){
          const px=t.x+c*radius,pz=t.z+s*radius
          data[l++]=px;data[l++]=land.height(px,pz)-.014;data[l++]=pz
          data[l++]=slope*c-turn*s;data[l++]=3+y;data[l++]=slope*s+turn*c
        }
        if(shrub){
          // Settle the centre under the branches. Let pockets break up
          // the lip, then feather the outer slope into undisturbed snow.
          const radius=rate*(.68+.26*pile+.064*down)
          const crest=rate*(.09+.26*pile+.05*down)
          ring(0,.17*rate,0)
          ring(.47*radius,crest,-.24*crest/radius,.38*dh/radius)
          ring(.73*radius,crest*(.38+.26*pile),-(1.58+1.21*pile)*crest/radius,.24*dh/radius)
          ring(radius,0,0)
          continue
        }
        ring(t.footing ? .47 : r*.68,h*.74,.19,.18*dh/(r+.15))
        ring(r+.26*reach,h,-.04,.22*dh/(r+.26*reach))
        ring(r+.65*reach,h*(.43+.23*pile),-1.97*h/reach,.24*dh/(r+.65*reach))
        ring(r+reach,0,0)
      }
      cache.set(t,data)
    }
    const data=cache.get(t)
    for(let k=0;k<data.length;k+=6){
      pos.setXYZ(n,data[k],data[k+1],data[k+2])
      normal.setXYZ(n++,data[k+3],data[k+4],data[k+5])
    }
  }
  if(trees)for(let j=Math.max(0,v-6);j<=Math.min(499,v+6);j++)for(let i=Math.max(0,u-6);i<=Math.min(499,u+6);i++){
    add(land.trees[i+j*500])
  }
  if(trees&&shrubs)for(const plant of shrubs)add(plant,true)
  if(lifts)for(const tower of towers)add(tower)
  if(guides){
    const id=Math.floor(x/60)+128*Math.floor(z/60)
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const bucket=markers.get(id+i+j*128)
      if(bucket)for(const marker of bucket)add(marker)
    }
  }
  geom.setDrawRange(0,n/4*18)
  mesh.visible=n>0
  for(const a of [pos,normal]){
    a.clearUpdateRanges();if(n)a.addUpdateRange(0,n*3)
    a.needsUpdate=true
  }
 }
}
