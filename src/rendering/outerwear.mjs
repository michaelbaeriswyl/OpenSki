import {refitNormals} from '../rendering/indexed-normals.js';
import {cut as legCut} from './pant-cut.mjs'
import {kneePanels} from './knee-panel.mjs'
import {fitPants} from './ski-pants.mjs'
import {skiShell} from './ski-shell.mjs'
import {tension} from './fold-motion.mjs'
// The jacket is cut in shoulder coordinates. The lower panels turn with
// the pelvis and lift at the front as the knee comes up.
import {Quaternion,Vector3,MathUtils,Matrix4} from 'three'
const {smoothstep,clamp}=MathUtils

export function outerwear(mount,board,opt) {
  const body=mount.getObjectByName('shell')
  const pack=body.getObjectByName('touring-pack')
  const straps=body.children.filter(m=>m.name==='pack-strap')
  const panels=body.children.filter(m=>m.isMesh&&m.geometry.attributes.color&&
    m.geometry.attributes.position.getY(0)<.18&&['jacket','trim'].includes(m.material.name))
  const seat=body.children.find(m=>m.material?.color.getHex()===0x192831)
  const webbing={value:1}
  const coat=panels[0].material,previous=coat.onBeforeCompile
  coat.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer)
    shader.uniforms.wearingPack=webbing
    shader.fragmentShader='uniform float wearingPack;\n'+shader.fragmentShader
      .replace('.19*creases-.082*abs(creases)', '.12*creases-.056*abs(creases)')
      .replace('float web=','float web=wearingPack*')
      .replace('float bridge=','float bridge=wearingPack*')
      .replace('float buckle=','float buckle=wearingPack*')
  }

  const drape=tension(board)
  const shell=skiShell(mount,body,panels[0],opt,board)
  fitPants(mount,seat,board)
  const bendKnees=kneePanels(mount,board)
  const cloth=panels.slice(0,1).map(({geometry})=>{
    const p=geometry.attributes.position,rest=shell.shape,weights=[]
    for(let i=0;i<p.count;i++){
      const y=rest[3*i+1]
      if(y>=.215)continue
      // Precompute the extra room across the lower front panels.
      const loft=shell.coeff[i].ease
      weights.push([i,1-smoothstep(y,-.06,.215),1-smoothstep(y,-.11,.095),Math.sin(38*y+9*p.getX(i)),Math.sin(13*p.getX(i)+27*y),loft,
        smoothstep(rest[3*i+2],.025,.145)*(1-smoothstep(y,-.10,.15))])
    }
    return {geometry,p,rest,weights}
  })
  const posed=new Uint8Array(shell.shape.length/3)
  for(const [i] of cloth[0].weights)posed[i]=1
  const thighs=mount.getObjectsByProperty('name','thigh').map(m=>{
    const p=m.geometry.attributes.position,indices=[]
    // The creased knee crosses several different heights on one ring.
    // Tuck complete rows above it to keep the seam closed during a deep turn.
    const kneeEnd=m.geometry.userData.firstGatheredVertex
    for(let i=0;i<p.count;i++)if(i>=kneeEnd)indices.push(i)
    // Precompute a transition from the tensioned front panel to the
    // gathered seat. Keep the side pocket and knee seam intact.
    const bridges=[], free=new Float32Array(p.count)
    if(bendKnees){
      const n=kneeEnd/4
      for(let j=0;j<n;j++){
        const z=Math.sin(j*2*Math.PI/n)
        const front=z<0
        const start=front?0:2,stop=front?11:12
        // A snowboard carve keeps the two knees apart. Preserve more
        // of the rear panel's roundness instead of pulling it flat.
        const amount=(front?legCut[11]:board?.46:legCut[12])*smoothstep(Math.abs(z),.08,.78)
        for(let row=start+1;row<stop;row++){
          const t=(row-start)/(stop-start)
          const u=t+(front?legCut[13]:legCut[14])*t*(1-t)
          const fade=front?Math.min(1,row*.34):.9
          const w=amount*fade
          bridges.push(3*(j+n*row),3*(j+n*start),3*(j+n*stop),1-w,w*(1-u),w*u)
        }
      }
    }
    for(const child of m.children)if(child.isMesh)child.visible=false
    // Carry fullness from the thigh to the hip. Keep the knee seam and
    // waistband fixed so the extra cloth doesn't shift the boots or coat.
    const room=new Float32Array(p.count)
    const ripples=new Float32Array(p.count)
    const gather=board?new Float32Array(p.count):null
    for(const i of indices){
      const y=p.getY(i),x=p.getX(i),z=p.getZ(i)
      room[i]=(board?smoothstep(y,.12,.39):smoothstep(y,.21,.53))*(1-smoothstep(y,.76,.99))
      // Keep tension across the kneecap while leaving room underneath.
      if(board){
        const front=smoothstep(-z,0,.10)
        gather[i]=1-(.87-.53*front)*(1-smoothstep(y,.33,.74))
      }
      ripples[i]=smoothstep(y,.16,.31)*(1-smoothstep(y,.55,.78))*Math.sin(19*y+12*x+8*z)
    }
    free.fill(1)
    return {m,p,kneeEnd,free,room,gather,indices,bridge:new Float32Array(bridges),ripples,rest:p.array.slice()}
  })
  const pelvis=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),board?-Math.PI/2:0)
  const frame=new Quaternion(),inv=new Quaternion(),local=new Quaternion(),axis=new Vector3(1,0,0)
  const v=new Vector3(),tilt=new Quaternion(),fromLeg=new Matrix4(),toLeg=new Matrix4(),toHip=new Matrix4()
  if(pack)pack.visible=opt.backpack
  for(const strap of straps)strap.visible=opt.backpack
  webbing.value=+opt.backpack
  return (s,dt)=>{
    const collapse=s.fall?.drop??0
    frame.copy(pelvis).slerp(body.quaternion,collapse)
    inv.copy(frame).invert()
    let spread=0,angle=0
    for(const {m} of thighs){
      v.copy(m.position).sub(body.position).applyQuaternion(inv)
      angle=Math.max(angle,Math.atan2(-v.z,-v.y));spread+=Math.abs(v.x)
    }
    const state=shell.step(s,angle,opt,dt,true)
    const pull=drape.step(s,angle,opt.backpack)
    const ease=clamp((spread-.27)*.24,0,.066)
    const foldOver=smoothstep(angle,.54,1.12)
    frame.multiply(tilt.setFromAxisAngle(axis,Math.min(.85,.035+.65*angle)*(.10+.74*foldOver)*(1-collapse)))
    local.copy(body.quaternion).invert().multiply(frame)
    seat.quaternion.copy(local)
    seat.position.set(0,-.143,0).applyQuaternion(local)
    seat.scale.set(board?.164:.155,.112,.102)
    for(const {geometry,p,rest,weights} of cloth){
      for(const [i,w,drop,crease,bias,loft,seatEase] of weights){
        const x=rest[i*3],y=rest[i*3+1],z=rest[i*3+2]+foldOver*(.24*loft-.021*seatEase)
        // Ease over the outside thigh. The low back stays over the seat.
        v.set(x*(board?1.04+drop*(.078+ease):.985+drop*(ease*.65+.023)),y-drop*(board?.02:.024),z*(board?1.10+.11*drop:1.05+.084*drop)-.009)
          .applyQuaternion(local)
        const strain=clamp((y-v.y)*6,-.3,.9)
        const fold=w*(1-w)*strain*(.046+.069*crease)
        const gather=w*(1-w)*(.11*pull.x*x*5+.075*pull.y+.082*pull.w)*bias
        const trail=drop*(1-collapse)
        const lag=trail*(pull.z*.024+pull.x*.003)
        p.setXYZ(i,x+(v.x-x)*w+x*(fold+gather*.55)+lag,
          y+(v.y-y)*w+trail*(.011*pull.w+.034*x*pull.x+.012*pull.y*Math.max(0,-z*5)),
          z+(v.z-z)*w+z*(fold+gather)-.012*w*(1-drop)+trail*(.003*pull.y-.04*x*pull.z))
      }
      shell.apply(p.array,state,posed)
    }
    // Gather the top of the pants inside the moving hem. Work in the
    // same frame on both legs, without changing joints or stance.
    toHip.makeRotationFromQuaternion(inv.copy(frame).invert())
    v.copy(body.position).negate().applyQuaternion(inv)
    toHip.setPosition(v)
    if(bendKnees)bendKnees()
    let side=-1
    for(const {m,p,kneeEnd,free,room,gather,indices,bridge,rest,ripples} of thighs){
      m.updateMatrix()
      fromLeg.multiplyMatrices(toHip,m.matrix)
      toLeg.copy(fromLeg).invert()
      // Ease the thigh transition before tucking the belt under the jacket.
      if(bendKnees){
        const step=kneeEnd/4*3,xyz=p.array
        for(let i=step*8;i<step*11;i++)xyz[i]=rest[i]
        for(let i=step*7;i<step*10;i++){
          xyz[i]+=.275*(xyz[i-step]+xyz[i+step]-2*xyz[i])
        }
      }
      const pulse=state?.021*state.wave+side*(.019*state.ripple+.013*state.turn)+.022*state.bend:0
      const legSide=side
      side=1
      for(const i of indices){
        const allowance=room[i]
        const scale=1+ripples[i]*pulse+(board?.19:.09)*allowance
        const shape=bendKnees&&i<kneeEnd*2.5?p.array:rest
        const x=shape[3*i]*(scale+(board?0:.075)*allowance),y=shape[3*i+1],z=shape[3*i+2]*scale
        v.set(x,y,z).applyMatrix4(fromLeg)
        // Carry the inner panel toward the seat without pushing the outer
        // seam past the coat. This also works across a rotated board stance.
        const drapeIn=allowance*smoothstep(-legSide*x,.015,.095)
        v.x-=legSide*drapeIn*(board?.026:.019)
        v.y-=drapeIn*.012
        // A wide stance needs separate thigh volume until the fabric is
        // actually inside the jacket. Ease into the waistband over the hem.
        // A raised knee can reach waist height. Only gather cloth that
        // also lies near the hip along the length of the boarder's thigh.
        const tuck=board?smoothstep(v.y,-.314,-.189)*gather[i]
          :smoothstep(v.y,legCut[15]-.055,-.189)
        if(bendKnees)free[i]=1-smoothstep(v.y,-.257,-.208)
        const inner=smoothstep(v.y,-.153,-.055)
        const belt=state?state.gather*smoothstep(v.y,-.14,-.025):0
        const loosen=allowance*(1-smoothstep(v.y,-.303,-.185))
        const width=(board?.212:.186)-.026*inner-(board?.029:.023)*belt+.043*loosen
        const depth=(board?.14:.126)-.049*inner-.008*belt+.038*loosen
        const r2=(v.x/width)**2+((v.z+.009)/depth)**2
        if(tuck>0&&r2>1){
          const scale=1+tuck*(1/Math.sqrt(r2)-1)
          v.x*=scale;v.z=(v.z+.009)*scale-.009
          v.applyMatrix4(toLeg)
          p.setXYZ(i,v.x,v.y,v.z)
        }else if(drapeIn){
          v.applyMatrix4(toLeg)
          p.setXYZ(i,v.x,v.y,v.z)
        }else p.setXYZ(i,x,y,z)
      }
      // Span the gap after the waist has been fitted to the moving hem.
      // Only adjust depth. The creases and width follow the original rows.
      if(bendKnees){
        const xyz=p.array
        for(let j=0;j<bridge.length;j+=6){
          const i=bridge[j]+2,lo=bridge[j+1]+2,hi=bridge[j+2]+2
          xyz[i]+=free[bridge[j]/3]*((bridge[j+3]-1)*xyz[i]+xyz[lo]*bridge[j+4]+xyz[hi]*bridge[j+5])
        }
      }
      // Relax the transition along the fabric grain so the hem doesn't
      // leave a sharp corner where the trousers emerge during a tuck.
      const stride=kneeEnd/4*3,points=p.array
      for(let j=6*stride;j<13*stride;j++){
        points[j]+=.23*(points[j-stride]+points[j+stride]-2*points[j])
      }
      p.needsUpdate=true
      refitNormals(m.geometry)
    }
    if(bendKnees)bendKnees.joinNormals()
  }
}
