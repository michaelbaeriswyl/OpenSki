import * as T from 'three'
import {surveyWindow} from './survey-window.js'

// All consumers stop at firReach (at most 275 m). Keep 1024 m of the
// original 2 m survey resident, with room for a bilinear tap on either
// side. Clamp the window at the survey edges just like the full texture.
export function branchHorizon(field){
  const size=field?512:1
  const pixels=new Uint8Array(size*size)
  const texture=new T.DataTexture(pixels,size,size,T.RedFormat)
  texture.minFilter=texture.magFilter=T.LinearFilter
  if(!field)texture.needsUpdate=true
  const area=surveyWindow(3000,size,(left,top)=>{
    for(let j=0;j<size;j++){
      const start=(top+j)*3000+left
      pixels.set(field.subarray(start,start+size),j*size)
    }
    texture.needsUpdate=true
  })
  function update(x,z,radius){
    if(field)area.update(x*.5,z*.5,radius*.5+1)
  }
  return {texture,origin:area.origin,update,invalidate:area.invalidate}
}

// Use the live crown geometry, per-tree growth and painted needle opacity.
// The shadow camera ignores visibility fades used to clear the rider's view.
export function branchShadows(renderer,scene,land,branchField,target) {
  const size=target.width
  const world=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1220)
  const sunlight=new T.Vector3(),anchor=new T.Vector3(),focus=new T.Vector3()
  const right=new T.Vector3(),up=new T.Vector3(),matrix=new T.Matrix4()
  const depth=new T.DepthTexture(size,size,T.UnsignedIntType)
  depth.minFilter=depth.magFilter=T.LinearFilter
  depth.compareFunction=T.LessEqualCompare
  // A comparison sampler must be complete even when no tree casts a
  // shadow. Defer the full depth attachment until the first real pass.
  const empty=new T.DepthTexture(1,1,T.UnsignedIntType)
  empty.compareFunction=T.LessEqualCompare
  empty.needsUpdate=true
  const far=branchHorizon(branchField)
  const uniforms={
    firMap:{value:empty},firMatrix:{value:matrix},firHorizon:{value:far.texture},firOrigin:{value:far.origin},
    firReach:{value:0},firReady:{value:false}
  }
  const bough=scene.children.find(o=>o.isInstancedMesh&&o.geometry.attributes.sliceAxis&&o.name!=='Winter spruce · near')
  const stems=scene.getObjectByName('Fir trunks')
  const side=scene.getObjectByName('Winter spruce · near')
  function mesh(model,max,leaf) {
    const material=new T.ShaderMaterial({
      side:T.DoubleSide,colorWrite:false,
      uniforms:leaf?{atlas:{value:bough.material.map}}:{},
      vertexShader:(leaf?'varying vec2 coord;':'')+
        'void main(){vec3 transformed=position;'+(leaf?`
          coord=uv;
          vec2 habit=2.*fract(vec2(dot(instanceMatrix[3].xz,vec2(.1027,.0593)),dot(instanceMatrix[3].xz,vec2(.1741,.0851))))-1.;
          transformed.xz*=1.+.35*(transformed.y-.48)*habit.x;
          transformed.y+=.054*habit.y*(1.-transformed.y);
        `:'')+
        'gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(transformed,1.);}',
      fragmentShader:leaf?`
        uniform sampler2D atlas;
        varying vec2 coord;
        void main(){
          if(texture2D(atlas,coord,-.6).g<.48)discard;
          gl_FragColor=vec4(1.);
        }`:'void main(){gl_FragColor=vec4(1.);}'
    })
    const m=new T.InstancedMesh(model.geometry,material,max)
    m.frustumCulled=false
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    world.add(m)
    return m
  }
  // One possible stem per 12 m survey square plus the sparse infill.
  const crown=mesh(bough,6500,true),trunk=mesh(stems,6500,false),twigs=mesh(side,340,true)
  const bins=new Map(),pose=new T.Object3D()
  for(const t of land.scatter)if(t&&t.shade&&t.width){
    const key=Math.floor(t.x/100)+60*Math.floor(t.z/100)
    if(!bins.has(key))bins.set(key,[])
    bins.get(key).push(t)
  }
  // Static trees often keep the same slot after a shadow camera update.
  // Skip that prefix in both the matrix build and the buffer upload.
  const slots=[crown,twigs,trunk].map(mesh=>({mesh,trees:[],first:0}))
  function place(slot,t){
    const {mesh,trees}=slot,i=mesh.count++
    if(trees[i]===t)return
    slot.first=Math.min(slot.first,i)
    trees[i]=t
    pose.rotation.set(0,t.yaw,0)
    if(mesh===trunk){
      pose.position.set(t.x,t.y+t.h*.43,t.z)
      pose.scale.set(t.h,t.h*1.05,t.h)
    }else{
      pose.position.set(t.x,t.y-.4,t.z)
      pose.scale.set(t.h*t.width,t.h*1.06,t.h*t.width)
    }
    pose.updateMatrix()
    mesh.setMatrixAt(i,pose.matrix)
  }
  function pack(r) {
    for(const slot of slots)slot.first=Infinity
    crown.count=trunk.count=twigs.count=0
    const {x,z}=anchor
    for(let v=Math.max(0,Math.floor((z-r)/100));v<=Math.min(59,(z+r)/100);v++)
      for(let u=Math.max(0,Math.floor((x-r)/100));u<=Math.min(59,(x+r)/100);u++){
        const list=bins.get(u+60*v)
        if(!list)continue
        for(const t of list){
          const dx=t.x-x,dz=t.z-z,dy=t.y+.45*t.h-anchor.y
          if(dx*dx+dz*dz>r*r||Math.abs(dx*right.x+dz*right.z)>camera.right+12||
             Math.abs(dx*up.x+dy*up.y+dz*up.z)>camera.top+t.h+1)continue
          place(dx*dx+dz*dz<32**2&&twigs.count<340?slots[1]:slots[0],t)
          place(slots[2],t)
        }
      }
    for(const {mesh,trees,first} of slots){
      mesh.visible=!!mesh.count
      trees.length=mesh.count
      if(first>=mesh.count)continue
      const a=mesh.instanceMatrix
      const start=Math.min(first*16,a.updateRanges[0]?.start??Infinity)
      a.clearUpdateRanges();a.addUpdateRange(start,mesh.count*16-start);a.needsUpdate=true
    }
  }
  let previous=0,previousDensity=-1
  function update(x,y,z,sun,enabled,flight,shrubs,eye,density) {
    if(!enabled||sun.y<=0){
      uniforms.firReach.value=0
      return
    }
    const radius=flight?275:84
    far.update(x,z,radius)
    uniforms.firReach.value=radius
    focus.set(x,y,z)
    const moved=!sunlight.equals(sun)
    if(previousDensity===density&&previous===radius&&!moved&&anchor.distanceToSquared(focus)<(flight?36:14)**2)return
    previousDensity=density
    previous=radius
    sunlight.copy(sun);anchor.copy(focus)
    const width=flight?320:102
    camera.left=camera.bottom=-width
    camera.top=camera.right=width
    camera.updateProjectionMatrix()
    right.crossVectors(camera.up,sun).normalize()
    up.crossVectors(sun,right)
    camera.position.copy(anchor)
    for(const axis of [right,up]){
      const n=anchor.dot(axis)*size/(2*width)
      camera.position.addScaledVector(axis,(Math.round(n)-n)*2*width/size)
    }
    camera.lookAt(camera.position.clone().sub(sun))
    camera.position.addScaledVector(sun,610)
    camera.updateMatrixWorld()
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    pack(radius+(flight?210:185))
    const shrubsVisible=shrubs&&shrubs.cast(eye)
    uniforms.firReady.value=crown.count+twigs.count>0||!!shrubsVisible
    if(!uniforms.firReady.value)return
    // Trees and shrubs write depth only. Keep the cached structure
    // colours intact, swapping only the depth attachment for this pass.
    const before=renderer.getRenderTarget(),clear=renderer.autoClearColor
    const previousDepth=target.depthTexture
    try{
      target.depthTexture=depth
      renderer.autoClearColor=false
      renderer.setRenderTarget(target)
      renderer.render(world,camera)
      uniforms.firMap.value=depth
    }finally{
      target.depthTexture=previousDepth
      renderer.autoClearColor=clear
      renderer.setRenderTarget(before)
    }
  }
  return {uniforms,update,world,invalidate:far.invalidate}
}
