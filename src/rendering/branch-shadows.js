import * as T from 'three'

// Use the live crown geometry, per-tree growth and painted needle opacity.
// The shadow camera ignores visibility fades used to clear the rider's view.
export function branchShadows(renderer,scene,land,horizon,growth) {
  const size=2048
  const world=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1220)
  const sunlight=new T.Vector3(),anchor=new T.Vector3(),focus=new T.Vector3()
  const right=new T.Vector3(),up=new T.Vector3(),matrix=new T.Matrix4()
  const depth=new T.DepthTexture(size,size,T.UnsignedIntType)
  depth.minFilter=depth.magFilter=T.LinearFilter
  depth.compareFunction=T.LessEqualCompare
  const target=new T.WebGLRenderTarget(size,size,{depthTexture:depth,format:T.RedFormat})
  const far=new T.DataTexture(null,3000,3000,T.RedFormat)
  far.minFilter=far.magFilter=T.LinearFilter
  const uniforms={
    firMap:{value:null},firMatrix:{value:matrix},firHorizon:{value:far},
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
  function pack(r) {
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
          pose.position.set(t.x,t.y-.4,t.z)
          pose.scale.set(t.h*t.width,t.h*1.06,t.h*t.width)
          pose.rotation.set(0,t.yaw,0);pose.updateMatrix()
          if(dx*dx+dz*dz<32**2&&twigs.count<340)twigs.setMatrixAt(twigs.count++,pose.matrix)
          else crown.setMatrixAt(crown.count++,pose.matrix)
          pose.position.y=t.y+t.h*.43
          pose.scale.set(t.h,t.h*1.05,t.h);pose.updateMatrix()
          trunk.setMatrixAt(trunk.count++,pose.matrix)
        }
      }
    for(const m of [crown,twigs,trunk]){
      m.visible=!!m.count
      if(!m.count)continue
      const a=m.instanceMatrix;a.clearUpdateRanges();a.addUpdateRange(0,m.count*16);a.needsUpdate=true
    }
  }
  let previous=0,previousDensity=-1
  function update(x,y,z,sun,enabled,flight,shrubs,eye,density) {
    if(!enabled||sun.y<=0){
      // The comparison sampler must also be complete on a dark first frame.
      if(!uniforms.firMap.value){
        renderer.initRenderTarget(target)
        uniforms.firMap.value=depth
      }
      uniforms.firReach.value=0
      return
    }
    const radius=flight?275:84
    uniforms.firReach.value=radius
    focus.set(x,y,z)
    const moved=!sunlight.equals(sun)
    if(previousDensity===density&&previous===radius&&!moved&&anchor.distanceToSquared(focus)<(flight?36:14)**2)return
    if(moved){
      // Keep relief, roofs and distant stands in the background horizon.
      // The old 49 m tree stamps would otherwise overwrite long branch shadows.
      const delay=156*Math.max(Math.abs(sun.x),Math.abs(sun.z))/Math.hypot(sun.x,sun.z)
      far.image.data=horizon(land,delay,sun,far.image.data)
      far.needsUpdate=true
    }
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
    // Keep a complete sampler, but skip the depth pass above the treeline.
    if(!uniforms.firReady.value&&uniforms.firMap.value)return
    const before=renderer.getRenderTarget()
    try{renderer.setRenderTarget(target);renderer.render(world,camera);uniforms.firMap.value=depth}
    finally{renderer.setRenderTarget(before)}
  }
  return {uniforms,update,world}
}
