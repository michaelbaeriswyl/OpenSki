import * as T from 'three';

// One 2×2 patch per edge per time sample. Reuse the actual mountain
// shader so the snow sees the same terrain, piste and daylight. The GPU
// keeps the colours for the lifetime of the plume, even off camera.
export function sprayLight(renderer,camera,surface,height){
  const slots=256;
  const target=new T.WebGLRenderTarget(2*slots,8,{depthBuffer:false});
  // Retain source positions so an hour change can relight the whole
  // suspended plume in one draw. Add two more patches for the pole tips when skiing.
  const points=new T.BufferAttribute(new Float32Array(slots*16*3),3);
  points.setUsage(T.DynamicDrawUsage);
  const geometry=new T.BufferGeometry().setAttribute('position',points);
  const groundSample={value:new T.Vector2()};
  let slot=-1,used=0;
  const material=new T.ShaderMaterial({
    // Leave the rider's transient contact shadow on the ground.
    defines:{SPRAY_SAMPLE:1},
    uniforms:surface.uniforms,depthTest:false,depthWrite:false,
    vertexShader:`
      varying vec3 p,n;
      void main(){
        p=position;n=vec3(0.,1.,0.);
        vec2 pixel=vec2(float(2*(gl_VertexID/16)+gl_VertexID%2),float((gl_VertexID%16)/2));
        gl_Position=vec4((pixel+.5)/vec2(${slots}.,4.)-1.,0.,1.);
        gl_PointSize=1.;
      }`,
    fragmentShader:surface.fragmentShader
  });
  const patch=new T.Points(geometry,material);
  patch.frustumCulled=false;
  const scene=new T.Scene();
  scene.add(patch);
  function render(first,count,vertices=16){
    geometry.setDrawRange(first*16,count*vertices);
    const prev=renderer.getRenderTarget(),clear=renderer.autoClear;
    renderer.setRenderTarget(target);
    renderer.autoClear=false;
    try{renderer.render(scene,camera)}
    finally{renderer.autoClear=clear;renderer.setRenderTarget(prev)}
  }
  return {groundSample,texture:target.texture,strength:surface.uniforms.edSprayShade,brightness:surface.uniforms.edSprayLight,density:surface.uniforms.edSprayDensity,
    reset(){used=0;slot=-1},
    refresh(){if(used)render(0,used)},
    sample(s){
      slot=(slot+1)%slots;
      used=Math.min(slots,used+1);
      const c=Math.cos(s.yaw),d=Math.sin(s.yaw);
      const half=s.sport==='board'?.125*(s.visualScale??1):s.halfTrack??.154;
      const tips=s.poleTips
      const vertices=tips?.length===2&&s.sport==='ski'?16:8
      for(let i=0;i<vertices;i++){
        if(i>=8){
          const tip=tips[i<12?0:1]
          const x=tip.x+(i%2?.026:-.026),z=tip.z+(i%4<2?.026:-.026)
          points.setXYZ(slot*16+i,x,height(x,z),z)
          continue
        }
        const w=(i<4?-half:half)+(i%2?.065:-.065);
        const tail=i%4<2?.06:.26;
        const x=s.x+c*w+d*tail,z=-s.d-d*w+c*tail;
        points.setXYZ(slot*16+i,x,height(x,z),z);
      }
      points.clearUpdateRanges();
      points.addUpdateRange(slot*48,vertices*3);
      points.needsUpdate=true;
      render(slot,1,vertices);
      groundSample.value.x=(slot+.5)/slots;
      return groundSample.value.x;
    }
  };
}
