import {indexedNormals} from '../rendering/indexed-normals.js';
import {Vector3,Matrix4,Quaternion} from 'three'
import {cut} from './pant-cut.mjs'

// Use the same ring on both sides of the joint and allow the cloth to
// bridge the hollow behind the knee. The front stays taut in a tuck.
export function kneePanels(mount,board){
 const lower=mount.getObjectsByProperty('name','shin'),upper=mount.getObjectsByProperty('name','thigh')
 const dirSave=new Vector3(),start=new Vector3(),end=new Vector3(),mid=new Vector3(),vec=new Vector3()
 const invLo=new Matrix4(),invHi=new Matrix4(),invRot=new Quaternion(),rot=new Quaternion(),axis=new Vector3(),dir=new Vector3()
 const panels=upper.map((hi,k)=>{
   const lo=lower[k],a=lo.geometry.attributes,b=hi.geometry.attributes,n=a.position.count/17
   const strips=[]
   const width=board ? .13 : cut[0],front=board ? .12 : cut[1],back=board ? .139 : cut[2]
   for(let j=0;j<n;j++){
    const angle=2*Math.PI*j/n,x=Math.cos(angle),z=Math.sin(angle)
    const side=k?1:-1,phase=side*x+.17*side
    const centre=new Vector3(x*(width+.002*Math.sin(3*angle+1.8*k)),0,z*(z<0?front:back))
    const radial=new Vector3(x,0,z)
    const knots=[]
    for(let row=-6;row<=7;row++){
      const t=(row+7)/15
      const gather=.23+.77*Math.max(0,.61+.39*z)
      const fold=Math.sin(18*t+phase*2.7+.97*z)+.57*Math.sin(29*t-phase*3.2+k)
      const pleat=fold*gather*4*t*(1-t)
      const s=t+.046*phase*Math.sin(9*t+z)*4*t*(1-t)
      knots.push({u:(1-s)*(1-s),v:s*s,w:2*s*(1-s),pleat})
      const brightness=.96+Math.max(-.52,Math.min(.19,.42*pleat))
      for(const g of row===0?[a,b]:[row<0?a:b]){
       const id=(g===a?16+row:row)*n+j
       g.color.setXYZ(id,brightness,brightness,brightness)
       g.legUv.setZ(id,.51+row*.033)
      }
    }
    strips.push({centre,radial,knots})
   }
   // Only the nine rings from the seam at ring 8 up to the knee
   // contribute to moving shin normals. Keep ring 8 itself unchanged.
   const positions=a.position.array.subarray(8*n*3)
   const normals=new Float32Array(positions.length),moving=normals.subarray(n*3)
   const faces=lo.geometry.index.array.subarray(8*n*6).map(i=>i-8*n)
   function refit(){
     indexedNormals(positions,normals,faces)
     a.normal.array.set(moving,9*n*3)
     a.normal.needsUpdate=true
   }
   return {lo,hi,a,b,n,strips,base:b.position.array.slice(),refit}
 })
 function bend(){
  for(const {lo,hi,a,b,n,strips,base,refit} of panels){
   lo.updateMatrix();hi.updateMatrix()
   invLo.copy(lo.matrix).invert();invHi.copy(hi.matrix).invert()
   rot.copy(lo.quaternion).slerp(hi.quaternion,.5)
   axis.set(0,1,0).applyQuaternion(lo.quaternion)
   dir.set(0,1,0).applyQuaternion(hi.quaternion).sub(axis)
   const flex=Math.min(1,dir.length()*.74)
   const behind=Math.max(0,1.25-dir.length())
   for(let j=0;j<n;j++){
    const {centre,radial,knots}=strips[j]
    start.fromBufferAttribute(a.position,n*9+j).applyMatrix4(lo.matrix)
    end.fromArray(base,3*(n*8+j)).applyMatrix4(hi.matrix)
    mid.copy(centre).applyQuaternion(rot).add(hi.position)
    // Support the back of the garment as the two bones fold together.
    mid.addScaledVector(dir,Math.max(0,radial.z)*cut[8]*behind)
    // Compressed cloth runs along the two joining rings. Avoid pushing
    // a fold through the opposite panel in a low racing stance.
    const back=Math.max(0,radial.z)
    const close=back*Math.min(1,Math.max(0,(flex-.54)*2.55))
    mid.lerp(dirSave.copy(start).lerp(end,.5),close*.74)
    mid.multiplyScalar(2).addScaledVector(start,-.5).addScaledVector(end,-.5)
    axis.copy(radial).applyQuaternion(rot).multiplyScalar((.004+flex*.009)*(1-.89*close))
    for(let row=-6;row<=7;row++){
      const {u,v,w,pleat}=knots[row+6]
      vec.copy(start).multiplyScalar(u).addScaledVector(mid,w).addScaledVector(end,v).addScaledVector(axis,pleat)
      if(row===0){
        dirSave.copy(vec).applyMatrix4(invLo)
        a.position.setXYZ(n*16+j,dirSave.x,dirSave.y,dirSave.z)
      }
      vec.applyMatrix4(row<0?invLo:invHi)
      const attr=row<0?a:b
      attr.position.setXYZ((row<0?16+row:row)*n+j,vec.x,vec.y,vec.z)
    }
   }
   // The lower ten rings are rigid in shin space. Only the ring
   // adjoining the bend needs new normals on the fixed side.
   a.position.clearUpdateRanges()
   a.position.addUpdateRange(10*n*3,7*n*3)
   a.normal.clearUpdateRanges()
   a.normal.addUpdateRange(9*n*3,8*n*3)
   a.position.needsUpdate=true
   refit()
  }
 }
 // Join the two independently drawn halves in a common normal frame.
 bend.joinNormals=()=>{
   for(const {a,b,n,lo,hi} of panels){
     rot.copy(hi.quaternion).invert().multiply(lo.quaternion)
     const back=axis
     invRot.copy(lo.quaternion).invert()
     for(let j=0;j<n;j++){
       const k=16*n+j
       vec.fromBufferAttribute(a.normal,k).divide(lo.scale).applyQuaternion(rot).normalize()
       back.fromBufferAttribute(b.normal,j).divide(hi.scale).normalize()
       vec.add(back).normalize()
       back.copy(vec).multiply(hi.scale).normalize()
       b.normal.setXYZ(j,back.x,back.y,back.z)
       vec.applyQuaternion(hi.quaternion).applyQuaternion(invRot).multiply(lo.scale).normalize()
       a.normal.setXYZ(k,vec.x,vec.y,vec.z)
     }
   }
 }
 return bend
}
