import * as T from 'three';

// One 2×2 patch per edge per time sample. Reuse the actual mountain
// shader so the snow sees the same terrain, piste and daylight. The GPU
// keeps the colours for the lifetime of the plume, even off camera.
export function sprayLight(renderer,camera,surface,height){
  const slots=256;
  const target=new T.WebGLRenderTarget(2*slots,4,{depthBuffer:false});
  const points=new T.BufferAttribute(new Float32Array(8*3),3);
  const geometry=new T.BufferGeometry().setAttribute('position',points);
  const slot={value:0};
  const material=new T.ShaderMaterial({
    // Leave the rider's transient contact shadow on the ground.
    defines:{SPRAY_SAMPLE:1},
    uniforms:{...surface.uniforms,slot},depthTest:false,depthWrite:false,
    vertexShader:`uniform float slot;
      varying vec3 p,n;
      void main(){
        p=position;n=vec3(0.,1.,0.);
        vec2 pixel=vec2(2.*slot+float(gl_VertexID%2),float(gl_VertexID/2));
        gl_Position=vec4((pixel+.5)/vec2(${slots}.,2.)-1.,0.,1.);
        gl_PointSize=1.;
      }`,
    fragmentShader:surface.fragmentShader
  });
  const patch=new T.Points(geometry,material);
  patch.frustumCulled=false;
  const scene=new T.Scene();
  scene.add(patch);
  return {texture:target.texture,sample(s){
    const c=Math.cos(s.yaw),d=Math.sin(s.yaw);
    const half=s.sport==='board'?.125:s.halfTrack??.154;
    for(let i=0;i<8;i++){
      const w=(i<4?-half:half)+(i%2?.065:-.065);
      const tail=i%4<2?.06:.26;
      const x=s.x+c*w+d*tail,z=-s.d-d*w+c*tail;
      points.setXYZ(i,x,height(x,z),z);
    }
    points.needsUpdate=true;
    slot.value=(slot.value+1)%slots;
    const prev=renderer.getRenderTarget(),clear=renderer.autoClear;
    renderer.setRenderTarget(target);
    renderer.autoClear=false;
    try{renderer.render(scene,camera)}
    finally{renderer.autoClear=clear;renderer.setRenderTarget(prev)}
    return (slot.value+.5)/slots;
  }};
}
